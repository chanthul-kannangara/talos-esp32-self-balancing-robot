import argparse
import csv
import math
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

from analyse import GRAVITY, leg_load, save_json, solve_leg
from talos_env import TalosEnv
from training_session import digest, load_policy, rollout, scenarios


NAMES = ['support_scale', 'hip_kp', 'hip_kd', 'wheel_kp', 'wheel_kd', 'trim_offset_rad', 'hip_rate_to_wheel']
LOW = np.array([0.25, 0.2, 0.0, 1.0, 0.05, -0.16, -0.4])
HIGH = np.array([1.65, 12.0, 0.8, 24.0, 3.0, 0.16, 0.4])
INITIAL = np.array([1.0, 2.2, 0.12, 9.0, 1.1, 0.0, 0.0])


class FeedbackPolicy:
    def __init__(self, environment):
        self.grid = np.radians(np.linspace(25, 60, 71))
        config = environment.config
        self.table = []
        for index, side in enumerate(['left', 'right']):
            cad = environment.results['cad'][side]
            hip = environment.model.body(f'{side}_upper').pos[[0, 2]]
            nominal_torque = environment.nominal['actuator_gainprm'][index, 0] * environment.speed_limits[index]
            force = config['total_mass_kg_example_not_measured'] * GRAVITY / 2
            points = [hip + solve_leg(cad, angle)['wheel'] for angle in self.grid]
            support = [leg_load(cad, angle, force)['drive_torque_nm'] / nominal_torque for angle in self.grid]
            self.table.append((support, *np.transpose(points)))
        self.com_height = config['body_com_above_driven_hip_m_assumed']

    def action(self, observation, gains):
        support_scale, hip_kp, hip_kd, wheel_kp, wheel_kd, trim_offset, coupling = gains
        hip_commands, wheel_x, wheel_z = [], [], []
        rates = observation[11:13]
        for index, (support, lookup_x, lookup_z) in enumerate(self.table):
            angle, target = observation[9 + index], observation[17 + index]
            bias = np.interp(angle, self.grid, support)
            hip_commands.append(support_scale * bias + hip_kp * (target - angle) - hip_kd * rates[index])
            wheel_x.append(np.interp(target, self.grid, lookup_x))
            wheel_z.append(np.interp(target, self.grid, lookup_z))
        trim = math.atan2(sum(wheel_x), 2 * self.com_height - sum(wheel_z))
        pitch = math.atan2(observation[0], -observation[2])
        wheel = wheel_kp * (pitch - trim - trim_offset) + wheel_kd * observation[4] + coupling * float(np.mean(rates))
        return np.clip([*hip_commands, wheel, wheel], -1, 1)


def score_candidate(job):
    destination, gains, cases = job
    environment = TalosEnv(destination, seconds=2.5)
    policy = FeedbackPolicy(environment)
    scores, steps = [], 0
    for case in cases:
        environment.randomize = case['randomize']
        observation, _ = environment.reset(seed=case['seed'], options={'pitch_deg': case['pitch']})
        environment.set_height(case['height'])
        score = 0.0
        for frame in range(environment.max_frames):
            action = policy.action(observation, gains)
            observation, _, fell, elapsed, info = environment.step(action)
            pitch_error = abs(info['pitch_deg_truth'] - math.degrees(environment.balance_trim()))
            hip_error = np.max(np.abs(info['joint_error_deg']))
            speed = abs(environment.data.qvel[0])
            outside = max(0, np.degrees(environment.encoder.max()) - 60, 25 - np.degrees(environment.encoder.min()))
            score += (2.0 * math.exp(-hip_error / 4) + math.exp(-pitch_error / 5) +
                      0.4 * math.exp(-speed / 0.1) - min(1, outside / 3) - 0.03 * float(np.mean(action ** 2)))
            steps += 1
            if fell:
                score -= 1.5 * (environment.max_frames - frame)
            if fell or elapsed:
                break
        scores.append(score / environment.max_frames)
    environment.close()
    return float(np.mean(scores)), steps


