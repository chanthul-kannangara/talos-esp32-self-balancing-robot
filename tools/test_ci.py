"""Exercise the local runner without Node, Chrome, firmware or the network."""
import contextlib
import io
from pathlib import Path
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch

import ci


class DriverTests(unittest.TestCase):
    def test_parallel_producers_and_dependent_check(self):
        both = threading.Barrier(2, timeout=5)
        finished = set()

        def check(name, command):
            if name == "offline":
                self.assertEqual(finished, {"demo", "review"})
            else:
                both.wait()
                finished.add(name)
            return {"status": "pass", "seconds": 0}

        tasks = {"demo": ([], ()), "review": ([], ()), "offline": ([], ("demo", "review"))}
        result = ci.schedule(tasks, 2, check)
        self.assertEqual(set(tasks), set(result))

    def test_failed_build_blocks_only_its_consumer(self):
        with tempfile.TemporaryDirectory() as folder:
            out = Path(folder)
            tasks = {"build": ([sys.executable, "-c", "raise SystemExit(7)"], ()),
                     "consumer": ([sys.executable, "-c", "pass"], ("build",)),
                     "other": ([sys.executable, "-c", "pass"], ())}
            with contextlib.redirect_stderr(io.StringIO()):
                result = ci.schedule(tasks, 1, lambda name, cmd: ci.run_check(out, name, cmd))
            self.assertEqual(result["build"]["exit_code"], 7)
            self.assertEqual(result["consumer"]["status"], "blocked")
            self.assertFalse((out / "consumer.log").exists())
            self.assertEqual(result["other"]["status"], "pass")

    def test_groups_and_dry_run(self):
        def listed(group):
            report = io.StringIO()
            with patch.object(sys, "argv", ["ci.py", "--group", group, "--list"]), \
                    patch.object(ci, "schedule", side_effect=AssertionError), contextlib.redirect_stdout(report):
                self.assertEqual(ci.main(), 0)
            return {line.split()[0] for line in report.getvalue().splitlines()}

        self.assertEqual(listed("exports"), {"demo", "review", "offline"})
        self.assertEqual(listed("web"), listed("exports") | listed("dashboard") | listed("build"))
        self.assertEqual(listed("all"), listed("fast") | listed("web"))


if __name__ == "__main__":
    unittest.main()
