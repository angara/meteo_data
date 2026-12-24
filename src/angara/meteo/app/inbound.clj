(ns angara.meteo.app.inbound
  (:require 
   [tick.core :as tick]
   [taoensso.telemere :refer [log!]]
   [angara.meteo.db.meteo :refer [sensor-by-hwid submit-fval]]
   [angara.meteo.http.resp :refer [throw-resp! jserr jsok]]
   [angara.meteo.app.auth :refer [header-auth]]
   ,))


(def TS_BEFORE_NOW (* 1000 60 200)) ;; aged ts - 200 mins
(def TS_AFTER_NOW  (* 1000 100))    ;; in the future


(defn validate-ts [ts]
  (let [now (System/currentTimeMillis)]
    (if (nil? ts)
      (tick/now)
      (when-let [t (cond
                     (integer? ts) ts
                     (string? ts) (parse-long ts))]
        (when (and (> t (- now TS_BEFORE_NOW))
                   (< t (+ now TS_AFTER_NOW)))
          (tick/instant (long t))))
      ,)))


(def RANGES {
             :t [-70 70]   ;; C degrees
             :d [-70 70]   ;; C degrees
             :p [500 1500] ;; hPa
             :h [0 100]    ;; %%
             :w [0 50]     ;; m/s
             :g [0 100]    ;; m/s
             :b [0 360]    ;; wind direction
             :r [0  50]    ;; mm/hour
             ;
             :mmhg [380 1100] ;; mmhg->p
             ,})


(def val-keys (set (keys RANGES)))


(defn validate-params [errors_ params ranges]
  (reduce
   (fn [acc [k [v0 v1]]]
     (if-let [v (get params k)]
       (if-let [fval (if (number? v) (double v) (parse-double v))]
         (if (and (<= v0 fval) (<= fval v1))
           (assoc acc k fval)
           (do
             (vswap! errors_ conj (str "out of range: " (name k) "=" v))
             acc))
         (do
           (vswap! errors_ conj (str "invalid value: " (name k) "=" v))
           acc))
       acc
       ,))
   {}
   ranges
   ,))


(defn submit-vals [errors_ st-id ts params]
  (reduce
   (fn [acc [k v]]
     (let [k (name k)
           [ok err-msg] (submit-fval st-id ts k v)]
       (if ok
         (conj acc (str k ": " v))
         (do
           (vswap! errors_ conj (str err-msg " - " k))
           acc)
         ,)))
   []
   params
   ,))


(defn- validate-types! [{:keys [params json-params] :as req}]
  (when (and (contains? req :json-params) (not (map? json-params)))
    (throw-resp! (jserr {:msg "expected JSON object"})))
  (doseq [[k v] params]
    (when-not (or (string? v)
                  (and (number? v) (not (#{:hwid :psw} k))))
      (throw-resp! (jserr {:msg "invalid parameter type" :field (name k)})))))


(defn inbound-handler [{params :params :as req}]
  (validate-types! req)
  (let [[auth _auth-params auth-id] (header-auth req)
        _ (when-not auth
            (throw-resp! (jserr {:msg "invalid auth" :auth auth-id})))
        ;
        hwid (:hwid params)
        ;
        {st-id :st_id st :st sn-params :params} (sensor-by-hwid auth hwid)
        _ (when-not st-id
            (throw-resp! (jserr {:msg "station not found" :auth auth-id :hwid hwid})))
        _ (when-let [psw (:psw sn-params)]
            (when (not= psw (:psw params))
              (throw-resp! (jserr {:msg "wrong psw" :auth auth-id :hwid hwid :st st}))))
        ;
        _ (when-not (some val-keys (keys params))
            (throw-resp! (jserr {:msg "no values to process" :params params :auth auth :hwid hwid})))
        ;
        ts (validate-ts (:ts params))
        _ (when-not ts
            (throw-resp! (jserr {:msg "timestamp out of range" :ts (:ts params) :auth auth :hwid hwid})))
        ;
        errors_ (volatile! [])
        ;
        vp (validate-params errors_ params RANGES)
        vp (if (:p vp)
             vp
             (if-let [mm (:mmhg vp)]
               (-> vp (dissoc :mmhg) (assoc :p (* mm 1.3332239)))
               vp))
        ;
        ok  (submit-vals errors_ st-id ts vp)
        err  @errors_
        ;
        resp (cond-> {:st st :ts ts}
               (seq ok)  (assoc :ok ok)
               (seq err) (assoc :err err))]
    ;
    (log! :info ["response" resp])
    ;
    (jsok resp)
    ,))


(comment

  ;; Xzpf
  
  (let [errors_ (volatile! [])
        rc (validate-params errors_ {:p "1.2" :t "-100" :d "45" :w "10" :g "101" :h "unknuwn"} RANGES)]
    [rc @errors_])
  ;; => [{:d 45.0, :w 10.0}
  ;;     ["out of range: g=101" "invalid value: h=unknuwn" "out of range: t=-100" "out of range: p=1.2"]]


  (try
    (inbound-handler {:headers {"authorization" "Basic Xzpf"} :params {:hwid "test" :t "11"  :p "996"}})
    (catch Exception ex
      (ex-data ex)))
  ;; => {:body
  ;;       "{\"st\":\"test\",\"ts\":\"2024-08-21T12:57:01.904156Z\",\"err\":[\"too_frequent - t\",\"too_frequent - p\"]}",
  ;;     :headers {"Content-Type" "application/json;charset=utf-8"},
  ;;     :status 200}

  ;; => {:body "{\"st\":\"test\",\"ts\":1724243916209,\"ok\":[\"t: 11.0\",\"p: 996.0\"]}",
  ;;     :headers {"Content-Type" "application/json;charset=utf-8"},
  ;;     :status 200}


  (try
    (inbound-handler {:headers {"authorization" "Basic Xzp4eHg="} :params {:t "11" :hwid "xxx" :p "996" :b "-111"}})
    (catch Exception ex
      (ex-data ex)))
      
    
  ;; => #:http{:response {:body "{\"msg\":\"invalid auth\",\"auth\":\"_\"}",
  ;;                      :headers {"Content-Type" "application/json;charset=utf-8"},
  ;;                      :status 400}}

  ;; => #:http{:response {:body "{\"msg\":\"hwid not found\",\"auth\":\"_\",\"hwid\":\"xxx\"}",
  ;;                      :headers {"Content-Type" "application/json;charset=utf-8"},
  ;;                      :status 400}}

  ;; => {:body
  ;;       "{\"st\":\"olha2\",\"ts\":1724046713151,\"ok\":[\"t: 11.0\",\"p: 996.0\"],\"err\":[\"out of range: b=-111\"]}",
  ;;     :headers {"Content-Type" "application/json;charset=utf-8"},
  ;;     :status 200}

  ,)