def fit(destination, folder, seed, workers, generations, population):
    rng = np.random.default_rng(seed)
    mean = INITIAL.copy()
    spread = (HIGH - LOW) * 0.26
    best = mean.copy()
    history = []
    with ProcessPoolExecutor(max_workers=workers) as pool:
        for generation in range(generations):
            cases = [{'seed': int(rng.integers(100_000, 2_000_000)), 'pitch': float(rng.uniform(-3.5, 3.5)),
                      'height': float(rng.uniform(0.155, 0.19)), 'randomize': index != 0} for index in range(4)]
            samples = np.clip(rng.normal(mean, spread, size=(population, len(mean))), LOW, HIGH)
            samples[:2] = [best, mean]
            runs = list(pool.map(score_candidate, [(destination, sample, cases) for sample in samples]))
            elite = np.argsort([item[0] for item in runs])[-max(2, population // 4):]
            best = samples[elite[-1]].copy()
            mean = 0.25 * mean + 0.75 * samples[elite].mean(axis=0)
            spread = np.maximum(0.035 * (HIGH - LOW), 0.35 * spread + 0.65 * samples[elite].std(axis=0))
            history.append({'generation': generation + 1, 'cases': cases, 'best_return': runs[elite[-1]][0],
                            'steps': sum(item[1] for item in runs), 'mean_gains': mean.tolist()})
            print(f"Generation {generation + 1}/{generations}: return {history[-1]['best_return']:.3f}", flush=True)
    save_json(folder / 'policy.json', {'algorithm': 'cross-entropy policy search', 'seed': seed, 'gains': dict(zip(NAMES, mean)),
              'bounds': [LOW.tolist(), HIGH.tolist()], 'population': population, 'training_horizon_s': 2.5,
              'environment_steps': sum(row['steps'] for row in history), 'history': history,
              'model_sha256': digest(destination / 'simulation' / 'talos.xml'), 'trainer_sha256': digest(__file__),
              'actor_inputs': 'estimated gravity, pitch gyro, two quantized hip angles and rates, hip targets; nominal CAD lookup',
              'truth_for_reward_only': True, 'hardware_validated': False})
    return mean


def compare(destination, folder, candidates, offset):
    results = []
    for label, gains in candidates:
        environment = TalosEnv(destination, seconds=10)
        feedback = FeedbackPolicy(environment)
        controller = (load_policy(destination / 'training' / label, environment) if gains is None
                      else lambda observation: feedback.action(observation, gains))
        for original in scenarios():
            case = {**original, 'seed': original['seed'] + offset}
            environment.randomize = case.get('randomize', False)
            summary, *_ = rollout(environment, controller, case)
            results.append({'controller': label, **summary})
        environment.close()
        selected = [row for row in results if row['controller'] == label]
        print(f"{label}: {sum(row['survived'] for row in selected)}/24 survived, {sum(row['pass'] for row in selected)}/24 passed", flush=True)
    save_json(folder / 'comparison.json', {'seed_offset': offset, 'seconds': 10, 'training_seeds_disjoint': True,
              'criteria': 'survive and last-half RMS pitch <=5 deg, hips <=3 deg, base speed <=0.1 m/s',
              'strict_pass': 'pass plus max hip-limit violation <=1 deg', 'hardware_validated': False, 'episodes': results})
    with (folder / 'comparison.csv').open('w', newline='', encoding='utf-8') as output:
        fields = ['controller', 'name', 'seed', 'duration_s', 'survived', 'pass', 'pitch_rms_deg', 'joint_rms_deg',
                  'speed_rms_m_s_truth', 'max_hip_limit_violation_deg', 'wheel_saturation_fraction']
        writer = csv.DictWriter(output, fieldnames=fields, extrasaction='ignore')
        writer.writeheader()
        writer.writerows(results)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Offline TALOS feedback policy training and paired evaluation; no device I/O.')
    parser.add_argument('destination', type=Path)
    parser.add_argument('--label', default='feedback-cem')
    parser.add_argument('--seed', type=int, default=11282026)
    parser.add_argument('--workers', type=int, default=4)
    parser.add_argument('--generations', type=int, default=8)
    parser.add_argument('--population', type=int, default=16)
    args = parser.parse_args()
    out = args.destination / 'training' / args.label
    out.mkdir(exist_ok=True)
    if any(out.iterdir()):
        raise FileExistsError(f'Refusing to overwrite experiment: {out}')
    trained = fit(args.destination, out, args.seed, args.workers, args.generations, args.population)
    compare(args.destination, out, [('october-reference', None), ('ppo-tracking', None), ('feedback-initial', INITIAL),
                                   (args.label, trained)], 55000)
