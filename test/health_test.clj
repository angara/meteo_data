(ns health-test
  (:require [angara.meteo.app.routes :as app]
            [clojure.test :refer [deftest is run-tests]]))

(deftest probes
  (let [handler (app/make-handler)
        status (fn [uri] (:status (handler {:request-method :get :uri uri})))]
    (doseq [ok [true false]]
      (with-redefs [app/schema-ready? (constantly ok)]
        (is (= 200 (status "/healthz")))
        (is (= (if ok 200 503) (status "/readyz")))))))

(let [{:keys [fail error]} (run-tests 'health-test)]
  (shutdown-agents)
  (System/exit (if (zero? (+ fail error)) 0 1)))
