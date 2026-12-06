#!/bin/sh
# Run one efficiency round across quota windows with the configured key only. Waits for the next 00:01 UTC reset,
# runs, and on a 429 pause (exit 75) retries once after 15 minutes; if that pauses again without new complete rows,
# waits for the next reset. Stops when the round is complete or after 7 windows. Log: .runtime/efficiency/<id>.schedule.log
id="$1"; [ -n "$id" ] || { echo "usage: schedule.sh <round-id>"; exit 2; }
cd /c/ah/wt/mono || exit 2
log=".runtime/efficiency/$id.schedule.log"; mkdir -p .runtime/efficiency
rows() { n=$(grep -c '"status":"\(pass\|fail\)"' ".runtime/efficiency/$id/receipts.jsonl" 2>/dev/null); echo "${n:-0}"; }
next_reset() { echo $(( $(date -u -d "tomorrow 00:01" +%s) - $(date -u +%s) )); }
w=0
[ "${NOW:-0}" = 1 ] || { s=$(next_reset); echo "$(date -u +%FT%TZ) wait ${s}s for reset" >> "$log"; sleep "$s"; }
while [ $w -lt 7 ]; do
  w=$((w+1)); before=$(rows)
  echo "$(date -u +%FT%TZ) window $w start rows=$before" >> "$log"
  sh alaira/eficiencia/run-window.sh "$id" >> "$log" 2>&1; code=$?
  echo "$(date -u +%FT%TZ) window $w exit=$code rows=$(rows)" >> "$log"
  tail -1 ".runtime/efficiency/$id/receipts.jsonl" | grep -q '"terminal":"complete"' && { echo "round complete" >> "$log"; exit 0; }
  if [ $code -eq 75 ] || [ $code -eq 0 ]; then
    sleep "${RETRY_SECONDS:-900}"; before2=$(rows)
    sh alaira/eficiencia/run-window.sh "$id" >> "$log" 2>&1; code=$?
    echo "$(date -u +%FT%TZ) retry exit=$code rows=$(rows)" >> "$log"
    tail -1 ".runtime/efficiency/$id/receipts.jsonl" | grep -q '"terminal":"complete"' && { echo "round complete" >> "$log"; exit 0; }
    s=$(next_reset); echo "$(date -u +%FT%TZ) paused; wait ${s}s for reset" >> "$log"; sleep "$s"
  else
    echo "unexpected exit $code; stopping" >> "$log"; exit $code
  fi
done
echo "not complete after 7 windows" >> "$log"; exit 3
