#!/usr/bin/env bash
# Starts a throwaway Postgres on a socket and prints its folder. Usage: tests/pg.sh start|stop
set -euo pipefail
DIR="${MEET_PG:-/tmp/meet-pg}"; BIN="$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)"
as() { if [ "$(id -u)" = 0 ]; then su postgres -s /bin/bash -c "$1"; else bash -c "$1"; fi; }
case "$1" in
  start)
    if [ ! -f "$DIR/data/PG_VERSION" ]; then
      mkdir -p "$DIR"; [ "$(id -u)" = 0 ] && chown postgres "$DIR"
      as "$BIN/initdb -D $DIR/data -U postgres -A trust >/dev/null"
    fi
    as "$BIN/pg_ctl -D $DIR/data status >/dev/null || $BIN/pg_ctl -D $DIR/data -o \"-k $DIR -c listen_addresses='' -c fsync=off\" -l $DIR/log -w start >/dev/null"
    echo "$DIR" ;;
  stop) as "$BIN/pg_ctl -D $DIR/data -m fast stop" ;;
esac
