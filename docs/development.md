# Разработка сервиса

Команды выполняются из `meteo_data/`. Для сборки нужны Clojure CLI, Make и JDK
с поддержкой `--release 21`. См. [deps.edn](../deps.edn) и [build.clj](../build.clj).

## Конфигурация

| Переменная | По умолчанию | Назначение |
| --- | --- | --- |
| `METEO_DATABASE_URL` | требуется | Адрес PostgreSQL и параметры доступа |
| `METEO_DB_POOL_MIN_SIZE` | 2 | Минимальный размер пула |
| `METEO_DB_POOL_MAX_SIZE` | 16 | Максимальный размер пула |
| `METEO_HTTP_HOST` | localhost | Адрес HTTP-сервера |
| `METEO_HTTP_PORT` | 8004 | Порт HTTP-сервера |

[Парсер сервиса](../src/angara/meteo/db/pg.clj) читает пользователя и пароль
из параметров запроса. Шаблон адреса —
`postgres://HOST:PORT/DB?user=USER&password=PASSWORD`.
Храните реальные значения вне репозитория.

Для пустой тестовой БД есть [начальная схема](../sql/init.sql).
Скрипт добавляет тестовую станцию и сенсор. Для проверки авторизации
потребуется отдельно подготовить запись в `meteo_auth`.

## Сборка и запуск

- `make build` очищает `target/` и создаёт `target/meteo_data.jar`.
- `java -jar target/meteo_data.jar` использует переменные текущего окружения.
- `make run` загружает `../conf/meteo.env` и запускает уже собранный JAR.
- `make dev` очищает `target/`, компилирует Java, читает локальный `.env`
  и запускает nREPL.

Перед запуском проверьте, на какую базу указывает окружение.
Для развёртывания используйте `../deploy/`. Локальная цель `all`
включает устаревший шаг отправки JAR.

## Проверки

[Тест доступности](../test/health_test.clj) и [тест приёма измерений](../test/inbound_test.clj)
запускаются без PostgreSQL.
Компилируйте Java отдельно, чтобы ранее собранные классы Clojure
из `target/classes` не подменяли текущие исходники.

```sh
mkdir -p target/test-java
javac --release 21 -d target/test-java java/angara/meteo/SpatialFuncs.java
clojure -Sdeps '{:paths ["src" "resources" "target/test-java"]}' -M test/health_test.clj
clojure -Sdeps '{:paths ["src" "resources" "target/test-java"]}' -M test/inbound_test.clj
```

Для статического анализа используйте `clj-kondo --lint src test`.
Сценарии в [test/](../test/) выполняют HTTP-запросы. Перед запуском
проверьте адрес сервера и используйте изолированное окружение для записи.
