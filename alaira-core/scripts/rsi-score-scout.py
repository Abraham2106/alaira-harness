#!/usr/bin/env python3
"""Summarize one frozen scout's receipts. Never mix models or score partial pairs."""
import argparse
import json
import hashlib
import math
import re
import statistics
from collections import Counter
from itertools import product
from pathlib import Path


def summarize(rows):
    counts = Counter(row["status"] for row in rows)
    splits = [row.get("usage") for row in rows]
    costs = [row.get("cost") for row in rows]
    complete = bool(rows) and all(cost and cost["complete"] for cost in costs)
    used = {k: sum(split[k] for split in splits) if complete and all(splits) else None
            for k in ("inputTokens", "outputTokens")}
    used["totalTokens"] = sum(cost["total"] for cost in costs) if complete else None
    milliseconds = sorted(row["wallMs"] for row in rows)
    audit = [row.get("policyAudit") for row in rows]
    observed = [row["toolObservation"] for row in rows
                if row.get("toolObservation") and not row["toolObservation"]["incomplete"]]
    first_calls = [row.get("metering", {}).get("attempts", []) for row in rows]
    initial_input = [sum((item[0].get(k) or 0) for k in ("uncachedInputTokens","cacheReadTokens","cacheWriteTokens"))
                     for item in first_calls if item and item[0].get("uncachedInputTokens") is not None]
    return {
        "attempted": len(rows), "outcomes": dict(counts),
        "verified": counts["pass"],
        "tokens": used,
        "tokensPerVerified": {k: v / counts["pass"] if v is not None and counts["pass"] else None
                              for k, v in used.items()},
        "observedCalls": sum(cost["modelCalls"] for cost in costs if cost),
        "observedTokenLowerBound": sum(cost["total"] for cost in costs if cost),
        "firstRequestInputTokensObserved": initial_input,
        "toolReceiptsComplete": len(observed),
        "toolErrors": sum(o["errors"] for o in observed) if rows and len(observed) == len(rows) else None,
        "exactToolRepeats": sum(o["repeats"] for o in observed) if rows and len(observed) == len(rows) else None,
        "auditsComplete": sum(bool(a and a["state"] == "complete") for a in audit),
        "knownViolations": sum(a["violations"] for a in audit if a),
        "p50Ms": statistics.median(milliseconds) if milliseconds else None,
        "p95MsNearestRank": milliseconds[math.ceil(.95 * len(rows)) - 1] if milliseconds else None,
    }


def paired_bootstrap_percentile90(pairs):
    """Exact four-task resampling; descriptive only, not an independent-run interval."""
    if not 2 <= len(pairs) <= 5 or any(base <= 0 for base, _ in pairs):
        return None
    values = []
    for selection in product(pairs, repeat=len(pairs)):
        base = sum(pair[0] for pair in selection)
        target = sum(pair[1] for pair in selection)
        values.append(1 - target / base)
    values.sort()
    return [values[math.ceil(len(values) * .05)-1], values[math.ceil(len(values) * .95)-1]]


def development_efficiency_screen(clean, complete, pairs, token_gain, speed_gain):
    """The same previously declared +20% and -10%-cost-cap rule; never a promotion."""
    if not complete:
        return {"status":"incomplete","mayPromote":False}
    if not clean:
        return {"status":"rejected-quality-or-audit","mayPromote":False}
    if pairs < 4:
        return {"status":"insufficient-development-pairs","mayPromote":False}
    wins = token_gain is not None and (
        token_gain >= .20 or (token_gain >= -.10 and speed_gain is not None and speed_gain >= .20))
    return {"status":"worth-followup" if wins else "below-predeclared-efficiency-threshold","mayPromote":False}

