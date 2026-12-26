"""Check the public TALOS ESP32-S3 camera sources without connecting to a device."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from pathlib import Path
import shlex
import shutil
import subprocess
import tempfile

SOURCE = Path(__file__).resolve().parents[1] / "firmware/ESP32_CAM_WebServer"
SKETCH = "CameraWebServer_working"
UNITS = (SKETCH + ".ino", "app_httpd.cpp")
FILES = (*UNITS, "board_config.h", "camera_pins.h", "camera_index.h", "partitions.csv")
BOARD = "esp32:esp32:esp32s3:PSRAM=opi,USBMode=default,PartitionScheme=custom,FlashMode=qio"
LIBRARIES = ("WiFi", "Network", "ESPmDNS", "Preferences", "WebServer", "FS", "Hash")


def compiler_args(properties):
    """Use the installed core's C++ recipe and the camera's known library set."""
    # Non-POSIX mode preserves backslashes and quotes inside -DNAME="value".
    recipe = shlex.split(properties["recipe.cpp.o.pattern"], posix=False)
    args = [item[1:-1] if item.startswith('"') and item.endswith('"') else item for item in recipe]
    if "{includes}" not in args or "{source_file}" not in args or "-c" not in args:
        raise ValueError("Unrecognized ESP32 compiler recipe. Run --full instead.")
    # Stop before generated build_opt.h, file_opts, input and object paths.
    prefix = args[:args.index("{includes}")]
    flags = [arg for arg in prefix if arg not in ("-MMD", "-c")]
    includes = [Path(properties[k]) for k in ("build.core.path", "build.variant.path")]
    libraries = Path(properties["runtime.platform.path"]) / "libraries"
    includes.extend(libraries / name / "src" for name in LIBRARIES)
    for directory in includes:
        if not directory.is_dir():
            raise ValueError(f"Missing {directory}. Run --full to resolve libraries.")
    return [*flags, *("-I" + str(p) for p in includes), "-fsyntax-only", "-x", "c++"]


def check(sketch, full):
    cli = ["arduino-cli", "compile", "--fqbn", BOARD]
    if full:
        subprocess.run([*cli, "--jobs", "4", "--build-path", sketch.parent / "build", sketch], check=True)
        print("PASS full camera compile and link using public configuration")
        return
    result = subprocess.run([*cli, "--show-properties=expanded", sketch], check=True,
                            stdout=subprocess.PIPE, encoding="utf-8")
    props = dict(line.split("=", 1) for line in result.stdout.splitlines() if "=" in line)
    args = compiler_args(props)

    def check_unit(name):
        subprocess.run([*args, sketch / name], cwd=sketch, check=True)

    with ThreadPoolExecutor(max_workers=len(UNITS)) as pool:
        list(pool.map(check_unit, UNITS))
    print("PASS camera C++ syntax only (public configuration, no Arduino preprocessing or linking)")


@contextmanager
def workspace(cache_dir):
    if cache_dir is None:
        with tempfile.TemporaryDirectory(prefix="talos-camera-") as root:
            yield Path(root)
        return

    root = cache_dir.resolve()
    marker = root / ".talos-camera-cache-v1"
    if not root.exists():
        root.mkdir(parents=True)
        marker.touch(exist_ok=False)
    elif not marker.is_file():
        raise ValueError("Choose a new cache directory dedicated to the camera build.")
    lock = root / ".running"
    try:
        lock.touch(exist_ok=False)
    except FileExistsError:
        raise ValueError("Camera cache busy. Use a different --cache-dir.") from None
    try:
        yield root
    finally:
        lock.unlink()


def stage(root):
    # Match the Arduino naming rule. Do not pick up a local network_config.h.
    sketch = root / SKETCH
    if sketch.is_symlink() or (root / "build").is_symlink():
        raise ValueError("Choose a camera cache without symbolic links.")
    sketch.mkdir(exist_ok=True)
    for path in sketch.iterdir():
        if path.name not in FILES or path.is_symlink() or not path.is_file():
            raise ValueError("Unexpected camera cache content. Choose a new --cache-dir.")
    for name in FILES:
        source, target = SOURCE / name, sketch / name
        if not target.exists() or source.read_bytes() != target.read_bytes():
            shutil.copyfile(source, target)
    return sketch


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--full", action="store_true",
                        help="run Arduino preprocessing, compilation and linking instead of the syntax check")
    parser.add_argument("--cache-dir", type=Path,
                        help="with --full, reuse a dedicated staging and build directory")
    args = parser.parse_args()
    if args.cache_dir and not args.full:
        parser.error("--cache-dir requires --full")
    try:
        with workspace(args.cache_dir) as root:
            check(stage(root), args.full)
    except subprocess.CalledProcessError as error:
        parser.exit(1, f"Camera check failed (exit {error.returncode}).\n")
    except (OSError, ValueError, KeyError) as error:
        parser.exit(1, f"Camera check failed: {error}\n")


if __name__ == "__main__":
    main()
