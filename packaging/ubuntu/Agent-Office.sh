#!/bin/bash
set -eu
cd -- "$(dirname -- "$0")"
unset NODE_OPTIONS NODE_PATH NODE_COMPILE_CACHE NODE_V8_COVERAGE NODE_EXTRA_CA_CERTS
export PATH="$PWD/runtime:$PATH"
port=${AGENT_OFFICE_PORT:-5180}
if [[ ! $port =~ ^[1-9][0-9]{0,4}$ ]] || (( port > 65535 )); then
  echo "Choose an AGENT_OFFICE_PORT between 1 and 65535." >&2
  exit 1
fi
export AGENT_OFFICE_PORT=$port
exec "$PWD/runtime/node" server/start.ts
