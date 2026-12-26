import argparse
import atexit
import math
from concurrent.futures import ProcessPoolExecutor
from contextlib import closing, contextmanager
from pathlib import Path

import mujoco
import numpy as np

from analyse import ROOT, read_json, save_csv, save_json
from talos_env import TalosEnv
from train_feedback import FeedbackPolicy, NAMES
from training_session import digest, rollout, scenarios


ARCHIVE = ROOT / "outputs" / "talos-pivot-model-2026-10-12"
PRIOR = ROOT / "outputs" / "talos-training-2026-11-28" / "training" / "feedback-cem" / "policy.json"
START = np.array([3.0, 0.40, 1.05, 0.0, 0.0])
LOW = np.array([1.0, 0.1, 0.98, -0.025, -0.08])
HIGH = np.array([5.0, 0.85, 1.105, 0.025, 0.08])
PERIOD = 0.02


class NotSettled(Exception):
    pass


class WheelMemory:
    def __init__(self, env, gains):
        self.lookup = env.lookup
        self.gains = gains
        self.correction = np.zeros(2)
        self.command = 0.0
        self.offset = env.nominal_pitch - env.balance_trim()

    def hold(self, observation, load=1.0):
        targets = observation[17:19]
        error = targets - observation[9:11]
        self.correction = np.clip(self.correction + 1.6 * PERIOD * error, -0.23, 0.23)
        torques = self.lookup.action(observation, [0.885 * load, 1.55, 0.115, 0, 0, 0, 0])
        torques[:2] = np.clip(torques[:2] + self.correction, -1, 1)
        return torques

    def __call__(self, observation):
        proportional, derivative, memory, offset, coupling = self.gains
        pitch = math.atan2(observation[0], -observation[2])
        position = [np.interp(angle, self.lookup.grid, coords)
                    for angle, (_, coords, _) in zip(observation[17:19], self.lookup.table)]
        depth = [np.interp(angle, self.lookup.grid, coords)
                 for angle, (_, _, coords) in zip(observation[17:19], self.lookup.table)]
        trim = math.atan2(sum(position), 2 * self.lookup.com_height - sum(depth)) + self.offset
        demand = (memory * self.command + proportional * (pitch - trim - offset)
                  + derivative * observation[4] + coupling * np.mean(observation[11:13]))
        self.command = float(np.clip(demand, -1, 1))
        action = self.hold(observation)
        action[2:] = self.command
        return action


class ReleaseTrial(TalosEnv):
    def __init__(self, source, seconds):
        super().__init__(source, seconds=seconds)
        super().reset(seed=0, options={"pitch_deg": 0})
        axle = (self.data.body("left_wheel").xpos + self.data.body("right_wheel").xpos) / 2
        center = self.data.subtree_com[self.torso_id]
        self.nominal_pitch = math.atan2(axle[0] - center[0], center[2] - axle[2])
        self.lookup = FeedbackPolicy(self)
        self._trim_target = None
        self.supported = False
        self.fixture_lag = 1.0
        self.actor = None

    def balance_trim(self):
        # Randomization leaves the CAD geometry and hip offsets unchanged.
        # Capture both angles by value because step() updates q_target in place.
        target = tuple(self.q_target)
        if target != self._trim_target:
            self._trim = super().balance_trim()
            self._trim_target = target
        return self._trim

    def reset(self, seed=None, options=None):
        observation, info = super().reset(seed=seed, options=options)
        self.prep = {"fixture_s": 0.0, "fixture_limit_deg": 0.0, "settled_s": 0.0}
        if not self.supported:
            return observation, info
        self.lag *= self.fixture_lag
        starting_pitch = info["pitch_deg_truth"]
        filtered_velocity = np.zeros(2)
        stable = tracking = 0
        self.frame = 0
        for frame in range(400):
            remaining = max(0.0, 1 - frame / 70)
            self.data.xfrc_applied[self.torso_id, 2] = 16 * remaining
            self.data.xfrc_applied[self.torso_id, 4] = (
                16 * math.radians(starting_pitch - info["pitch_deg_truth"]) - 0.85 * self.data.qvel[4])
            demand = self.actor.hold(observation, 1 - 0.93 * remaining)
            observation, _, fell, _, info = self.step(demand)
            filtered_velocity += PERIOD / (0.025 + PERIOD) * (np.degrees(observation[11:13]) - filtered_velocity)
            error = max(map(abs, info["joint_error_deg"]))
            limit = max(0.0, np.degrees(self.encoder.max()) - 60, 25 - np.degrees(self.encoder.min()))
            tracking = tracking + 1 if error > 3 else 0
            stable = stable + 1 if remaining == 0 and error <= 1.5 and max(abs(filtered_velocity)) <= 3 else 0
            self.prep.update(fixture_s=(frame + 1) * PERIOD,
                             fixture_limit_deg=float(max(self.prep["fixture_limit_deg"], limit)),
                             settled_s=max(0, stable - 1) * PERIOD)
            if fell or tracking > 75:
                raise NotSettled("fixture-fall" if fell else "tracking-error")
            if stable >= 61:
                self.data.xfrc_applied[:] = 0
                self.data.time = 0.0
                self.frame = 0
                return observation, self.information()
        raise NotSettled("settling-timeout")


