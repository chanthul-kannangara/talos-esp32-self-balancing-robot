"""Run CLI discovery checks without the simulation or training environment."""
from pathlib import Path
import subprocess
import sys
import unittest


class HelpTests(unittest.TestCase):
    def test_argument_parsing_without_site_packages(self):
        tools = Path(__file__).resolve().parent
        for script, option in (("verify-publication.py", "--report"),
                               ("cae/train_offline.py", "--height-curriculum")):
            with self.subTest(script=script):
                command = [sys.executable, "-S", str(tools / script)]
                help_text = subprocess.run([*command, "--help"], capture_output=True,
                                           text=True, check=True, timeout=10)
                self.assertIn(option, help_text.stdout)
                invalid = subprocess.run([*command, "--invalid-option"], capture_output=True,
                                         text=True, timeout=10)
                self.assertEqual(invalid.returncode, 2, invalid.stderr)
                self.assertIn("--invalid-option", invalid.stderr)


if __name__ == "__main__":
    unittest.main()
