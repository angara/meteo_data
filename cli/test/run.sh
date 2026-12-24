#!/usr/bin/env bash
set -euo pipefail
export PATH="$(pg_config --bindir):$PATH"
unset PGHOSTADDR PGSERVICE PGOPTIONS PGDATABASE PGUSER PGPASSWORD PGPORT PGHOST
dir=$(mktemp -d)
export PGHOST=127.0.0.1 PGUSER=cli_test PGDATABASE=postgres
export PGPORT=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')
export PGPASSFILE="$dir/pass"
umask 077
python3 -c 'import secrets; print(secrets.token_hex(16))' > "$dir/key"
initdb -D "$dir/data" -U "$PGUSER" --auth=scram-sha-256 --pwfile="$dir/key" >/dev/null
trap 'pg_ctl -D "$dir/data" -m fast -w stop >/dev/null && rm -rf "$dir"' EXIT
pg_ctl -D "$dir/data" -o "-h 127.0.0.1 -p $PGPORT -k ''" -l "$dir/log" -w start >/dev/null
printf '%s:%s:%s:%s:%s\n' "$PGHOST" "$PGPORT" "$PGDATABASE" "$PGUSER" "$(cat "$dir/key")" > "$PGPASSFILE"
psql -Xwq -v ON_ERROR_STOP=1 -f ../sql/init.sql
python3 test/integration.py
