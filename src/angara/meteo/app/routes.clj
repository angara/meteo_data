(ns angara.meteo.app.routes
  (:require
    [angara.meteo.db.pg :as db]
    [pg.core :as pg]
    [reitit.ring :refer [ring-handler routes router create-default-handler create-resource-handler]]
    [angara.meteo.app.inbound :refer [inbound-handler]]
    [angara.meteo.app.api :as api]
    [angara.meteo.app.throttle :refer [wrap-throttle]]
    [angara.meteo.app.auth :refer [wrap-auth]]
  ,))


(defn schema-ready? []
  (pg/with-connection [conn db/dbc]
    (db/exec conn "select st_id from meteo_stations limit 0" [])
    true))


(defonce ^:private probing (atom false))


(defn ready [_]
  (let [ok (when (compare-and-set! probing false true)
             (deref (future
                      (try (schema-ready?)
                           (catch Exception _ false)
                           (finally (reset! probing false))))
                    2000 false))]
    (if ok {:status 200 :body "ok"} {:status 503 :body "unavailable"})))


(defn make-routes []
  [
    ["/healthz" {:get (fn [_] {:status 200 :body "ok"})}]
    ["/readyz" {:get ready}]
    ["/meteo/_in" {:get inbound-handler :post inbound-handler}] ;; local rs.angara.net handler
   ;
    ["/meteo/api" {:middleware [[wrap-auth] [wrap-throttle]]}
      ["/active-stations"  {:get api/active-stations}]    ;; lat?/lon?
      ["/station-info"     {:get api/station-info}]       ;; st
      ["/station-hourly"   {:get api/station-hourly}]]    ;; st, ts_beg, ts_end
  ,])


(defn make-handler []
  (ring-handler
    (router (make-routes))
    (routes
     (create-resource-handler {:path "/meteo" :root "public"})
     (create-default-handler)
     )))
