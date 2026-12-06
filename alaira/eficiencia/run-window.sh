#!/bin/sh
# Run (or resume) one efficiency round in the current quota window. Never prints keys.
cd /c/ah/wt/mono && export ALAIRA_ROOT=C:/ah/wt/mono DSH_TELEMETRY_DISABLED=1 DSH_TELEMETRY_MODE=DISABLED
exec node --experimental-transform-types --no-warnings alaira/efficiency-round.mts "alaira/eficiencia/rounds/$1.json"
