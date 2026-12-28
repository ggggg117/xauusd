#!/bin/bash
# 使い捨てのPostgreSQLを立ててschema.test.sqlを実行する（PostgreSQL 15以上が必要）
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); bin=${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin | tail -1)}; d=$(mktemp -d)
cp "$here"/*.sql "$d"; run() { "$@"; }
if [ "$(id -u)" = 0 ]; then chown -R postgres "$d"; run() { su postgres -s /bin/bash -c "$(printf '%q ' "$@")"; }; fi
trap 'run "$bin/pg_ctl" -D "$d/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$d"' EXIT
run "$bin/initdb" -A trust -D "$d/data" >/dev/null
run "$bin/pg_ctl" -D "$d/data" -o "-c listen_addresses= -k $d" -l "$d/log" -w start >/dev/null
cd "$d"; run psql -X -h "$d" -d postgres -q -o /dev/null -f "$d/schema.test.sql" 2>&1 | sed 's/.*NOTICE: *//'
