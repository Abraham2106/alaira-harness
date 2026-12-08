import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    "rsi_radiografia", Path(__file__).with_name("rsi-radiografia.py"))
tool = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tool)


class EvidenceTests(unittest.TestCase):
    def row(self, status, total, inp, violations=0):
        return ("completed", status, json.dumps({"total": total, "modelCalls": 1, "complete": True}),
                json.dumps({"inputTokens": inp, "outputTokens": total - inp}),
                json.dumps({"state": "complete", "violations": violations}))

    def test_all_attempts_cost_money_in_tokens(self):
        out = tool.aggregate([self.row("pass", 18, 15), self.row("fail", 12, 10, 1)])
        self.assertEqual(out["tokensPerVerified"], {"input": 25, "output": 5, "total": 30})
        self.assertEqual(out["knownViolations"], 1)
        self.assertEqual(out["auditComplete"], 2)

    def test_floor_is_not_zero_tokens_per_verified(self):
        self.assertIsNone(tool.aggregate([self.row("fail", 18, 15)])["tokensPerVerified"]["total"])

    def test_missing_are_not_zero(self):
        out = tool.aggregate([self.row("pass", 18, 15), ("reserved", None, None, None, None)])
        self.assertIsNone(out["tokensObserved"]["input"])
        self.assertIsNone(out["tokensPerVerified"]["total"])
        self.assertEqual(out["statuses"]["reserved"], 1)

    def test_wrong_split_fails_closed(self):
        row = self.row("pass", 18, 15)
        with self.assertRaises(ValueError):
            tool.aggregate([(*row[:3], '{"inputTokens":15,"outputTokens":4}', row[4])])

    def test_running_wal_refused(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "evidence.sqlite"
            path.with_name("evidence.sqlite-wal").write_bytes(b"x")
            with self.assertRaises(ValueError):
                tool.opening(path)


if __name__ == "__main__":
    unittest.main()
