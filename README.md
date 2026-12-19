# TALOS

[![TALOS · Articulated two-wheel robot · ESP32, React and MuJoCo](docs/images/talos.png)](https://chanthul.web.app/projects/talos)

I built TALOS to study how leg position affects the balance of a two-wheeled robot. An ESP32 reads body motion and hip angles. A React dashboard shows the robot’s posture, and a MuJoCo model lets me compare controllers under repeatable conditions.

**[Five-page study (PDF)](docs/TALOS-192-Simulation-Trials.pdf) · [Interactive comparison](https://chanthul.web.app/projects/talos#part-06) · [Prototype photos](https://chanthul.web.app/projects/talos#part-07)**

| Explore the engineering | Where to start |
| --- | --- |
| Embedded control | [V18 firmware source](firmware/TALOS_V18_Control_Candidate/src) · [Host tests](firmware/TALOS_V18_Control_Candidate/tools) |
| Dashboard | [React source](src) · [Offline demo guide](docs/DASHBOARD.md) |
| Simulation | [MuJoCo scripts](tools/cae) · [Trial data](outputs/talos-2026-12-13/experiment/summary.csv) · [Reproduce the results](docs/VERIFICATION.md) |

**Prototype status** — V17 is the last firmware tested on the supported robot. V18 has passed compile and host checks only. I still need to align and calibrate the hip encoders and demonstrate unsupported balance on hardware.

## December 2026 · How speed changed the result

I ran **192 MuJoCo trials** across eight combinations of controller settings and starting conditions. Each combination faced the same 24 scenarios. The table compares the baseline and tuned settings. A full pass required ten seconds upright, controlled speed, accurate pitch and hip position, and limited joint overtravel.

| Controller and starting conditions | Released | Upright for 10 s | Full passes |
| --- | ---: | ---: | ---: |
| Baseline, temporary fixture and centred pitch | 22 | 19 | **18 / 24** |
| Tuned, temporary fixture and centred pitch | 22 | 19 | **17 / 24** |
| Baseline, no starting aids | 24 | 0 | 0 / 24 |
| Tuned, no starting aids | 24 | 0 | 0 / 24 |

One case explains the difference. At a **180 mm height target**, both controllers kept the model upright for ten seconds. Over the last five seconds, the baseline recorded a root mean square (RMS) base speed of **0.097 m/s**. The tuned version reached **0.111 m/s**, exceeding the 0.100 m/s limit. A single trial separated the two settings, so I would need more evidence to recommend either one.

The simulated fixture disengages before timing begins. Two high-lag cases in each supported batch timed out during preparation and count as failures. See [all eight configurations](outputs/talos-2026-12-13/experiment/summary.csv), [individual trials](outputs/talos-2026-12-13/experiment/episodes.csv) and [pass criteria](docs/VERIFICATION.md#what-counts-as-a-pass).

[![Offline review showing simulation replays and trial outcomes](docs/images/Offline-review.png)](docs/DASHBOARD.md)

## Inspect the project offline

Run these commands at the repository root with Python 3.10 or later. The checks read the saved measurements using the standard library. They require no hardware, network, model loading or Python packages.

```sh
python tools/verify_studies.py
python tools/test_studies.py
```

The dashboard and replay viewer build locally with Node.js and pnpm. I tested Node.js 24 and pnpm 11. Both HTML files work offline after the build.

```sh
pnpm install --frozen-lockfile
pnpm verify
pnpm demo
pnpm review
```

Open **TALOS-Dashboard.html** to explore synthetic controls or **TALOS-Review.html** to inspect recorded simulation traces. Both files embed the CAD model. Neither connects to a robot or cloud database.

The [desktop dashboard](docs/images/Dashboard-ready.png) and [mobile controls](docs/images/Dashboard-phone-active.png) show synthetic data. The [verification guide](docs/VERIFICATION.md) also covers the production build, emulator tests and a fresh MuJoCo run.

## From mechanism to measurement

[![TALOS on the workbench with both leg linkages extended](docs/images/talos-prototype.webp)](https://chanthul.web.app/projects/talos#part-07)

*The physical prototype with its legs extended. [See the other positions](https://chanthul.web.app/projects/talos#part-07).*

- **Mechanics.** Two articulated legs change the position of the body relative to the wheel axles. The dashboard draws the [13-component SOLIDWORKS export](public/models/README.md) with separate wheels and fastener overlays. Its inferred pivots still require physical calibration.
- **Sensing.** An MPU6050 supplies inertial measurements. Two AS5600 encoders report hip angles. Those sensors cannot measure wheel speed, so the simulator's base speed needs an independent physical reference.
- **Firmware.** The dashboard limits [V17](firmware/TALOS_V17_Stable_Control/README.md) to monitoring and **All off**. [V18](firmware/TALOS_V18_Control_Candidate/README.md) adds command ordering, acknowledgements, freshness checks and separate sensor fault reporting.
- **Bench record.** On 28 November, the supported prototype reported 498.7 to 500.0 IMU samples per second. Both hip sensors indicated weak magnetic fields. The endpoints remained uncalibrated. A separate October USB capture averaged 25.02 packets per second while disarmed.

## Repository map

| Area | What to inspect |
| --- | --- |
| [Dashboard source](src) | React, CAD rendering, synthetic exercises and state monitoring |
| [Command checks](src/services/controlProtocol.mjs) | Identity, timing, ordering and request validation |
| [Offline simulation](tools/cae) | Model generation, calibration assumptions and controller evaluation |
| [Mechanical study](outputs/talos-cae-2026-10-11) | STEP geometry, assumptions, calculations and preliminary FEA |
| [Pivot model](outputs/talos-pivot-model-2026-10-12) | Linkage closure, physical assumptions and MuJoCo XML |
| [October training](outputs/talos-training-2026-10-12/README.md) | PPO experiments, plots and held-out evaluations |
| [November comparison](outputs/talos-training-2026-11-28/training/feedback-cem/comparison.csv) | Four controllers and 96 matched cases |
| [December study](outputs/talos-2026-12-13/experiment) | All 192 trials, parameters and summary statistics |
| [Verification guide](docs/VERIFICATION.md) | Reproduction steps, limitations and test coverage |

The October PPO policy survived 22 of 24 trials and met the combined accuracy targets zero times. The December study uses different starting conditions and scoring. The earlier policies remain archived for research.

## Limitations and license

Mass distribution, motor response, contact behaviour and joint play still require measurements. The screening FEA uses assumed material properties. No control gains from the study have been approved for the prototype.

Source code is covered by the [MIT license](LICENSE). Third-party components retain their own licenses, including [DM Sans](public/fonts/dm-sans-OFL.txt). The [October publication notes](docs/PUBLICATION.md) explain the scope of the historical archive.

[Chanthul Kannangara](https://github.com/chanthul-kannangara) · [Engineering portfolio](https://chanthul.web.app/) · [LinkedIn](https://www.linkedin.com/in/chanthul-kannangara/)
