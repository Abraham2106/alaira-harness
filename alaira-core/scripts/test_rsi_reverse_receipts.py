import hashlib
import importlib.util
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

spec = importlib.util.spec_from_file_location("scorer", Path(__file__).with_name("rsi-score-scout.py"))
scorer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(scorer)


class ReverseReceiptTests(unittest.TestCase):
    def test_reuse_is_exact_ordered_prefix_of_typed_rate_limit_source(self):
        plan = dict.fromkeys(("version", "surface", "inputBoundaryDigest", "success", "policy", "tasks", "arms",
                             "route", "learned", "completionLimitPerGeneration", "taskDeadlineMs", "requestGapMs",
                             "paceDigest", "observerDigest", "surfaceDigest", "readLabelDigest", "replication",
                             "order"), "frozen")
        valid = {"task": "synthetic", "arm": "target", "cost": {"complete": True},
                 "policyAudit": {"state": "complete"}}
        halted = {"task": "synthetic", "arm": "base", "status": "infra",
                  "category": "rate-limit", "providerFailures": {"RATE_LIMIT": 1}}
        old_id = "tinsel-readlabel-reverse1"
        terminal = {"terminal": "interrupted"}

        def write(path, rows):
            raw = ("\n".join(map(json.dumps, rows)) + "\n").encode()
            path.write_bytes(raw)
            return hashlib.sha256(raw).hexdigest()

        with TemporaryDirectory(prefix="alaira-replica-receipt-") as root:
            old, new = (Path(root) / ("scout-tinsel-readlabel-reverse" + i) / "receipts.jsonl" for i in ("1", "2"))
            old.parent.mkdir()
            new.parent.mkdir()
            digest = write(old, [plan, valid, halted, terminal])
            header = {**plan, "sourceReceiptDigest": digest, "retainedPrefix": 1, "resumedFrom": old_id}
            retained = {**valid, "reusedFrom": old_id}
            rows = [header, retained]
            write(new, rows)
            self.assertEqual(scorer.read_receipts(new), rows)
            write(new, [header, {**retained, "task": "changed"}])
            with self.assertRaisesRegex(ValueError, "differs"):
                scorer.read_receipts(new)
            write(new, rows)
            write(old, [plan, valid, {**halted, "category": "timeout"}, terminal])
            with self.assertRaisesRegex(ValueError, "digest"):
                scorer.read_receipts(new)


if __name__ == "__main__":
    unittest.main()
