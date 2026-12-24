(ns inbound-test
  (:require [angara.meteo.app.auth :as auth]
            [angara.meteo.app.inbound :as inbound]
            [angara.meteo.db.meteo :as db]
            [angara.meteo.http.middleware :as middleware]
            [angara.meteo.http.server :as server]
            [clojure.test :refer [deftest is run-tests]]
            [jsonista.core :as json]
            [ring.middleware.keyword-params :refer [wrap-keyword-params]]
            [ring.middleware.params :refer [wrap-params]])
  (:import [java.io ByteArrayInputStream]))

(def handler
  (-> inbound/inbound-handler
      server/wrap-exception
      middleware/wrap-json-params
      wrap-keyword-params
      wrap-params))

(defn request [query body]
  (handler {:request-method :post
            :uri "/meteo/_in"
            :query-string query
            :headers {"content-type" "application/json"}
            :body (ByteArrayInputStream. (json/write-value-as-bytes body))}))

(deftest inbound-types
  (let [writes (atom [])
        now (System/currentTimeMillis)]
    (with-redefs [auth/header-auth (constantly ["demo"])
                  db/sensor-by-hwid (constantly {:st_id 1 :st "demo"})
                  db/submit-fval (fn [_ ts vt v]
                                   (swap! writes conj [(.toEpochMilli ts) vt v])
                                   [:ok nil])]
      (doseq [ts [now (str now)]]
        (reset! writes [])
        (is (= 200 (:status (request "hwid=demo&t=0" {:ts ts :t 1.5 :h 42 :w "2.5"}))))
        (is (= #{[now "t" 1.5] [now "h" 42.0] [now "w" 2.5]} (set @writes))))
      (reset! writes [])
      (doseq [value [nil true false [] [1] {} {:a 1}]
              field [:t :ts :hwid :psw :extra]]
        (is (= 400 (:status (request "hwid=demo&h=42" {field value})))
            (str field " " (pr-str value))))
      (doseq [body [nil [] false true 1 "text" {:ts (double now)} {:ts "1.5"}
                    {:ts 0} {:hwid 42} {:psw 42}]]
        (is (= 400 (:status (request "hwid=demo&h=42" body))) (pr-str body)))
      (is (= 400 (:status (handler {:request-method :get :query-string "hwid=demo&t=1&t=2"}))))
      (is (empty? @writes))
      (let [resp (request "hwid=demo" {:t 71 :w "bad" :h 0})]
        (is (= 200 (:status resp)))
        (is (= 2 (count (get (json/read-value (:body resp)) "err"))))
        (is (= [["h" 0.0]] (map rest @writes)))))))

(let [{:keys [fail error]} (run-tests 'inbound-test)]
  (shutdown-agents)
  (System/exit (if (zero? (+ fail error)) 0 1)))
