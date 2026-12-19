"""Audit the published TALOS results with Python 3.10+ and the standard library.

Run from any directory. This reads numeric records only. No model loading,
unpickling, network, serial access, simulation or hardware is involved.
"""
import argparse
import csv
import hashlib
import json
from collections import defaultdict
from math import isclose, isfinite
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DECEMBER = ROOT / 'outputs/talos-2026-12-13/experiment'
NOVEMBER = ROOT / 'outputs/talos-training-2026-11-28/training/feedback-cem'
OCTOBER = ROOT / 'outputs/talos-training-2026-10-12/training'
CONFIGS = [
    ('prior', False, False), ('initial', False, False), ('fit', False, False),
    ('fit', True, False), ('fit', False, True), ('prior', True, True),
    ('initial', True, True), ('fit', True, True),
]


def require(ok, context):
    if not ok:
        raise ValueError(context)


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8'))


def table(path):
    with path.open(encoding='utf-8', newline='') as file:
        return list(csv.DictReader(file))


def key(row):
    return row['controller'], row['fixture'], row['centered']


def paired(rows, size=24):
    pairs = {(r['name'], r['seed']) for r in rows}
    require(len(rows) == len(pairs) == size, 'Duplicate or missing cases')
    require(len({name for name, _ in pairs}) == size, 'Repeated case name')
    require(len({seed for _, seed in pairs}) == size, 'Repeated case seed')
    return pairs


def number(value, label):
    require(type(value) in (int, float) and isfinite(value) and value >= 0,
            f'Invalid nonnegative measurement {label}={value!r}')
    return value


def accuracy(r):
    limits = {'pitch_rms_deg': 5, 'joint_rms_deg': 3, 'speed_rms_m_s_truth': 0.1}
    checks = [number(r[k], k) <= limit for k, limit in limits.items()]
    return all(checks)


def score(r):
    duration = number(r['duration_s'], 'duration_s')
    fixture_error = number(r['fixture_limit_deg'], 'fixture_limit_deg')
    if duration == 0:
        require(r['fixture'] and r['outcome'] in {'tracking-error', 'fixture-fall', 'settling-timeout'},
                'Only fixture failures can have zero release time')
        return False, False, False, False
    require(type(r['fell']) is bool and duration <= 10.000001, 'Invalid release record')
    # Match the one-step tolerance in tools/cae/training_session.py.
    survived = not r['fell'] and duration >= 10 - 0.021
    passed = accuracy(r) and survived
    travel = number(r['max_hip_limit_violation_deg'], 'max_hip_limit_violation_deg')
    strict = max(travel, fixture_error) <= 1 and passed
    expected = 'fell' if r['fell'] else 'passed' if passed else 'accuracy'
    require(r['outcome'] == expected, f'Unexpected outcome for {r["name"]}')
    return True, survived, passed, strict


def summarize(episodes):
    groups = defaultdict(list)
    for r in episodes:
        require(type(r['fixture']) is bool and type(r['centered']) is bool, 'Bad conditions')
        groups[key(r)].append(r)
    require(set(groups) == set(CONFIGS), 'Unexpected evaluation groups')
    reference = paired(groups[CONFIGS[0]])
    batches = []
    for controller, fixture, centered in CONFIGS:
        rows = groups[controller, fixture, centered]
        require(paired(rows) == reference, 'Unpaired scenarios or seeds')
        results = []
        for row in rows:
            counters = score(row)
            for field, computed in zip(('survived', 'pass', 'strict'), counters[1:]):
                require(row[field] is computed, f'Wrong {field} in {key(row)} / {row["name"]}')
            results.append(counters)
        released, survived, passed, strict = map(sum, zip(*results))
        batches.append(dict(controller=controller, fixture=fixture, centered=centered, cases=len(rows),
                            released=released, survived=survived, passed=passed, strict=strict))
    return batches


def compare_csv(rows, path):
    lines = table(path)
    require(len(rows) == len(lines), f'Row count mismatch in {path.name}')
    expected_columns = set(rows[0]) if path.name == 'summary.csv' else set(
        'controller fixture centered name seed outcome fixture_s settled_s duration_s survived pass strict '
        'pitch_rms_deg joint_rms_deg speed_rms_m_s_truth drift_m max_hip_limit_violation_deg '
        'fixture_limit_deg max_closure_m wheel_saturation_fraction'.split())
    require(set(lines[0]) == expected_columns, f'Unexpected column set in {path.name}')
    for index, (r, line) in enumerate(zip(rows, lines), 2):
        for field, value in line.items():
            expected = r.get(field, '')
            same = str(expected) == value
            if type(expected) in (float, int):
                same = isclose(float(value), expected, rel_tol=1e-12, abs_tol=1e-12)
            require(same, f'{path.name}:{index} {field} differs from the JSON')


