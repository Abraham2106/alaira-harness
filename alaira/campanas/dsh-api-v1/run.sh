#!/bin/sh
# Runs an audited campaign through the egress gateway. The provider is ALAIRA_PROVIDER (default vercel); its key is
# read by the launcher from .env.local and stays in the gateway, never in DSH. No direct provider route exists.
export ALAIRA_ROOT=C:/ah/wt/mono DSH_TELEMETRY_DISABLED=1 DSH_TELEMETRY_MODE=DISABLED
cd /c/ah/wt/mono && exec node --experimental-transform-types --no-warnings alaira/rsi-auditado.mts "$1"
