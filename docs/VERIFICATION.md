# Reproducing the TALOS results

The quickest review reads only CSV and JSON. A second path regenerates the December study in a new directory. The scripts do not send commands to a physical robot.

## Check the records

Run from the root of the repository with Python 3.10 or later.

```sh
python tools/verify_studies.py
python tools/test_studies.py
```

The [auditor](../tools/verify_studies.py) checks the October policy summaries, all 96 November records and 192 December trials. It recomputes the pass flags from the archived episode metrics, checks scenario names and seeds, reconciles CSV and JSON and verifies the five dashboard replays. It cannot infer missing sensor measurements from summary statistics. The [regression tests](../tools/test_studies.py) exercise boundaries, timeouts, sensor values, mismatched case identities and altered outcomes.

## What counts as a pass

The experiment ran 24 matched scenarios for each of eight combinations of starting conditions and controller. Each set contained seven starting angles, ten randomised models, three height targets, two pushes and two increased actuator lags.

1. **Release.** The unassisted runs start immediately. With a fixture, simulated vertical support falls from 16 N to zero over 1.4 s. A virtual pitch restraint remains until the legs settle. The fixture disengages before the timed test. Unreleased cases still count in the denominator.
2. **Survival.** Stay upright for ten seconds after release. The evaluation allows one simulation control step of timing tolerance.
3. **Accuracy.** Over the last half of the run, RMS pitch error relative to the geometric reference must be at most 5°, combined hip error at most 3° and simulated base speed at most 0.10 m/s.
4. **Strict pass.** All previous conditions must hold. Maximum travel beyond the simulated hip limits may not exceed 1° during setup or the run.

A centred start offsets the scenario’s initial pitch by the model’s nominal angle of approximately −5.95°. This value depends on assumed mass distribution. It is not a measured hardware offset.

| Controller | Fixture | Centred | Released | Upright | Accurate | Strict |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| Previous | No | No | 24 | 0 | 0 | 0 |
| Baseline | No | No | 24 | 0 | 0 | 0 |
| Tuned | No | No | 24 | 0 | 0 | 0 |
| Tuned | Yes | No | 22 | 2 | 2 | 2 |
| Tuned | No | Yes | 24 | 10 | 10 | 0 |
| Previous | Yes | Yes | 22 | 0 | 0 | 0 |
| Baseline | Yes | Yes | 22 | 19 | 18 | 18 |
| Tuned | Yes | Yes | 22 | 19 | 17 | 17 |

[Summary CSV](../outputs/talos-2026-12-13/experiment/summary.csv) · [Individual trials](../outputs/talos-2026-12-13/experiment/episodes.json) · [Search record](../outputs/talos-2026-12-13/experiment/search.json)

At the 180 mm target with the fixture and centred pitch, seed 97001 produced 0.09664 m/s RMS base speed for the baseline and 0.11146 m/s for the tuned version. Both stayed upright. This was the only change in strict-pass membership between those two batches. A single trial difference gives little evidence of general performance. The simulated base speed comes from the physics engine and is unavailable from the physical hip encoders alone.

## Repeat the December search

The reference run used Python 3.13.1 and MuJoCo 3.15.0 on Windows. Choose a new output directory for every run. The following PowerShell commands keep generated files away from the historical archive.

Before a long run in an existing checkout, check the four archived Python inputs with the command below. Each should report `w/lf`. A fresh checkout uses the line endings specified in [`.gitattributes`](../.gitattributes). Older Windows checkouts can still have `w/crlf`, which changes the source fingerprints even when every measurement matches. Use a fresh worktree to preserve any local edits.

```sh
git ls-files --eol tools/cae/analyse.py tools/cae/talos_env.py tools/cae/train_feedback.py tools/cae/training_session.py
```

```powershell
py -3.13 -m venv .venv-mujoco
$python = ".\.venv-mujoco\Scripts\python.exe"
& $python -m pip install -r tools/cae/requirements.txt
& $python -B tools/cae/commissioning_trial.py verification/december --workers 3
& $python -B tools/verify_studies.py --compare verification/december
```

The [search](../tools/cae/commissioning_trial.py) uses seed 13122026, six generations and 12 candidates per generation. The original run recorded 52,473 training steps. The evaluation uses different cases from the fitting loop. The previous controller loads [numeric parameters](../outputs/talos-training-2026-11-28/training/feedback-cem/policy.json).

The portable script resolves the archived October pivot model and November parameters from this checkout. That path change alters the script fingerprint. The original search manifest is preserved. During comparison the auditor substitutes only the current script fingerprint, then checks every other fingerprint and search field, all 192 episodes, eight summary rows and the five published excerpts from eight generated replays. Strict equality is intentional. Different dependency builds or source line endings can cause differences that deserve investigation.

## Dashboard tests

```sh
pnpm install --frozen-lockfile
pnpm verify
pnpm build
pnpm demo
pnpm review
```

The [dashboard notes](DASHBOARD.md) describe the offline files and their boundaries. The verification suite exercises command and pose freshness, acknowledgement handling, device restarts, per-hip trust, serial frame fragments, timeouts, sequence rollover, cache recovery, 13 meshes, independent legs and 80 camera framings.

An optional `pnpm verify:rules` runs a local Firebase Realtime Database emulator with a temporary demo project. It requires Java and the emulator JAR. Set `JAVA_BIN` and `DATABASE_EMULATOR_JAR` when they are outside the default locations. Denials appear during negative tests. The test checks anonymous rejection, device-only reporting, operator actions, capture, legacy payloads and the stop request. No live database is needed.

## Engineering scope

- V17 and both [V18 build configurations](../firmware/TALOS_V18_Control_Candidate/README.md) compiled. V18 also passed the source contract and C++17 host tests. Those checks cover software behaviour only.
- On the supported V17 bench on 28 November, the IMU sample rate was 498.7 to 500.0 samples per second. Both hip encoders reported weak magnetic fields. A sensor fault was latched and the initial trigger was unresolved. Sampling rate, servo PWM and dashboard refresh measure different things.
- The [October model check](../tools/verify-publication.py) requires the optional training packages in the [CAE notes](../tools/cae/README.md). Only load serialised models from trusted sources. Twelve XML models completed 100 finite simulation steps each. The Gymnasium environment check and two same-seed policy rollouts passed. The historical files remained unchanged.
- CAD dimensions, simulation contact assumptions and bench measurements have different uncertainties. The current evidence does not establish free balance or a safe range of motion.
