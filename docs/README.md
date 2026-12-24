# Документация meteo_data

## Действующий сервис

| Задача | Документ | Где проверять поведение |
| --- | --- | --- |
| Запустить и проверить сервис | [Разработка](development.md) | [Сборка](../Makefile), [конфигурация](../src/angara/meteo/config.clj) |
| Получить данные или передать измерения | [HTTP API](api.md) | [Маршруты](../src/angara/meteo/app/routes.clj), [чтение](../src/angara/meteo/app/api.clj), [приём](../src/angara/meteo/app/inbound.clj) |
| Разобраться в связях и записи данных | [Модель данных](data.md) | [Начальная схема](../sql/init.sql), [операции БД](../src/angara/meteo/db/meteo.clj) |

[Точка входа](../src/angara/meteo/main.clj) загружает конфигурацию и запускает
компоненты через Mount. HTTP-обработчики используют общий [пул pg2](../src/angara/meteo/db/pg.clj).
Запросы чтения находятся в [api.sql](../src/angara/meteo/db/api.sql),
поиск сенсора и запись измерений — в [inbound_sql.clj](../src/angara/meteo/db/inbound_sql.clj).

## Администрирование

[CLI на Bun](cli.md) подключается к PostgreSQL через туннель. Руководство
описывает сборку, управление станциями и сенсорами и диагностику активности.
