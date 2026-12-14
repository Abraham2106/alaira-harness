#!/bin/sh
# Preserve reset and retry windows. Nothing runs unless this script is explicitly started.
id="$1"; [ -n "$id" ] || { echo "usage: schedule.sh <round-id>"; exit 2; }
cd "$(dirname "$0")/../.." || exit 2
log=".runtime/efficiency/$id.schedule.log"; mkdir -p .runtime/efficiency
receipts=".runtime/efficiency/$id/receipts.jsonl"
next_reset() { now=$(date -u +%s); reset=$(date -u -d 'today 00:01' +%s); [ "$now" -lt "$reset" ] || reset=$(date -u -d 'tomorrow 00:01' +%s); echo $((reset - now)); }
retry_hint() { tail -1 "$receipts" 2>/dev/null | sed -n 's/.*"retryAfterSeconds":\([0-9][0-9]*\).*/\1/p'; }
wait_for() {
  seconds="$1"; hint=$(retry_hint)
  if [ -n "$hint" ] && [ "$hint" -gt "$seconds" ]; then seconds="$hint"; fi
  echo "$(date -u +%FT%TZ) wait $seconds seconds ($2)" >> "$log"
  sleep "$seconds"
}
[ "${NOW:-0}" = 1 ] || wait_for "$(next_reset)" "daily reset"
w=0
windows=7
while [ "$w" -lt "$windows" ]; do
  w=$((w+1))
  sh alaira/eficiencia/run-window.sh "$id" >> "$log" 2>&1; code=$?
  echo "$(date -u +%FT%TZ) invocation $w exit=$code" >> "$log"
  case "$code" in
    0) exit 0 ;;
    74|75)
      [ "$w" -lt "$windows" ] || break
      if [ "$code" = 74 ]; then wait_for 900 'transient limit'
      else wait_for "$(next_reset)" 'daily limit'; fi ;;
    *) exit "$code" ;;
  esac
done
exit 3
