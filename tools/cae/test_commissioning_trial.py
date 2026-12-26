"""Offline regression checks. Run with python -B tools/cae/test_commissioning_trial.py."""
import unittest
from concurrent.futures import ProcessPoolExecutor
from contextlib import closing

import commissioning_trial as trial


class TrialReuseTests(unittest.TestCase):
    def test_trim_follows_in_place_target_changes(self):
        with closing(trial.ReleaseTrial(trial.ARCHIVE, 10)) as env:
            env.balance_trim()
            for side in (0, 1):
                env.q_target[side] += 0.01
                self.assertEqual(env.balance_trim(), trial.TalosEnv.balance_trim(env))

    def test_evaluation_after_randomized_search_matches_fresh_trial(self):
        search = (trial.ARCHIVE, trial.START, [
            {"name": "fit", "seed": 3646365, "pitch_deg": -5.7, "randomize": True, "lag_factor": 1.01}
        ])
        evaluation = (trial.ARCHIVE, "fit", trial.START, True, {
            "name": "nominal_pitch_+0", "seed": 95003, "pitch_deg": -5.95, "centered": True
        })
        # Force the same worker to switch from a 3 s search to a 10 s evaluation.
        with ProcessPoolExecutor(max_workers=1, initializer=trial._init_worker,
                                 initargs=(trial.ARCHIVE,)) as pool:
            self.assertEqual(pool.submit(trial.assess, search).result(), trial.assess(search))
            result = pool.submit(trial.evaluate, evaluation).result()
        self.assertGreater(result[0]["duration_s"], 3)
        self.assertEqual(result, trial.evaluate(evaluation))


if __name__ == "__main__":
    unittest.main()
