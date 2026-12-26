"""Rerun one December MuJoCo scenario with the fixture and centred start.

Compare the baseline and saved tuned gains against both archived episodes.
This skips training and does not verify the rest of the study or any hardware.
"""
import argparse
from contextlib import closing
import json
import math
from pathlib import Path

STUDY = Path(__file__).resolve().parents[2] / "outputs/talos-2026-12-13/experiment"


def rerun(name):
    # Keep help and invalid-case handling independent of the simulation packages.
    from commissioning_trial import ARCHIVE, START, ReleaseTrial, evaluate, scenarios
    import numpy as np

    cases = [case for case in scenarios() if case["name"] == name]
    if len(cases) != 1:
        raise ValueError(f"Expected one simulation scenario named {name}")
    # Derive the input from the scenario definition as in commissioning_trial.study().
    # In particular, randomized cases must draw their initial pitch after randomization.
    case = cases[0]
    case["seed"] += 94000
    with closing(ReleaseTrial(ARCHIVE, 10)) as env:
        env.randomize = case.get("randomize", False)
        _, state = env.reset(seed=case["seed"], options=case)
        case.update(centered=True, pitch_deg=state["pitch_deg_truth"] + math.degrees(env.nominal_pitch))
    search = json.loads((STUDY / "search.json").read_text(encoding="utf-8"))
    tuned = np.asarray(search["gains"], dtype=float)
    if tuned.shape != START.shape or not np.isfinite(tuned).all():
        raise ValueError("Invalid saved controller gains")
    controllers = (("initial", START), ("fit", tuned))
    return [evaluate((ARCHIVE, label, gains, True, case))[0] for label, gains in controllers]


def check_pair(name, episodes):
    expected = []
    for label in ("initial", "fit"):
        matches = [row for row in episodes if row["name"] == name and row["controller"] == label
                   and row["fixture"] is True and row["centered"] is True]
        if len(matches) != 1:
            raise ValueError(f"Expected one archived {label} episode for {name}, found {len(matches)}")
        expected.append(matches[0])
    actual = rerun(name)
    for saved, fresh in zip(expected, actual, strict=True):
        # Compare JSON values exactly, including boolean flags (True == 1 in Python).
        changed = sorted(k for k in saved.keys() | fresh.keys() if k not in saved or k not in fresh
                         or json.dumps(saved[k], allow_nan=False) != json.dumps(fresh[k], allow_nan=False))
        if changed:
            raise ValueError(f"{name} {saved['controller']} differs in {', '.join(changed)}")
    return actual


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scenario", help="December case name, e.g. height_0.18, randomized_0 or lag_1.5x")
    args = parser.parse_args()
    try:
        episodes = json.loads((STUDY / "episodes.json").read_text(encoding="utf-8"))
        pair = check_pair(args.scenario, episodes)
    except (ValueError, KeyError, OSError, ImportError) as exc:
        parser.exit(1, f"Pair check failed: {exc}\n")

    print(f"Matched two simulated episodes for {args.scenario}, seed {pair[0]['seed']}, "
          "fixture on, centred start, saved tuning")
    for row in pair:
        speed = f"{row['speed_rms_m_s_truth']:.8f} m/s" if row["duration_s"] else "unreleased"
        print(f"{row['controller']}  {row['outcome']}  strict={row['strict']}  RMS base speed={speed}")


if __name__ == "__main__":
    main()
