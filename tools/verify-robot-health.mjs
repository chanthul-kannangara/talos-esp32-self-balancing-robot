import assert from "node:assert/strict";
import { V17, V18 } from "../src/services/controlProtocol.mjs";
import { actionIssue, ageLabel, controlIssue, hipReading, imuIssue, operationSummary, pendingArm,
  sensorIssue, supportKey } from "../src/services/robotHealth.js";
import { createVisualPose } from "../src/services/poseTelemetry.js";
import { angleChanges, appendPose, csvTrace, historyLimit } from "../src/services/poseHistory.js";
import { poseReadout } from "../src/services/poseSignal.js";

const now = 1800000000000;
const ready = {
  firmware: V18, online: true, updatedAt: now, databaseConnected: true, commandPending: false,
  poseBootId: 13, controlBootId: 13, poseSafetyEpoch: 3, controlSafetyEpoch: 3, controlProtocolVersion: 2,
  controlUpdatedAt: now, controlUptimeMs: 23000, controlOwner: "dashboard", emergencyStopActive: false,
  state: "disarmed", armEdgePending: false, armRequested: false, balancingEnabled: false, standingEnabled: false,
  benchModeActive: false, benchMode: false, imuSampleHealthy: true, tilt: 0, roll: 0, gyroY: 0,
  leftEncoderRaw: 4094, rightEncoderRaw: 2, leftEncoderDeg: 4094 * 360 / 4096, rightEncoderDeg: 2 * 360 / 4096,
  leftMagneticStatus: 39, rightMagneticStatus: 39, leftEncoderSampleAgeMs: 0, rightEncoderSampleAgeMs: 99,
  leftEncoderI2cOk: true, rightEncoderI2cOk: true, encodersHealthy: true, holdBlockedReason: "",
  standBlockedReason: "", balanceBlockedReason: "", heightCalibrationValid: false, jointSupported: true,
  legLeftUs: 1500, legRightUs: 1500, wheelLeftUs: 1500, wheelRightUs: 1500, requestedMode: "manual",
  leftEncoderSign: 1, rightEncoderSign: -1, leftExtendedEncoderDeg: 1, rightExtendedEncoderDeg: 359,
};
const hold = { ...ready, standingEnabled: true, legsSettled: true, legSettledMs: 1200, legSettleRequiredMs: 1200 };
const active = { ...hold, balancingEnabled: true, state: "armed", armRequested: true };
const issue = (data, action = "hold-current") => actionIssue(data, action, now);
const changed = (fields, base = ready) => ({ ...base, ...fields });
assert.equal(ageLabel(now - 1000, now), "1s ago");
assert.equal(ageLabel(undefined, now), "Not received");
assert.equal(imuIssue(ready), "");
assert.equal(sensorIssue(ready), "");
assert.equal(controlIssue(ready, now), "");
assert.match(issue(ready, "stand"), /endpoints/);
assert.match(issue(ready, "balance"), /hold/);
assert.match(issue(changed({ legSettledMs: 1199 }, hold), "balance"), /settled/);
assert.match(issue(changed({ heightTrajectoryActive: true }, hold), "balance"), /trajectory/);
assert.equal(issue(changed({ balanceBlockedReason: "No IMU" }, hold), "balance"), "No IMU");
assert.equal(poseReadout(hold).label, "Leg hold");
assert.equal(poseReadout(active).label, "Balance on");
assert.match(issue(active, "height"), /balance off/);
assert.match(issue(changed({ requestedMode: "balance-only" }, active), "forward"), /Manual/);
assert.match(issue(hold, "capture-extended"), /neutral/);
assert.match(issue(changed({ legLeftUs: 1600 }), "capture-bent"), /neutral/);
assert.match(issue(changed({ heightCalibrationValid: true }, active), "stand"), /balance off/);
assert.equal(issue(changed({ heightCalibrationValid: true }, hold), "height"), "");
assert.equal(issue(changed({ benchMode: true, benchModeActive: true, extendedHeightCaptured: true }, hold), "joint"), "");
assert.notEqual(supportKey(ready), supportKey(changed({ controlSafetyEpoch: 4 })));
// Every fault must start from a state where the requested action is allowed.
const controls = [
  ["hold-current", ready], ["capture-extended", ready], ["capture-bent", ready],
  ["stand", changed({ heightCalibrationValid: true })], ["balance", hold], ["forward", active],
];
for (const [action, base] of controls) assert.equal(issue(base, action), "", action);
for (const updates of [
  { firmware: V17 }, { online: false }, { databaseConnected: false }, { controlUpdatedAt: now - 5001 },
  { controlOwner: "serial" }, { savedArmRequested: true }, { armRequested: true }, { state: undefined },
  { poseBootId: 14 }, { poseSafetyEpoch: 4 }, { poseSafetyEpoch: undefined }, { updatedAt: now - 3000 },
  { commandPending: true }, { holdBlockedReason: undefined }, { balancingEnabled: undefined },
  { benchModeActive: undefined }, { emergencyStopActive: true }, { state: "sensor-fault" },
  { imuSampleHealthy: false }, { tilt: NaN }, { gyroY: undefined }, { rightEncoderI2cOk: false },
  { leftEncoderRaw: undefined }, { leftEncoderRaw: 0 }, { leftEncoderSampleAgeMs: 100 },
  { leftMagneticStatus: 0x33 }, { rightMagneticStatus: 0x37 }, { leftMagneticStatus: 0x28 },
  { rightMagneticStatus: 7 }, { leftEncoderDeg: 360 }, { encodersHealthy: false },
]) {
  for (const [action, base] of controls) {
    // A balancing robot already has armRequested. Simulate a pending edge instead.
    const fault = action === "forward" && updates.armRequested ? { armEdgePending: true } : updates;
    const suspect = changed(fault, base);
    assert.notDeepEqual(suspect, base, action + " must change the control state");
    assert.ok(issue(suspect, action), action + " " + Object.keys(fault));
  }
  assert.equal(issue(changed(updates), "off"), "");
}
assert.match(imuIssue(changed({ state: "sensor-fault", imuFaultReason: "imu-motion" })), /varied.*latched/);
assert.equal(pendingArm(changed({ online: false, armRequested: true }), now), false);
assert.match(operationSummary(changed({ online: false, savedArmRequested: true }), now)[0], /Previous/);
assert.match(operationSummary(changed({ online: false }), now)[1], /unknown/);
assert.equal(hipReading(changed({ leftEncoderRaw: 0, leftEncoderDeg: 0 }), "left").raw, 0);
const reference = { bootId: ready.poseBootId, left: 1, right: 359 };
assert.equal(createVisualPose(ready, reference).visualLegPoseAvailable, false);
const preview = createVisualPose(ready, reference, true);
assert.equal(preview.visualLegPoseDiagnostic, true);
assert.equal(preview.leftBendDeg, 1.17578125);
assert.equal(preview.leftBendDeg, preview.rightBendDeg);
assert.equal(createVisualPose(ready, { ...reference, bootId: 77 }, true).visualLegPoseAvailable, false);
const calibrated = changed({ extendedHeightCaptured: true });
assert.equal(createVisualPose(calibrated).visualLegPoseTrusted, true);
const weak = changed({ leftMagneticStatus: 0x37, encodersHealthy: false }, calibrated);
const partial = createVisualPose(weak);
assert.equal(partial.leftVisualAvailable, false);
assert.equal(partial.rightVisualAvailable, true);
assert.equal(createVisualPose(weak, null, true).visualLegPoseTrusted, false);
assert.equal(createVisualPose(changed({ leftEncoderI2cOk: false }, weak), null, true).leftVisualAvailable, false);
assert.equal(createVisualPose(changed({ controlBootId: 88 }, calibrated)).visualLegPoseAvailable, false);
let samples = appendPose([], ready, now);
assert.equal(appendPose(samples, ready), samples);
for (let step = 1; step < 300; step++) samples = appendPose(samples, changed({ updatedAt: now + step, wifiSsid: "secret" }));
assert.equal(samples.length, historyLimit);
const csv = csvTrace(samples);
assert.equal(csv.includes("secret"), false);
assert.equal(csv.trim().split("\r\n").length, historyLimit + 1);
assert.equal(appendPose(samples, changed({ poseBootId: 6 })).length, 1);
assert.equal(appendPose(samples, changed({ poseTransport: "usb", poseSequence: 0 })).length, 1);
assert.deepEqual(angleChanges([359, 0, 1, null, 8, 7].map(angle => ({ left: { angle } })), "left"),
  [0, 1, 2, null, 0, -1]);
console.log("PASS: hold, stand, settle, Balance, drive, captures, V17, incomplete reports, per-hip trust and bounded history");
