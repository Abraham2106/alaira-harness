#!/bin/sh
# Run (or resume) one efficiency round in the current quota window. Never prints keys.
root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root" && export ALAIRA_ROOT="$root" DSH_TELEMETRY_DISABLED=1 DSH_TELEMETRY_MODE=DISABLED
exec node --experimental-transform-types --no-warnings alaira/efficiency-round.mts "alaira/eficiencia/rounds/$1.json"
