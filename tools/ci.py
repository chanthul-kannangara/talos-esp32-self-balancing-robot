"""Run the local TALOS checks with bounded parallelism. See docs/LOCAL_CI.md."""
import argparse
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from datetime import datetime
import json
import os
from pathlib import Path
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
GROUPS = ("all", "fast", "web", "dashboard", "exports", "build")


def plan(args, out):
    tasks = {}

    def add(name, *command, needs=()):
        tasks[name] = (list(map(str, command)), needs)

    # Start the two longest paths first. Each group is also usable on its own.
    if args.group in ("all", "web", "dashboard"):
        add("dashboard", "node", "tools/ci-dashboard.mjs", sys.executable, out)
    if args.group in ("all", "web", "exports"):
        add("demo", "node", "tools/build-field-review.mjs", "--demo", out / "TALOS-Dashboard.html")
        add("review", "node", "tools/build-field-review.mjs", out / "TALOS-Review.html")
        add("offline", sys.executable, "-B", "tools/verify-offline.py", out / "offline",
            needs=("demo", "review"))
    if args.group in ("all", "web", "build"):
        add("build", "node", "node_modules/vite/bin/vite.js", "build", "--outDir", out / "dist")
    if args.group in ("all", "fast"):
        for name in ("verify-control-protocol", "verify-pose-signal", "verify-robot-health",
                     "verify-usb", "validate-cad-rig"):
            add(name, "node", f"tools/{name}.mjs")
        add("studies", sys.executable, "-B", "tools/verify_studies.py")
        add("study-tests", sys.executable, "-B", "tools/test_studies.py")
        firmware = "firmware/TALOS_V18_Control_Candidate/tools"
        add("firmware-contract", sys.executable, "-B", f"{firmware}/verify_contract.py")
        if args.cxx:
            binary = out / ("control-test.exe" if os.name == "nt" else "control-test")
            add("compile", args.cxx, "-std=c++17", "-UNDEBUG", f"{firmware}/verify_control_safety.cpp",
                "-o", binary)
            add("control-test", binary, needs=("compile",))
    if args.rules:
        add("rules", "node", "tools/verify-rules.mjs")
    if args.publication_python:
        add("publication", args.publication_python, "-B", "tools/verify-publication.py",
            "--report", out / "publication.json")
    return tasks


def schedule(tasks, jobs, execute):
    """Finish independent checks on failure. Never launch consumers of failed outputs."""
    pending = tasks.copy()
    running, results = {}, {}
    with ThreadPoolExecutor(max_workers=jobs) as pool:
        while pending or running:
            for name, (command, needs) in list(pending.items()):
                if len(running) >= jobs:
                    break
                if not all(dep in results for dep in needs):
                    continue
                del pending[name]
                if any(results[dep]["status"] != "pass" for dep in needs):
                    results[name] = {"status": "blocked"}
                    print(f"BLOCKED {name} requires {', '.join(needs)}", flush=True)
                else:
                    print(f"START   {name}", flush=True)
                    running[pool.submit(execute, name, command)] = name
            if running:
                for future in wait(running, return_when=FIRST_COMPLETED).done:
                    name = running.pop(future)
                    result = results[name] = future.result()
                    print(f"{result['status'].upper():7} {name} ({result['seconds']:.2f}s)", flush=True)
            elif pending:
                raise ValueError(f"Unresolved dependencies: {', '.join(pending)}")
    return results


def run_check(out, name, command):
    started = time.monotonic()
    log = out / f"{name}.log"
    env = os.environ.copy()
    env.pop("PYTHONOPTIMIZE", None)  # The test suites rely on assertions.
    env.setdefault("GOMAXPROCS", "2")
    with log.open("wb") as stream:
        try:
            code = subprocess.run(command, cwd=ROOT, env=env, stdout=stream, stderr=subprocess.STDOUT).returncode
        except OSError as error:
            stream.write(str(error).encode())
            code = 1
    if code:
        print(f"See {log}\n{log.read_bytes()[-2000:].decode(errors='replace')}", file=sys.stderr, flush=True)
    return {"status": "fail" if code else "pass", "exit_code": code,
            "seconds": round(time.monotonic() - started, 3)}


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--group", choices=GROUPS, default="all")
    parser.add_argument("--jobs", type=int, default=2, help="Maximum simultaneous checks (default 2)")
    parser.add_argument("--output", type=Path, help="New or empty artifact directory")
    parser.add_argument("--list", action="store_true", help="Print the plan without running checks")
    parser.add_argument("--cxx", help="Include host tests with a g++ compatible compiler in fast or all")
    parser.add_argument("--rules", action="store_true", help="Also run the local Firebase emulator tests")
    parser.add_argument("--publication-python", help="Also run publication checks with this Python executable")
    args = parser.parse_args()
    if args.jobs < 1:
        parser.error("--jobs must be positive")
    if args.cxx and args.group not in ("all", "fast"):
        parser.error("--cxx requires --group fast or all")
    out = (args.output or ROOT / "verification" / datetime.now().strftime("ci-%Y%m%d-%H%M%S-%f")).resolve()
    tasks = plan(args, out)
    if args.list:
        for name, (command, needs) in tasks.items():
            print(name, f"(after {', '.join(needs)})" if needs else "", *command)
        return 0
    if out.exists() and (not out.is_dir() or any(out.iterdir())):
        parser.error(f"Choose a new or empty output directory: {out}")
    out.mkdir(parents=True, exist_ok=True)
    print(f"Artifacts in {out}", flush=True)
    start = time.monotonic()
    results = schedule(tasks, args.jobs, lambda name, command: run_check(out, name, command))
    elapsed = round(time.monotonic() - start, 3)
    summary = dict(group=args.group, jobs=args.jobs, seconds=elapsed, checks=results)
    (out / "summary.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    passed = sum(result["status"] == "pass" for result in results.values())
    print(f"{passed}/{len(results)} checks passed in {elapsed:.2f}s")
    return int(passed != len(results))


if __name__ == "__main__":
    sys.exit(main())
