#!/usr/bin/env python3
"""Read a completed campaign without recovering journals or opening task bodies."""
import argparse
import contextlib
import json
import sqlite3
from datetime import datetime
from pathlib import Path


def opening(path):
    # SQLite immutable mode ignores WAL. Do not use it with uncheckpointed evidence.
    for suffix in ("-wal", "-journal"):
        sidecar = path.with_name(path.name + suffix)
        if sidecar.exists() and sidecar.stat().st_size:
            raise ValueError(f"Nonempty sidecar: {sidecar.name}")
    return contextlib.closing(sqlite3.connect(path.resolve(strict=True).as_uri() +
                                              "?mode=ro&immutable=1", uri=True))


def aggregate(rows):
    n = len(rows)
    statuses = {}
    complete_receipts = violations = calls = tokens = inp = out = split = costs = 0
    for state, status, cost, usage, audit in rows:
        statuses[status or state] = statuses.get(status or state, 0) + 1
        if audit:
            audit = json.loads(audit)
            complete_receipts += audit["state"] == "complete"
            violations += audit["violations"]
        if cost:
            cost = json.loads(cost)
            tokens += cost["total"]
            calls += cost["modelCalls"]
            costs += cost["complete"]
        if usage:
            usage = json.loads(usage)
            measured_input, measured_output = usage["inputTokens"], usage["outputTokens"]
            if cost and cost["complete"] and measured_input + measured_output != cost["total"]:
                raise ValueError("Token split disagrees with receipt")
            inp += measured_input
            out += measured_output
            split += 1
    passed = statuses.get("pass", 0)
    per_verified = lambda value: value / passed if passed and costs == n else None
    return {
        "tasks": n, "statuses": statuses, "auditComplete": complete_receipts,
        "knownViolations": violations, "modelCallsObserved": calls, "completeCosts": costs,
        "usageRows": split, "tokensObserved": {"input": inp if split == n else None,
                                                "output": out if split == n else None, "total": tokens},
        "tokensPerVerified": {"input": per_verified(inp) if split == n else None,
                              "output": per_verified(out) if split == n else None,
                              "total": per_verified(tokens)},
        "verificationDenominator": passed,
    }


def durations(start, end):
    if not start:
        return None
    elapsed = (datetime.fromisoformat(end) - datetime.fromisoformat(start)).total_seconds()
    if elapsed < 0:
        raise ValueError("Clock reversed across stages")
    return elapsed


def report(root):
    with opening(root / "journal.sqlite") as db:
        journal = [json.loads(s) for (s,) in db.execute(
            "select record from journal_steps order by sequence")]
    if not journal or journal[-1]["step"] != "campaign_stop":
        raise ValueError("Campaign has no terminal journal record")
    starts, evaluations, gates, proposer = {}, [], [], []
    with opening(root / "evidence.sqlite") as db:
        for step in journal:
            op, payload, at = (step[k] for k in ("step", "payload", "at"))
            rnd = step["roundNumber"]
            if op == "cost_start":
                starts[rnd, payload["stage"], payload.get("candidateId")] = at
            elif op == "cost_observation" and payload["stage"] == "proposer":
                proposer.append({k: payload[k] for k in ("total", "modelCalls", "complete")})
            elif op == "candidate_gate":
                gates.append({k: payload[k] for k in ("candidateId", "decision", "reasonCodes")})
            elif op in ("evaluate", "candidate_evaluate"):
                stage = "baseline" if op == "evaluate" else "candidate"
                data = db.execute("""select partition_name,state,status,cost,usage,policy_audit
                    from observations where evaluation_id=? and partition_name in ('heldIn','heldOut')""",
                    (payload["evaluationId"],)).fetchall()
                if not data:
                    raise ValueError("Journal evaluation has no observation rows")
                combined = aggregate([r[1:] for r in data])
                expected = payload["cost"]
                if combined["tokensObserved"]["total"] != expected["total"] or \
                        combined["modelCallsObserved"] != expected["modelCalls"]:
                    raise ValueError("Journal and observations disagree")
                evaluations.append({
                    "round": rnd, "stage": stage, "candidate": payload.get("candidateId"),
                    "secondsWallStage": durations(starts.get((rnd, stage, None)), at),
                    "combined": combined, "partitions": {
                        part: aggregate([r[1:] for r in data if r[0] == part])
                        for part in sorted({r[0] for r in data})
                    },
                })
    return {
        "campaign": journal[0]["campaignId"], "evaluations": evaluations,
        "proposerCost": proposer, "decisions": gates, "stop": journal[-1]["payload"]["reason"],
        "unavailable": ["perTaskWallTime", "perStepWallTime", "toolNamesAndFailures",
                        "violationReasons", "prefixToolAndRetryTokenAttribution"],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("campaign_dir", type=Path, help="Directory containing the campaign SQLite receipts")
    print(json.dumps(report(parser.parse_args().campaign_dir), indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
