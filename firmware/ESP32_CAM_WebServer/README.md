# Checking the TALOS camera firmware

From the repository root, use Python 3.10+ and Arduino CLI with the Espressif ESP32 board package installed. Tested with Arduino CLI 1.5.1 and ESP32 core 3.3.12 on Windows. These commands use the ESP32-S3 board with OPI PSRAM, default USB mode, a custom partition table and QIO flash. They stage six public files in a correctly named sketch directory, omit private network settings and never flash a board.

## While editing C++

Run `python tools/check-camera.py` for a quick syntax check of the sketch and `app_httpd.cpp`. It queries the installed compiler recipe and runs two C++ syntax checks in parallel. The check assumes the current library list and explicit declarations. It skips Arduino prototype generation, object generation, linking and partition validation. New dependencies or changes to the core recipe can require the full command.

## Compile and link

For repeated full builds in PowerShell, run the following command again after each edit.

```powershell
python tools/check-camera.py --full --cache-dir "$env:LOCALAPPDATA\TALOS\camera-s3"
```

Choose a **new**, dedicated directory outside the checkout on first use. The script maintains a staged copy of the public inputs there. It updates changed files and keeps timestamps for unchanged files so Arduino CLI can reuse build products. The first run populates the cache. Each run still invokes Arduino CLI with four jobs. Use a separate directory per concurrent checkout. If the cache is busy or contains extra sketch files, choose a fresh directory.

Run `python tools/check-camera.py --full` without a cache directory for a fresh build, especially after changing board packages, dependencies or configuration. Use a full build before release. No mode tests the physical camera or local network configuration.

Run `python -B tools/test_check_camera.py` for the staging and argument tests. They use a mocked toolchain.