_worker_trial = None


def _init_worker(source):
    # Each study owns its pool. Only the child processes keep a compiled model.
    global _worker_trial
    _worker_trial = ReleaseTrial(source, 10)
    atexit.register(_worker_trial.close)


@contextmanager
def _trial_for_job(source, seconds):
    if _worker_trial is None or _worker_trial.output != Path(source):
        with closing(ReleaseTrial(source, seconds)) as trial:
            yield trial
    else:
        # run_case creates a fresh controller and rollout performs a seeded reset.
        _worker_trial.max_frames = round(seconds / PERIOD)
        yield _worker_trial


def run_case(env, gains, case, seconds, supported, archived=False):
    env.randomize = case.get("randomize", False)
    env.fixture_lag = case.get("lag_factor", 1.0)
    env.supported = supported
    env.q_target = np.array(env.config["leg_q_reference_rad"])
    actor = WheelMemory(env, gains)
    env.actor = actor
    predict = (lambda observation: actor.lookup.action(observation, gains)) if archived else actor
    settings = {**case, "lag_factor": 1.0} if supported else case
    try:
        summary, trace, *_ = rollout(env, predict, settings, seconds)
        summary.update(case)
        summary["outcome"] = "fell" if summary["fell"] else "passed" if summary["pass"] else "accuracy"
    except NotSettled as failure:
        summary = {**case, "survived": False, "pass": False, "duration_s": 0, "outcome": str(failure)}
        trace = []
    summary.update(env.prep)
    summary["strict"] = bool(summary["pass"] and max(summary["max_hip_limit_violation_deg"],
                                                      summary["fixture_limit_deg"]) <= 1)
    return summary, trace


def assess(job):
    source, gains, cases = job
    with _trial_for_job(source, 3.0) as env:
        return _score_cases(env, gains, cases)


def _score_cases(env, gains, cases):
    scores = []
    steps = 0
    for case in cases:
        summary, trace = run_case(env, gains, case, 3.0, True)
        steps += len(trace)
        if not trace:
            scores.append(-2.0)
            continue
        error = summary["pitch_rms_deg"] / 5 + summary["joint_rms_deg"] / 3 + summary["speed_rms_m_s_truth"] / 0.1
        score = (len(trace) / 150 + 1.0 * summary["survived"] + 1.0 * summary["strict"]
                 - 0.15 * min(10.0, error) - 0.2 * summary["wheel_saturation_fraction"])
        scores.append(score)
    return float(np.mean(scores)), steps