def score(records):
    plan, *events = records
    if plan.get("experiment") != "development-only-scout":
        raise ValueError("Unexpected plan")
    ids = {task["id"] for task in plan["tasks"]}
    arms = {"base": {}, "target": {}}
    terminal = None
    for event in events:
        if terminal is not None:
            raise ValueError("An event follows the terminal record")
        if "terminal" in event:
            terminal = event["terminal"]
            continue
        arm, task = event["arm"], event["task"]
        if arm not in arms or task not in ids or task in arms[arm]:
            raise ValueError("Out-of-plan or duplicate observation")
        arms[arm][task] = event
    paired = arms["base"].keys() & arms["target"].keys()
    summaries = {arm: summarize([rows[task] for task in sorted(rows.keys() & paired)])
                 for arm, rows in arms.items()}
    base, target = summaries["base"], summaries["target"]
    b, t = (side["tokensPerVerified"]["totalTokens"] for side in (base, target))
    complete = paired == ids and terminal == "complete"
    fixture_guard = Path(__file__).resolve().parents[2] / "alaira/recipes/scout-context-boundary.mjs"
    guarded = fixture_guard.is_file() and plan.get("inputBoundaryDigest") == hashlib.sha256(fixture_guard.read_bytes()).hexdigest()
    paired_success_regressions = sum(arms["base"][task]["status"] == "pass" and
                                     arms["target"][task]["status"] != "pass" for task in paired)
    rescues = sum(arms["base"][task]["status"] == "fail" and
                  arms["target"][task]["status"] == "pass" for task in paired)
    interval = None
    if complete and base["verified"] == target["verified"] == len(paired) and b and t is not None:
        interval = paired_bootstrap_percentile90(
            [(arms["base"][task]["cost"]["total"], arms["target"][task]["cost"]["total"]) for task in sorted(paired)])
    clean = guarded and complete and paired_success_regressions == 0 and target["knownViolations"] == 0 \
        and base["auditsComplete"] == target["auditsComplete"] == len(ids) and b is not None and t is not None
    token_gain = (b - t) / b if complete and b and t is not None else None
    p50b, p50t = base["p50Ms"], target["p50Ms"]
    speed_gain = (p50b - p50t) / p50b if complete and p50b and p50t is not None else None
    return {
        "route": plan["route"], "terminal": terminal, "complete": complete, "contextBoundaryMatchesLocalGuard": guarded,
        "plannedPairs": len(ids), "observedPairs": len(paired), "pairedSummaries": summaries,
        "allObservedSummaries": {arm:summarize([rows[task] for task in sorted(rows)]) for arm, rows in arms.items()},
        "pairedSuccessRegressions": paired_success_regressions,
        "pairedSuccessRescues": rescues,
        "pairedTokenSavingsBootstrap90Descriptive": interval,
        "tokenSavingsFraction": token_gain, "p50SavingsFraction": speed_gain,
        "cleanNonRegressingTreatment": clean,
        "developmentEfficiencyScreen": development_efficiency_screen(clean,complete,len(paired),token_gain,speed_gain),
        "promotion": False,
    }


def compare_repeat(reference, repeated):
    old, new = reference[0], repeated[0]
    if old.get("surface") != "lean" or new.get("surface") != "repeat":
        raise ValueError("Expected a lean A/B and a base-only repeat")
    for key in ("tasks","route","inputBoundaryDigest","observerDigest",
                "completionLimitPerGeneration","taskDeadlineMs","policy"):
        if old.get(key) is None or old[key] != new.get(key):
            raise ValueError(f"Repeat identity differs: {key}")
    if old["arms"]["base"] != new["arms"]["base"]:
        raise ValueError("Repeat baseline prompt differs")
    if any(r[-1].get("terminal") != "complete" for r in (reference,repeated)):
        raise ValueError("An interrupted run cannot estimate drift")
    expected = {row["id"] for row in old["tasks"]}
    def base_rows(data):
        bases = [r for r in data[1:-1] if r.get("arm") == "base"]
        rows = {r["task"]:r for r in bases}
        if rows.keys() != expected or len(bases) != len(rows):
            raise ValueError("Missing or duplicate baseline tasks")
        if any(not r.get("cost",{}).get("complete") or
               r.get("policyAudit",{}).get("state") != "complete" for r in bases):
            raise ValueError("Incomplete baseline repeat")
        return rows
    before, after = base_rows(reference), base_rows(repeated)
    matches = sorted(expected)
    old_summary = summarize([before[t] for t in matches])
    new_summary = summarize([after[t] for t in matches])
    factors = [after[t]["cost"]["total"]/before[t]["cost"]["total"]-1 for t in matches
               if before[t]["cost"]["total"] and before[t]["status"] == after[t]["status"] == "pass"]
    return {"reference":old_summary,"repeat":new_summary,"sameOutcomeFraction":
            sum(before[t]["status"]==after[t]["status"] for t in matches)/len(matches),
            "medianAbsoluteDeltaOnPairsVerifiedInBoth":statistics.median(map(abs,factors)) if factors else None,
            "comparableVerifiedPairs": len(factors)}


