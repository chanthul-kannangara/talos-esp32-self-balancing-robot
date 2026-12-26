"""Regression tests for the engineering criteria. No model or device needed."""
import unittest

from verify_studies import DECEMBER, paired, read_json, score, summarize


def record(**overrides):
    example = {
        'name': 'thresholds', 'fixture': True, 'duration_s': 10.0,
        'fell': False, 'outcome': 'passed', 'fixture_limit_deg': 1,
        'pitch_rms_deg': 5, 'joint_rms_deg': 3, 'speed_rms_m_s_truth': 0.1,
        'max_hip_limit_violation_deg': 1
    }
    return {**example, **overrides}


class ReleaseCriteria(unittest.TestCase):
    def test_inclusive_thresholds(self):
        self.assertEqual(score(record()), (True, True, True, True))

    def test_rms_failure_preserves_survival(self):
        for metric, value in [('speed_rms_m_s_truth', .100001), ('pitch_rms_deg', 5.001),
                              ('joint_rms_deg', 3.001)]:
            with self.subTest(metric=metric):
                r = record(**{metric: value}, outcome='accuracy')
                self.assertEqual(score(r), (True, True, False, False))

    def test_joint_limits_cover_setup_and_release(self):
        for metric in ['fixture_limit_deg', 'max_hip_limit_violation_deg']:
            with self.subTest(metric=metric):
                self.assertEqual(score(record(**{metric: 1.001})), (True, True, True, False))

    def test_release_deadline_tolerance(self):
        self.assertTrue(score(record(duration_s=9.98))[1])
        self.assertFalse(score(record(duration_s=9.96, outcome='accuracy'))[1])

    def test_fall_cannot_pass(self):
        self.assertEqual(score(record(fell=True, outcome='fell')), (True, False, False, False))

    def test_no_release(self):
        timeout = record(duration_s=0, outcome='settling-timeout')
        self.assertEqual(score(timeout), (False, False, False, False))
        with self.assertRaises(ValueError):
            score({**timeout, 'fixture': False})

    def test_nonnumeric_and_invalid_values(self):
        for value in [True, '0.1', -1, float('nan'), float('inf'), None]:
            with self.subTest(value=value), self.assertRaises(ValueError):
                score(record(speed_rms_m_s_truth=value))

    def test_scenario_identity(self):
        for r in [[{'name': 'a', 'seed': 1}, {'name': 'a', 'seed': 2}],
                  [{'name': 'a', 'seed': 1}, {'name': 'b', 'seed': 1}]]:
            with self.assertRaises(ValueError):
                paired(r, 2)

    def test_recorded_difference(self):
        rows = read_json(DECEMBER / 'episodes.json')
        def strict(label):
            return {r['name'] for r in rows if r['controller'] == label and
                    r['fixture'] and r['centered'] and score(r)[3]}
        initial, fit = strict('initial'), strict('fit')
        self.assertEqual(initial - fit, {'height_0.18'})
        self.assertEqual(fit - initial, set())
        self.assertEqual((len(initial), len(fit)), (18, 17))

    def test_tampered_evidence_is_rejected(self):
        rows = read_json(DECEMBER / 'episodes.json')
        for change in [{'seed': 123456789}, {'strict': True}, {'centered': 'True'}]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                summarize([{**rows[0], **change}, *rows[1:]])


if __name__ == '__main__':
    unittest.main()
