import unittest

from dependencies import summarize


class DependencyTest(unittest.TestCase):
    def test_peer_cycle_does_not_absorb_entry_or_leaf(self):
        packages = {
            "entry": {"dependencies": {"a": "*", "external": "*"}},
            "a": {"dependencies": {"b": "*"}, "peerDependencies": {"b": "*"}},
            "b": {"dependencies": {"leaf": "*"}, "peerDependencies": {"a": "*"}},
            "leaf": {},
        }
        direct = summarize(packages, ["dependencies"])
        self.assertEqual(direct["cycles"], [])
        self.assertEqual(direct["withoutInbound"], ["entry"])
        peers = summarize(packages, ["dependencies", "peerDependencies"])
        self.assertEqual(peers["cycles"], [["a", "b"]])
        self.assertEqual(peers["edges"], 4)

    def test_self_reference(self):
        self.assertEqual(summarize({"a": {"devDependencies": {"a": "*"}}},
                                   ["devDependencies"])["cycles"], [["a"]])


if __name__ == "__main__":
    unittest.main()
