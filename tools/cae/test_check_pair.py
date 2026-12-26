"""Offline pair checks with the December simulation dependencies."""
import json
import unittest
from unittest.mock import patch

import check_pair


class PairTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rows = json.loads((check_pair.STUDY / "episodes.json").read_text(encoding="utf-8"))

    def test_published_height_difference(self):
        initial, fit = check_pair.check_pair("height_0.18", self.rows)
        self.assertEqual((initial["seed"], fit["seed"]), (97001, 97001))
        self.assertTrue(initial["strict"])
        self.assertFalse(fit["strict"])
        self.assertLess(initial["speed_rms_m_s_truth"], 0.1)
        self.assertGreater(fit["speed_rms_m_s_truth"], 0.1)

    def test_randomized_initial_pitch(self):
        for row in check_pair.check_pair("randomized_0", self.rows):
            self.assertTrue(row["randomize"])
            self.assertEqual(row["seed"], 96000)

    def test_unreleased_fixture(self):
        for row in check_pair.check_pair("lag_1.5x", self.rows):
            self.assertEqual(row["outcome"], "settling-timeout")
            self.assertNotIn("speed_rms_m_s_truth", row)

    def test_reject_missing_duplicate_and_unknown_before_simulating(self):
        with patch.object(check_pair, "rerun") as simulate:
            for name, rows in [("height_0.18", []), ("height_0.18", self.rows * 2), ("unknown", self.rows)]:
                with self.assertRaises(ValueError):
                    check_pair.check_pair(name, rows)
            simulate.assert_not_called()

    def test_reject_changed_values_even_if_outcomes_match(self):
        pair = [r for r in self.rows if r["name"] == "height_0.18" and r["fixture"]
                and r["centered"] and r["controller"] in ("initial", "fit")]
        for key, value in [("strict", 1), ("drift_m", 0), ("extra", None)]:
            changed = [{**pair[0], key: value}, pair[1]]
            with patch.object(check_pair, "rerun", return_value=changed), self.assertRaisesRegex(ValueError, key):
                check_pair.check_pair("height_0.18", pair)


if __name__ == "__main__":
    unittest.main()