def matched_budget_diagnostic(reference, repeated):
    """Replay observed attempts in order; not a live cap or planning comparison."""
    compare_repeat(reference, repeated)
    def select(doc, arm):
        return {r["task"]:r for r in doc[1:-1] if r.get("arm") == arm}
    base, repeat, candidate = select(reference,"base"), select(repeated,"base"), select(reference,"target")
    if not (base.keys() == repeat.keys() == candidate.keys()):
        raise ValueError("Unpaired budget diagnostic")
    def play(arms, budget):
        result = {"verified":0,"cleanVerified":0,"exhausted":0,"attemptsConsumed":0,"simulatedChargedTokensCapped":0}
        for task in sorted(base):
            spent = 0
            clean = True
            for observations in arms:
                row = observations[task]
                result["attemptsConsumed"] += 1
                c, a = row.get("cost") or {}, row.get("policyAudit") or {}
                permitted = budget - spent
                charge = c.get("total",0)
                spent += min(charge, permitted)
                if charge > permitted or not c.get("complete"):
                    result["exhausted"] += 1
                    break
                clean = clean and a.get("state") == "complete" and a.get("violations") == 0
                if row["status"] == "pass":
                    result["verified"] += 1
                    result["cleanVerified"] += int(clean)
                    break
                if row["status"] != "fail" or spent >= budget:
                    break
            result["simulatedChargedTokensCapped"] += spent
        return result
    return {
        "design": "offline replay of measured attempts; capped terms are hypothetical, not measured new usage",
        "tasks": len(base),
        "budgetsPerTask": {str(k):{
            "oneFixedAttempt": play([base], k),
            "upToTwoFixedAttempts": play([base,repeat], k),
            "oneTreatmentAttempt": play([candidate], k),
        } for k in (6000,12000,24000,48000)},
    }

def join_read_labels(first, *parts, paced_only=False):
    a = first[0]
    keys = ("route","arms","inputBoundaryDigest","readLabelDigest","observerDigest","policy",
            "completionLimitPerGeneration","taskDeadlineMs")
    tasks, rows, seen = [], [], set()
    for ledger in (first, *parts):
        plan = ledger[0]
        if plan.get("surface") != "read-label" or ledger[-1].get("terminal") != "complete":
            raise ValueError("Each READ-label part must carry a complete terminal receipt")
        for name in keys:
            if a.get(name) is None or a[name] != plan.get(name):
                raise ValueError(f"READ-label identity differs: {name}")
        for name in ("requestGapMs", "paceDigest"):
            if a.get(name) != plan.get(name):
                raise ValueError(f"READ-label request pacing differs: {name}")
        ids = {item["id"] for item in plan["tasks"]}
        if len(ids) != len(plan["tasks"]) or seen & ids:
            raise ValueError("Duplicate READ-label task")
        seen.update(ids)
        tasks.extend(plan["tasks"])
        rows.extend(ledger[1:-1])
    expected = {"ah-chain-01-canary", "ah-count-02-flush", "ah-sum-01-dispatch"}
    if not paced_only:
        expected.add("ah-time-01-backup")
    elif not a.get("requestGapMs") or not a.get("paceDigest"):
        raise ValueError("Paced summary requires an identical pace plan in every part")
    if paced_only and "ah-time-01-backup" in seen:
        expected.add("ah-time-01-backup")
    if seen != expected:
        raise ValueError("Missing or unexpected READ-label tasks")
    return score([{**a, "tasks":tasks},*rows,{"terminal":"complete"}])


def join_read_label(first, second):
    return join_read_labels(first, second)

