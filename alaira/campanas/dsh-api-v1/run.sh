#!/bin/sh
set -a
eval "$(grep -E '^OPENROUTER_API_KEY=' /c/ah/wt/mono/.env.local | tr -d '\r')"
set +a
export ALAIRA_ROOT=C:/ah/wt/mono DSH_TELEMETRY_DISABLED=1 DSH_TELEMETRY_MODE=DISABLED
cd /c/ah/wt/mono && exec node --experimental-transform-types --no-warnings alaira/rsi-auditado.mts "$1" "${2:-alaira/campanas/dsh-api-v1/openrouter.patch.yml}"
