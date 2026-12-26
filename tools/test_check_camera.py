"""Exercise camera staging and compiler arguments without a board or toolchain."""
import importlib.util
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("camera", Path(__file__).with_name("check-camera.py"))
camera = importlib.util.module_from_spec(spec)
spec.loader.exec_module(camera)


class CameraCheckTests(unittest.TestCase):
    def test_compiler_recipe_preserves_quoted_arguments(self):
        props = {
            "recipe.cpp.o.pattern": (
                r'"C:\ESP Tools\g++" -MMD -c "@C:\ESP Tools\flags" -DNAME="board" '
                r'{includes} "@generated" "{source_file}" -o "{object_file}"'
            ),
            "build.core.path": "core",
            "build.variant.path": "variant",
            "runtime.platform.path": "esp32",
        }
        with patch.object(Path, "is_dir", return_value=True):
            args = camera.compiler_args(props)
        self.assertEqual(args[:3], [r"C:\ESP Tools\g++", r"@C:\ESP Tools\flags", '-DNAME="board"'])
        self.assertEqual(args[-3:], ["-fsyntax-only", "-x", "c++"])
        self.assertNotIn("@generated", args)
        props["recipe.cpp.o.pattern"] = "g++ {includes} {source_file}"
        with self.assertRaisesRegex(ValueError, "--full"):
            camera.compiler_args(props)

    def test_full_uses_only_public_sources(self):
        def inspect(args, check):
            self.assertTrue(check)
            self.assertEqual(args[:4], ["arduino-cli", "compile", "--fqbn", camera.BOARD])
            self.assertNotIn("--upload", args)
            sketch = args[-1]
            self.assertEqual(sketch.name, "CameraWebServer_working")
            self.assertEqual({p.name for p in sketch.iterdir()}, {
                "CameraWebServer_working.ino", "app_httpd.cpp", "board_config.h",
                "camera_pins.h", "camera_index.h", "partitions.csv",
            })

        with patch.object(sys, "argv", ["check-camera.py", "--full"]):
            with patch.object(subprocess, "run", side_effect=inspect) as run:
                camera.main()
                run.assert_called_once()

    def test_either_unit_can_fail_the_check(self):
        for unit in camera.UNITS:
            def compile_unit(args, **kwargs):
                if args[0] == "arduino-cli":
                    return subprocess.CompletedProcess(args, 0, stdout="")
                if args[-1].name == unit:
                    raise subprocess.CalledProcessError(1, args)

            with self.subTest(unit=unit), patch.object(camera, "compiler_args", return_value=["g++"]):
                with patch.object(subprocess, "run", side_effect=compile_unit):
                    with self.assertRaises(subprocess.CalledProcessError):
                        camera.check(Path("sketch"), False)

    def test_cache_reuses_unchanged_files_and_refreshes_stale_inputs(self):
        with tempfile.TemporaryDirectory() as tmp:
            cache = Path(tmp) / "camera build"
            with camera.workspace(cache) as root:
                sketch = camera.stage(root)
                original = sketch / camera.UNITS[0]
                os.utime(original, (1234567890, 1234567890))
                modified = sketch / camera.UNITS[1]
                modified.write_text("stale")
            with camera.workspace(cache) as root:
                self.assertEqual(camera.stage(root), sketch)
                self.assertEqual(original.stat().st_mtime, 1234567890)
                self.assertEqual(modified.read_bytes(), (camera.SOURCE / modified.name).read_bytes())

    def test_cache_rejects_unrelated_folders_parallel_writers_and_extra_headers(self):
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaisesRegex(ValueError, "dedicated"), camera.workspace(Path(tmp)):
                self.fail("accepted an unrelated directory")
            cache = Path(tmp) / "camera"
            with camera.workspace(cache) as root:
                with self.assertRaisesRegex(ValueError, "busy"), camera.workspace(cache):
                    self.fail("allowed simultaneous writers")
                (camera.stage(root) / "network_config.h").touch()
                with self.assertRaisesRegex(ValueError, "Unexpected"):
                    camera.stage(root)


if __name__ == "__main__":
    unittest.main()
