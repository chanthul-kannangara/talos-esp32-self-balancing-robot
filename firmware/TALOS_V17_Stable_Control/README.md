# TALOS V17 · Historical commissioning notes

The [current dashboard](../../docs/DASHBOARD.md) limits V17 to monitoring and **All off**. These notes document the October firmware. The public copy uses a reserved database address and leaves the serial port unspecified. [V18](../TALOS_V18_Control_Candidate/README.md) is a separate build candidate.

Open this folder in VS Code with the PlatformIO extension. Building alone requires no robot connection.

```powershell
& "$env:USERPROFILE\.platformio\penv\Scripts\platformio.exe" run
```

Close any serial monitor before uploading. Upload does not erase NVS: saved Wi-Fi profiles, endpoint references, and supported balance/cutoff settings remain. Do not use erase-flash. Recheck the reported settings after uploading.

## Hardware

| Device | ESP32 pins |
| --- | --- |
| MPU6050 and left AS5600 | SDA 21, SCL 22 |
| Right AS5600 on second I2C bus | SDA 16, SCL 17 |
| Left / right leg continuous-rotation servos | 26 / 25 |
| Left / right wheel continuous-rotation servos | 27 / 33 |

The MPU/wheel calculation target is 500 Hz; the leg feedback target is 100 Hz. All servo PWM remains 50 Hz. Faster calculation cannot make a 50 Hz servo accept 500 independent commands per second. The AS5600 sensors measure leg joints, not wheel speed or ground displacement. Physical center-of-mass location is not measured by the MPU or by body-height endpoints.

## Supported bench observations · 11 October 2026

- PlatformIO build and flash completed successfully; flash hashes verified during upload.
- Measured control rate approximately 500 Hz, MPU readable, all four outputs neutral at 1500 microseconds.
- Manual, servo-power-off bends decreased both encoder readings. The left extension-coordinate mapping was corrected to positive, matching the observed direction. Motor/encoder feedback polarity still requires a supported powered check.
- Both AS5600 sensors reported magnet detected and weak magnetic field (typically status 0x37; 0x33 also observed). Firmware deliberately blocks leg actuation when the magnetic field is outside the sensor's range. Raw angle movement does not establish reliable angular accuracy.
- Connected to a saved Wi-Fi profile, three saved profiles retained, Firebase HTTP 200 and live V17 status verified. The network credential is stored on the ESP32, not added to this source project or sent to Firebase.
- Both height endpoints remain uncalibrated. No powered angle test, free-balancing test, obstacle climb, or self-righting test has passed in this session.

## Unresolved commissioning work

Both hip encoders reported weak magnetic fields. Reliable magnet alignment and measured travel limits are prerequisites for further testing. The two mechanical height references are 16.2 cm and 29.2 cm. Interpolation between them is an estimate.

The original V17 interface included remote motion commands. The current dashboard blocks those commands for V17. Its [CAD view](../../public/models/README.md) uses measured bends with a valid reference, and the leg encoders cannot establish wheel speed. The physical robot still needs a supported assessment of joint tracking, sensor alignment and motor direction.

V17 requested compact cloud pose updates at a nominal 200 ms interval. The actual cadence depends on the connection and database response.

## Fast USB 3D feedback

The dashboard provides a view-only USB pose feed. Opening a serial port may reset the ESP32. The October capture used a nominal 25 Hz stream at 115200 baud. The browser computes encoder angles and renders the CAD model locally. Frame rate and device sampling rate are separate measurements.

`pose-stream on` starts or renews a three-second stream lease. Repeat once per second to keep it active. `pose-stream off` stops the stream. These commands do not arm motors, change ownership or alter calibration. Frames contain `talosPose:1`, boot ID, sequence, device timestamp, pitch/roll/rates, raw 12-bit encoder readings, magnetic status and ages, extended references/signs, four pulse outputs, health/mode flags, measured control frequency and PID output. The sender skips output when the TX buffer is busy instead of waiting for telemetry space.

Verified after this upload: 200 packets at 25.02 Hz, no sequence gaps, 40.01 ms median device interval, 500 Hz reported control calculation rate, every output 1500 microseconds and all actuator modes off. This verifies the serial stream, not end-to-end browser latency or mechanical accuracy.

Both encoders still report weak fields and both height endpoints remain uncalibrated. The browser offers an explicitly untrusted manual preview: place both legs at their true extended endpoint with servo power OFF, then **Set visual extended reference**. This browser-only reference does not save controller calibration or relax any firmware gate. It expires on page reload or robot reboot. Correct the magnets before powered tests.

## Commands

`stop` / `disarm` / `legs-off`: neutralize all four servos. `local` selects serial ownership; `remote` returns ownership to the dashboard and stops first. `status` prints state/settings; `pose` returns compact JSON; `magnet-status` prints sensor field flags; `wifi-status` prints connection state without passwords.

`stand` captures the current supported leg position without redefining upright pitch. `hold` engages the captured position. `bench-hold` engages leg-only hold at the current position; `bend <left> <right> <deg/s>` requests bend relative to the extended reference. Speed must be 1–15 degrees/second. `capture-bent` / `capture-extended` require all actuators OFF. `zero` calibrates upright pitch; `imu-reset` recalibrates stationary gyro biases. `set` changes validated parameters while safe; `save` persists calibration and supported runtime balance settings.

`wifi-add {"ssid":"YOUR_2.4_GHZ_NETWORK","password":"YOUR_PASSWORD"}` adds/tests a local USB provisioning request on the network task. Existing profiles are preserved. Credentials are case-sensitive and never echoed or sent to Firebase. Do not publish credentials in code or command logs. Adding/changing networks requires every actuator OFF.

The Wi-Fi setup portal remains available in setup mode at 192.168.4.1 using the existing TALOS setup network. Five saved network profiles, dashboard cutoff options, endpoint calibration, and existing Wi-Fi controls remain supported.

## Rollback and evidence

Full-device backups and raw service captures remain private because they may contain Wi-Fi credentials and calibration. They are excluded from this repository. The published source contains no saved network password.

No autonomous lying-down recovery or obstacle-climbing routine is enabled. Those require verified joint travel, stable low-stance balance, actuator capability measurements, and suitable contact/obstacle sensing. Do not test those behaviors on this uncommissioned controller.
