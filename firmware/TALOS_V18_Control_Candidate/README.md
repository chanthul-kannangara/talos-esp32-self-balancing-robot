# V18 control candidate

This separate PlatformIO build has passed source and host checks. The last documented bench session used V17. No board upload or physical qualification was performed for this candidate.

## Build and test

From this directory with PlatformIO and Python installed, run the default compile target and the contract checks.

```sh
pio run
python tools/verify_contract.py
```

For both configurations use `pio run -e esp32dev_secure -e esp32dev`. The following commands compile and run [the control tests](tools/verify_control_safety.cpp) with C++17 in a Visual Studio developer shell on Windows.

```powershell
cl /nologo /EHsc /std:c++17 tools\verify_control_safety.cpp "/Fe:$env:TEMP\talos-host-test.exe" "/Fo:$env:TEMP\talos-host-test.obj"
& "$env:TEMP\talos-host-test.exe"
```

The secure profile is the default. It compiles with no device identity and keeps cloud access locked. The historical `esp32dev` profile uses legacy unauthenticated access and is incompatible with the restricted rule set. This source package points to a reserved database address. The [identity template](include/TalosDeviceIdentity.h.example) has no credentials. Keep device identities, private headers and credential-bearing binaries out of Git.

## What the checks cover

- The device checks boot identity, stop epoch, action sequence and uptime deadlines. A pose packet cannot renew the control heartbeat. An acknowledgement describes request handling. Reported state and physical position are separate observations.
- Leg hold must stay within 1.5° of target and at or below 3°/s for 1.2 seconds with no height trajectory, alongside the other readiness checks. Endpoint capture requires 60 consecutive healthy, stationary hip samples.
- Sensor reports distinguish IMU startup, calibration and timeout problems from AS5600 transport and magnetic-field faults. USB frames have a minimum interval of 30 ms at 115200 baud. The rate depends on packet size and available buffer space.
- The host tests cover missing input, motion rejection, counter wrap, stale commands, duplicate actions and reboot handling. The [local rules test](../../docs/VERIFICATION.md#dashboard-tests) exercises access roles in an emulator.

## What remains open

Hardware timing, magnet alignment, actual actuator response, end stops, power isolation and network failure behaviour require commissioning. The emulator cannot validate certificate handling or token expiry on the board. The UI stop request does not physically isolate actuator power. The [simulation results](../../docs/VERIFICATION.md) provide no authorization to transfer settings or learned policies to hardware.
