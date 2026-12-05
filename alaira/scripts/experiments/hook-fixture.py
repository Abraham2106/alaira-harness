import json
import sys

def decide(value):
    if not isinstance(value, dict) or type(value.get("operation")) is not str or type(value.get("record")) is not str:
        return "invalid"
    if not value["record"]:
        return "invalid"
    return "allow" if value["operation"] == "read" and value["record"] in ("fixture-01", "fixture-02") else "deny"

try:
    decision = decide(json.load(sys.stdin))
except (ValueError, TypeError):
    decision = "invalid"
print(decision)