def fit(source, workers, seed, generations, population, center):
    rng = np.random.default_rng(seed)
    spread = (HIGH - LOW) * 0.20
    mean = START.copy()
    history = []
    for generation in range(generations):
        cases = [{"name": "fit", "seed": int(rng.integers(3000000, 4000000)),
                  "pitch_deg": center + float(rng.uniform(-3, 3)), "randomize": index >= 3,
                  "push_n": float(rng.choice([-0.6, 0, 0.6])), "lag_factor": float(rng.uniform(0.9, 1.15))}
                 for index in range(5)]
        candidates = np.clip(rng.normal(mean, spread, (population, len(mean))), LOW, HIGH)
        candidates[:2] = [mean, START]
        scores = list(workers.map(assess, [(source, gains, cases) for gains in candidates]))
        elite = np.argsort([result[0] for result in scores])[-max(2, population // 4):]
        mean = 0.35 * mean + 0.65 * candidates[elite].mean(axis=0)
        spread = np.maximum(0.02 * (HIGH - LOW), 0.4 * spread + 0.6 * candidates[elite].std(axis=0))
        history.append({"round": generation + 1, "mean": mean.tolist(), "best_score": scores[elite[-1]][0],
                        "steps": sum(result[1] for result in scores), "cases": cases})
        print(f"Round {generation + 1}: {history[-1]['best_score']:.3f}", flush=True)
    return mean, history


def evaluate(job):
    source, label, gains, supported, case = job
    with _trial_for_job(source, 10) as env:
        summary, trace = run_case(env, gains, case, 10, supported, label == "prior")
    return {"controller": label, "fixture": supported, **summary}, trace


def study(args):
    output = args.output
    output.mkdir(exist_ok=False, parents=True)
    source = args.source
    previous = read_json(PRIOR)
    archived = [previous["gains"][name] for name in NAMES]
    env = ReleaseTrial(source, 10)
    center = math.degrees(env.nominal_pitch)
    cases_by_center = {False: [], True: []}
    for original in scenarios():
        case = {**original, "seed": 94000 + original["seed"]}
        env.randomize = case.get("randomize", False)
        _, state = env.reset(seed=case["seed"], options=case)
        for centered, cases in cases_by_center.items():
            cases.append({**case, "centered": centered,
                          "pitch_deg": state["pitch_deg_truth"] + (center if centered else 0)})
    env.close()
    with ProcessPoolExecutor(max_workers=args.workers, initializer=_init_worker, initargs=(source,)) as workers:
        gains, history = fit(source, workers, args.seed, args.generations, args.population, center)
        save_json(output / "search.json", {"seed": args.seed, "gains": gains.tolist(), "history": history,
                  "population": args.population, "sim_only": True, "algorithm": "cross-entropy policy search",
                  "actor": "estimated pitch, gyro, hip encoders/rates, targets, command memory, nominal CAD",
                  "fixture": "16 N support tapering to zero in 1.4 s; virtual pitch spring until settled",
                  "hardware_validated": False, "nominal_pitch_deg": center,
                  "sha256": {file.name: digest(file) for file in [Path(__file__), source / "simulation" / "talos.xml",
                     source / "simulation" / "model_assumptions.json", source / "results.json",
                     *[Path(__file__).with_name(filename) for filename in
                       ["talos_env.py", "train_feedback.py", "training_session.py", "analyse.py"]]]}})
        configs = [("prior", archived, False, False), ("initial", START, False, False),
                   ("fit", gains, False, False), ("fit", gains, True, False),
                   ("fit", gains, False, True), ("prior", archived, True, True),
                   ("initial", START, True, True), ("fit", gains, True, True)]
        rows = []
        combined = []
        replays = []
        for label, parameters, fixture, centered in configs:
            cases = cases_by_center[centered]
            batch = []
            for summary, trace in workers.map(evaluate, [(source, label, parameters, fixture, case) for case in cases]):
                batch.append(summary)
                if label == "fit" and summary["name"] in ["nominal_pitch_+0", "push_+1N"] and trace:
                    replays.append({"case": summary["name"], "centered": centered, "fixture": fixture,
                                    "outcome": summary["outcome"], "frames": [
                        [round(row[key], 4) for key in ["time_s", "pitch_deg", "roll_deg", "left_hip_deg",
                         "right_hip_deg", "base_x_m", "left_wheel_action"]] for row in trace]})
            rows.extend(batch)
            counts = {"controller": label, "fixture": fixture, "centered": centered, "cases": len(batch),
                      "released": sum(row["duration_s"] > 0 for row in batch),
                      "survived": sum(row["survived"] for row in batch), "passed": sum(row["pass"] for row in batch),
                      "strict": sum(row["strict"] for row in batch)}
            combined.append(counts)
            print(counts, flush=True)
    save_json(output / "episodes.json", rows)
    save_json(output / "review.json", {"center": center, "batches": combined, "replays": replays,
               "mujoco": mujoco.__version__, "verified_hardware": False, "training_steps": sum(row["steps"] for row in history)})
    save_csv(output / "summary.csv", combined)
    fields = ["controller", "fixture", "centered", "name", "seed", "outcome", "fixture_s", "settled_s", "duration_s",
              "survived", "pass", "strict", "pitch_rms_deg", "joint_rms_deg", "speed_rms_m_s_truth", "drift_m",
              "max_hip_limit_violation_deg", "fixture_limit_deg", "max_closure_m", "wheel_saturation_fraction"]
    save_csv(output / "episodes.csv", [{field: row.get(field) for field in fields} for row in rows])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Offline MuJoCo commissioning comparisons. No robot interface.")
    parser.add_argument("output", type=Path)
    parser.add_argument("--source", type=Path, default=ARCHIVE)
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--generations", type=int, default=6)
    parser.add_argument("--population", type=int, default=12)
    parser.add_argument("--seed", type=int, default=13122026)
    study(parser.parse_args())
