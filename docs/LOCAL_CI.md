# Local verification

Run from the repository root using Python 3.10 or later, Node.js and the locked dependencies from `pnpm install --frozen-lockfile`. The browser checks need the Python Playwright package and Google Chrome on the runner. Use a local virtual environment for Python packages. The runner installs nothing and never deploys or connects to a robot.

```sh
python -B tools/ci.py --list
python -B tools/ci.py --jobs 2 --output verification/parallel
python -B tools/ci.py --jobs 1 --output verification/serial
python -B tools/test_ci.py
```

The default is two concurrent checks. Use one job to measure sequential time for the same checks or to reduce memory pressure. A job can start child processes such as Chrome and use multiple CPU cores. With enough memory, try `--jobs 3` to start the dashboard and both exports together. Use separate clean output directories for each run. With no `--output`, each run gets its own directory under `verification/`.

## Independent runners

Use `--group` to split the work. A four-runner matrix can run `fast`, `build`, `dashboard` and `exports` independently. Each runner needs its own checkout and dependencies.

| Group | Checks |
| --- | --- |
| `fast` | Five Node checks from `pnpm verify`, published study audit, study regression tests and the V18 source contract |
| `build` | Production Vite build into the run's `dist/` |
| `dashboard` | Mocked dashboard in Chrome, with a dedicated Vite cache and a server bound to 127.0.0.1 on port 4187 |
| `exports` | Build both HTML files, then exercise both in the complete offline Chrome suite |
| `web` | Build, dashboard and exports |
| `all` | Fast and web, the default |

Leave port 4187 free for the dashboard check. A busy port fails the check. The runner closes its server after the browser test and leaves other servers alone. For repeatable comparisons use the same machine and browser versions, and report cold and warm runs separately.

## Optional checks

- Add `--cxx g++` to `fast` or `all` to compile and run the V18 C++17 tests with assertions enabled. A path to a compatible compiler also works.
- Add `--rules` to include local Firebase database emulator checks. Set `JAVA_BIN` and `DATABASE_EMULATOR_JAR` if Java and the emulator JAR are outside their default locations.
- Add `--publication-python PATH` to include the October publication check with a separate Python executable and the [simulation and training packages](../tools/cae/README.md#optional-training-dependencies). Use trusted local model files only.

The output directory contains per-check logs, screenshots, generated files and `summary.json` with exit codes, check durations and total elapsed seconds. A failure returns a nonzero exit code. Independent checks continue and downstream checks that needed failed outputs are marked `blocked`. The runner's own tests use only Python and run separately via `tools/test_ci.py`.