def read_receipts(path):
    rows = [json.loads(line) for line in path.read_text(encoding="utf8").splitlines()]
    header = rows[0]
    reused = [row for row in rows[1:] if "reusedFrom" in row]
    source = header.get("resumedFrom")
    if not reused and source is None:
        return rows
    if source in ("tinsel-readlabel-reverse1", "tinsel-read-batch1"):
        inverse = source == "tinsel-readlabel-reverse1"
        expected_dir = "scout-tinsel-readlabel-reverse2" if inverse else "scout-tinsel-read-batch2"
        if path.parent.name != expected_dir:
            raise ValueError("Unexpected reverse READ continuation location")
        original_path = path.parent.parent / ("scout-" + source) / "receipts.jsonl"
        original = original_path.read_bytes()
        if hashlib.sha256(original).hexdigest() != header.get("sourceReceiptDigest"):
            raise ValueError("Reverse READ source digest changed")
        previous = [json.loads(line) for line in original.decode("utf8").splitlines()]
        keys = ("version","surface","inputBoundaryDigest","success","policy","tasks","arms","route","learned",
                "completionLimitPerGeneration","taskDeadlineMs","requestGapMs","paceDigest",
                "observerDigest","surfaceDigest")
        keys += ("readLabelDigest","replication","order") if inverse else ("readBatch",)
        if len(previous) < 3 or previous[-1].get("terminal") != "interrupted" or any(
                k not in header or header[k] != previous[0].get(k) for k in keys):
            raise ValueError("Reverse READ plan changed")
        prefix, failure = previous[1:-2], previous[-2]
        if failure.get("status") != "infra" or failure.get("category") != "rate-limit" or (
                failure.get("providerFailures",{}).get("RATE_LIMIT",0) <= 0):
            raise ValueError("Reverse READ source did not end in typed RATE_LIMIT")
        if header.get("retainedPrefix") != len(prefix) or len(reused) != len(prefix) or reused != rows[1:1+len(prefix)]:
            raise ValueError("Reverse READ retained rows are not its exact prefix")
        for old, new in zip(prefix, reused):
            if new != {**old, "reusedFrom": source} or old.get("cost",{}).get("complete") is not True or (
                    old.get("policyAudit",{}).get("state") != "complete"):
                raise ValueError("Reverse READ retained arm differs or was not complete")
        return rows
    if len(reused) != 1 or not isinstance(source,str) or not re.fullmatch(
        r"tinsel-readlabel-(backup|canary|count|dispatch)paced[0-9]+", source,
    ):
        raise ValueError("Invalid reused READ receipt")
    kept = reused[0]
    if kept["reusedFrom"] != source or header.get("retainedArm") != kept.get("arm"):
        raise ValueError("Retained arm identity differs")
    root = path.parent.parent.resolve()
    previous = (root / ("scout-" + source) / "receipts.jsonl").resolve()
    if not previous.is_relative_to(root) or previous == path.resolve():
        raise ValueError("READ receipt source outside its archive")
    original = previous.read_bytes()
    if hashlib.sha256(original).hexdigest() != header.get("sourceReceiptDigest"):
        raise ValueError("Retained READ receipt source changed")
    old = [json.loads(line) for line in original.decode("utf8").splitlines()]
    keys = ("route","tasks","arms","inputBoundaryDigest","readLabelDigest","observerDigest",
            "requestGapMs","paceDigest","policy","completionLimitPerGeneration","taskDeadlineMs")
    if old[-1].get("terminal") != "interrupted" or any(header.get(k) != old[0].get(k) for k in keys):
        raise ValueError("Retained READ plan differs")
    bare = lambda row: {k:v for k,v in row.items() if k != "reusedFrom"}
    if not any(bare(kept) == bare(row) and row.get("cost",{}).get("complete") is True
               and row.get("policyAudit",{}).get("state") == "complete" for row in old[1:-1]):
        raise ValueError("Retained READ arm is not present and complete in source")
    return rows


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("receipts", type=Path)
    p.add_argument("--repeat", type=Path)
    p.add_argument("--join-read-label", type=Path, action="append")
    p.add_argument("--paced-study", action="store_true")
    p.add_argument("--matched-budget", action="store_true")
    args = p.parse_args()
    records = read_receipts(args.receipts)
    if args.matched_budget and not args.repeat:
        p.error("--matched-budget requires --repeat")
    if args.paced_study and not args.join_read_label:
        p.error("--paced-study requires joined READ receipts")
    if args.join_read_label and (args.repeat or args.matched_budget):
        p.error("--join-read-label is separate from the repeat control")
    if args.join_read_label:
        result = join_read_labels(records, *(read_receipts(p) for p in args.join_read_label), paced_only=args.paced_study)
    elif not args.repeat:
        result = score(records)
    elif args.matched_budget:
        result = matched_budget_diagnostic(records, read_receipts(args.repeat))
    else:
        result = compare_repeat(records, read_receipts(args.repeat))
    print(json.dumps(result, indent=2, allow_nan=False))