def verify_history():
    for label, survived in [('ppo-fixed-continued', 19), ('ppo-posture-height', 0), ('ppo-posture-v2', 22)]:
        saved = read_json(OCTOBER / label / 'heldout.json')
        rows = [r for r in saved['episodes'] if r['controller'] == 'ppo']
        paired(rows)
        require(sum(r['survived'] for r in rows) == survived, f'Survival mismatch for {label}')
        require(not any(r['survived'] and accuracy(r) for r in rows), f'Accuracy mismatch for {label}')
    rows = table(NOVEMBER / 'comparison.csv')
    expected = {'october-reference': 22, 'ppo-tracking': 21, 'feedback-initial': 0, 'feedback-cem': 0}
    require(len(rows) == 96, 'Missing November records')
    reference = paired([r for r in rows if r['controller'] == 'october-reference'])
    for label, count in expected.items():
        subset = [r for r in rows if r['controller'] == label]
        require(paired(subset) == reference, f'Unpaired November cases for {label}')
        require(sum(r['survived'] == 'True' for r in subset) == count, f'Survival mismatch for {label}')
        for r in subset:
            require(r['survived'] in ('True', 'False') and r['pass'] == 'False', 'Bad November flags')
            measured = {k: float(r[k]) for k in ('pitch_rms_deg', 'joint_rms_deg', 'speed_rms_m_s_truth')}
            require(not (accuracy(measured) and r['survived'] == 'True'), f'Accuracy mismatch for {label}')


def verify():
    verify_history()
    episodes = read_json(DECEMBER / 'episodes.json')
    batches = summarize(episodes)
    compare_csv(episodes, DECEMBER / 'episodes.csv')
    compare_csv(batches, DECEMBER / 'summary.csv')
    require([r['strict'] for r in batches] == [0, 0, 0, 2, 0, 0, 18, 17],
            'Update the published strict-pass totals before changing the archive')
    dashboard = read_json(ROOT / 'src/data/commissioningReview.json')
    search = read_json(DECEMBER / 'search.json')
    require(search['hardware_validated'] is False and dashboard['verified_hardware'] is False,
            'Simulation must not be labeled as hardware validation')
    require(dashboard['batches'] == batches, 'Dashboard counts differ from the trial records')
    require(dashboard['center'] == search['nominal_pitch_deg'], 'Start offset mismatch')
    require(sum(g['steps'] for g in search['history']) == dashboard['training_steps'], 'Step count mismatch')
    require(len(dashboard['replays']) == 5, 'Expected five dashboard replays')
    seen = set()
    for replay in dashboard['replays']:
        identity = replay['fixture'], replay['centered'], replay['case']
        require(identity not in seen, f'Duplicate replay {identity}')
        seen.add(identity)
        matches = [r for r in episodes if r['controller'] == 'fit'
                   and (r['fixture'], r['centered'], r['name']) == identity]
        require(len(matches) == 1 and replay['outcome'] == matches[0]['outcome'], 'Replay outcome mismatch')
        frames = replay['frames']
        require(len(frames) == round(matches[0]['duration_s'] / .02), 'Replay duration mismatch')
        for index, frame in enumerate(frames, 1):
            require(len(frame) == 7 and all(map(isfinite, frame)), f'Invalid frame in {identity}')
            require(isclose(frame[0], index * .02, abs_tol=1e-6), f'Discontinuous replay in {identity}')
    print('PASS  October PPO summaries, 96 November trials, 192 December trials and five dashboard replays')
    print('Strict passes per 24 cases:', [b['strict'] for b in batches])


def compare_fresh(folder):
    """Compare a separate run with all archived cases and the five dashboard excerpts."""
    require(folder.resolve() != DECEMBER.resolve(), 'Use a new output directory')
    saved = read_json(DECEMBER / 'episodes.json')
    actual = read_json(folder / 'episodes.json')
    require(actual == saved, 'Fresh episode measurements differ from the original run')
    compare_csv(actual, folder / 'episodes.csv')
    batches = summarize(actual)
    compare_csv(batches, folder / 'summary.csv')
    original = read_json(DECEMBER / 'search.json')
    current = read_json(folder / 'search.json')
    # The public script defaults to paths relative to this checkout.
    script = 'commissioning_trial.py'
    original['sha256'][script] = hashlib.sha256(
        (ROOT / 'tools/cae' / script).read_bytes()).hexdigest()
    require(current == original, 'Search settings, scores or source fingerprints differ')
    dashboard = read_json(ROOT / 'src/data/commissioningReview.json')
    replay_data = read_json(folder / 'review.json')
    expected = dashboard.pop('replays')
    generated = replay_data.pop('replays')
    require(dashboard == replay_data and len(generated) == 8, 'Unexpected review data')
    keys = {(r['fixture'], r['centered'], r['case']) for r in generated}
    require(len(keys) == len(generated), 'Duplicate replays in the fresh run')
    require(all(generated.count(r) == 1 for r in expected), 'Saved replays differ from the fresh run')
    print('PASS  Matched all 192 episodes, eight batches, fitted parameters and five dashboard replays')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--compare', type=Path, help='Compare with a fresh December experiment folder')
    args = parser.parse_args()
    verify()
    if args.compare:
        compare_fresh(args.compare)
