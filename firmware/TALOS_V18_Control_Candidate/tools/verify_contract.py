import json
import re
from pathlib import Path


SOURCE = Path(__file__).resolve().parents[1] / "src"
main = (SOURCE / "main.cpp").read_text(encoding="utf-8-sig")
commands = (SOURCE / "V18Commands.h").read_text(encoding="utf-8")
safety = (SOURCE / "ControlSafety.h").read_text(encoding="utf-8")
session = (SOURCE / "CloudSession.h").read_text(encoding="utf-8")


def function(source, name):
    signature = re.search(r"^(?:void|int|bool) " + name + r"\([^;]*?\) \{", source, re.M)
    assert signature, name
    return source[signature.end():source.index("\n}", signature.end())]


full = function(main, "pushFirebaseStatus")
fast = function(main, "pushFirebasePose")
assert 'firmwareId[] = "talos-control-v18-candidate"' in safety
for body, variable in ((full, "status"), (fast, "pose")):
    assert re.findall(variable + r'\["firmware"\] = ([^;]+);', body) == ["talos::firmwareId"]
    assert "talos-stable-control-v17" not in body
    for key in ("updatedAt", "poseBootId", "poseSafetyEpoch", "balancingEnabled", "standingEnabled",
                "leftEncoderRaw", "rightEncoderRaw", "leftEncoderI2cOk", "rightEncoderI2cOk",
                "imuSampleHealthy", "gyroY", "tilt", "roll", "legSettledMs", "legTrackingSpeedDps"):
        assert f'{variable}["{key}"]' in body, (variable, key)
for key in ("controlUpdatedAt", "controlBootId", "controlSafetyEpoch", "controlUptimeMs",
            "holdBlockedReason", "actionAck", "legSettleRequiredMs", "deviceAuthEnabled"):
    assert f'status["{key}"]' in full and f'pose["{key}"]' not in fast, key
print("PASS: both reports keep V18 identity, pose cannot refresh the command heartbeat")

assert "setInsecure(" not in main + session
for name in ("firebasePatch", "firebaseGet"):
    transfer = function(main, name)
    assert "cloudSession.ready()" in transfer and "configureCloud(" in transfer
assert "setCACertBundle(" in session and "HTTPC_DISABLE_FOLLOW_REDIRECTS" in session
assert 'control["postureCommand"]' not in main + commands
assert "legacy-bench-disabled" not in main + commands
execute = function(commands, "serviceControlRequest")
assert execute.index("talos::validSession(") < execute.index('"capture-bent"')
assert execute.index("talos::freshDeadline(") < execute.index('"capture-bent"')
assert execute.index("balanceBlocker()") < execute.index("armed = true;")
capture = function(commands, "serviceCalibrationCapture")
for predicate in ("validSession(", "freshDeadline(", "allActuatorsOff()", "leftEncoder.valid",
                  "rightEncoder.valid", "captureWindow.sample(", "Result::READY"):
    assert capture.index(predicate) < capture.index("storeEndpoint("), predicate
assert "delay(" not in capture
print("PASS: transport and endpoint capture contracts")

stream = function(main, "servicePoseStream")
pattern = json.loads(re.search(r'snprintf\(frame, sizeof\(frame\),\s*(".*"),', stream).group(1))
example = pattern % (4294967295, 154, 4294967295, -1.2, 3.2, -0.1, 0, 3616, 642,
                     39, 51, 4, 3, 0, 0, 0, 1, 1, 1500, 1500, 1500, 1500,
                     2, 1, 0, 0, 0, 500, 0, 1, 1, "imu-motion")
frame = json.loads(example)
assert frame["talosPose"] == 1 and frame["f"] == "imu-motion" and frame["b"] == [1, 1]
assert frame["m"] == [1500] * 4 and frame["e"][2:4] == [39, 51]
assert len(example) < int(re.search(r"char frame\[(\d+)\]", stream).group(1))
assert "talos::poseIntervalUs(length)" in stream
lease = main.split('command == "pose-stream on"', 1)[1].split('command == "pose"', 1)[0]
assert "takeSerialControl" not in lease and "armed =" not in lease
print(f"PASS: sample USB packet is {len(example)} bytes; telemetry does not take control")
