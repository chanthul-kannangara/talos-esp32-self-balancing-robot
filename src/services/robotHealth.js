import { commandBlocker, V17, V18 } from "./controlProtocol.mjs";
import { cloudPoseSignal } from "./poseSignal.js";

export const hips = ["left", "right"];
const imuReasons = {
  "imu-init": "MPU6050 did not acknowledge setup.",
  "imu-samples": "Too few IMU readings during calibration.",
  "imu-motion": "Gyro readings varied during calibration.",
  "imu-bias": "Average gyro rate was outside the calibration limit.",
  "imu-gravity": "Acceleration was outside the calibration range.",
  "imu-timeout": "The running IMU missed its sample deadline.",
};

export function ageLabel(timestamp, now = Date.now()) {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "Not received";
  if (timestamp > now + 1000) return "Check clock";
  const seconds = Math.max(0, (now - timestamp) / 1000);
  if (seconds < 1) return "Just now";
  if (seconds < 60) return Math.floor(seconds) + "s ago";
  if (seconds < 3600) return Math.floor(seconds / 60) + "m ago";
  if (seconds < 86400) return Math.floor(seconds / 3600) + "h ago";
  return Math.floor(seconds / 86400) + "d ago";
}

export function firmwareName(status) {
  return status.firmware === V18 ? "V18 candidate" : status.firmware === V17 ? "V17 stable" : "Not identified";
}

export function hipReading(status, side) {
  const angle = status[side + "EncoderDeg"];
  const magnetic = status[side + "MagneticStatus"];
  const age = status[side + "EncoderSampleAgeMs"];
  const bus = status[side + "EncoderI2cOk"];
  const validAngle = Number.isFinite(angle) && angle >= 0 && angle < 360;
  const validField = Number.isInteger(magnetic) && magnetic >= 0 && magnetic <= 255;
  const field = validField ? "0x" + magnetic.toString(16).padStart(2, "0").toUpperCase() : "—";
  const counts = status[side + "EncoderRaw"];
  const validCounts = Number.isInteger(counts) && counts >= 0 && counts < 4096;
  const raw = validCounts ? counts : validAngle ? Math.round(angle * 4096 / 360) % 4096 : null;
  let issue = "";
  if (bus === false) issue = "No I²C reply";
  else if (!validField || !Number.isFinite(age) || age < 0) issue = "No sample";
  else if (age >= 100) issue = "Stale sample";
  else if (!(magnetic & 0x20)) issue = "No magnet";
  else if (!validAngle) issue = "Invalid angle";
  else if (counts !== undefined && (!validCounts || Math.abs(counts * 360 / 4096 - angle) > 0.1))
    issue = "Inconsistent encoder data";
  const readable = !issue;
  if (readable && (magnetic & 0x10)) issue = "Weak field";
  else if (readable && (magnetic & 0x08)) issue = "Strong field";
  return { angle: readable ? angle : null, raw: readable ? raw : null, field, age, issue,
    readable, healthy: !issue, label: issue || "Field OK" };
}

export function imuIssue(status) {
  if (status.state === "sensor-fault") {
    const cause = (status.firmware === V18 || status.usbImuFault === true) &&
      Object.hasOwn(imuReasons, status.imuFaultReason) && imuReasons[status.imuFaultReason];
    if (cause) return cause + (status.imuSampleHealthy === true ? " Fault still latched." : "");
    return status.imuSampleHealthy === true
      ? "Sample OK, but an earlier IMU fault is still latched."
      : "The ESP32 reports an IMU fault.";
  }
  if (status.imuSampleHealthy !== true || !Number.isFinite(status.tilt)) return "No valid MPU6050 pitch sample.";
  return "";
}

export function sensorIssue(status) {
  const imu = imuIssue(status);
  if (imu) return imu;
  const problems = hips.map(side => hipReading(status, side).issue);
  if (problems[0] && problems[0] === problems[1]) return "Both hips: " + problems[0].toLowerCase() + ".";
  if (problems[0] || problems[1]) return problems.map((issue, index) =>
    issue && (index ? "Right" : "Left") + " hip: " + issue.toLowerCase() + ".").filter(Boolean).join(" ");
  return status.encodersHealthy === true ? "" : "Waiting for the ESP32 to validate both encoders.";
}

export function pendingArm(status, now = Date.now()) {
  return status.savedArmRequested === true || (status.databaseConnected !== false &&
    cloudPoseSignal(status, now) === "live" && (status.armEdgePending === true ||
    (status.armRequested === true && status.balancingEnabled !== true)));
}

export function outputsNeutral(status) {
  return status.balancingEnabled === false && status.standingEnabled === false && !status.benchMode &&
    ["wheelLeftUs", "wheelRightUs", "legLeftUs", "legRightUs"].every(key => status[key] === 1500);
}

export function controlIssue(status, now = Date.now()) {
  const protocol = commandBlocker(status, now);
  if (protocol) return protocol;
  if (status.poseBootId !== status.controlBootId || cloudPoseSignal(status, now) !== "live")
    return "Waiting for fresh pose data from the same boot.";
  if (status.controlOwner !== "dashboard") return "The dashboard does not own control.";
  if (status.emergencyStopActive !== false) return "Wait for the stop cooldown to clear.";
  if (pendingArm(status, now)) return "Clear the previous Balance request with All off.";
  if (typeof status.balancingEnabled !== "boolean" || typeof status.standingEnabled !== "boolean")
    return "The ESP32 has not confirmed the output state.";
  if (typeof status.holdBlockedReason !== "string" || typeof status.armRequested !== "boolean" ||
      typeof status.armEdgePending !== "boolean" || typeof status.benchModeActive !== "boolean" ||
      status.poseSafetyEpoch !== status.controlSafetyEpoch)
    return "Waiting for the updated V18 readiness report.";
  if (!["disarmed", "armed", "sensor-fault"].includes(status.state) ||
      (status.state === "armed") !== status.balancingEnabled ||
      (status.balancingEnabled && !status.standingEnabled))
    return "Waiting for consistent ESP32 output readings.";
  if (status.commandPending) return "Waiting for the ESP32 to answer the previous request.";
  return "";
}

export function actionIssue(status, action, now = Date.now()) {
  if (action === "off") return "";
  if (action === "stop") return commandBlocker(status, now);
  const blocked = controlIssue(status, now) || sensorIssue(status) || status.holdBlockedReason;
  if (blocked) return blocked;
  if (!Number.isFinite(status.roll) || !Number.isFinite(status.gyroY) ||
      hips.some(side => status[side + "EncoderI2cOk"] !== true || !Number.isInteger(status[side + "EncoderRaw"])))
    return "Waiting for both raw hip readings and the IMU.";
  if (action === "balance") {
    if (status.balancingEnabled) return "Balance is already on.";
    if (status.benchMode || !status.standingEnabled) return "Enable normal leg hold first.";
    if (status.heightTrajectoryActive) return "Wait for the height trajectory to finish.";
    if (typeof status.balanceBlockedReason !== "string") return "Waiting for the ESP32 balance check.";
    if (status.balanceBlockedReason) return status.balanceBlockedReason;
    if (status.legsSettled !== true || status.legSettledMs !== 1200 || status.legSettleRequiredMs !== 1200)
      return "Wait for 1.2 s of settled leg tracking.";
    return "";
  }
  if (["forward", "backward", "left", "right"].includes(action))
    return !status.balancingEnabled || status.requestedMode !== "manual" ? "Drive needs Balance on and Manual mode." : "";
  if (status.balancingEnabled) return "Switch balance off before changing posture.";
  if (action === "joint") return status.benchMode && status.jointSupported && status.extendedHeightCaptured
    ? "" : "Joint control needs leg-only hold and the extended reference.";
  if (status.benchMode) return "Exit leg-only hold with All off first.";
  if (action === "stand") return status.heightCalibrationValid === true
    ? typeof status.standBlockedReason === "string" ? status.standBlockedReason : "Waiting for the ESP32 stand check."
    : "Capture both healthy endpoints before Stand.";
  if (action === "height") return status.standingEnabled && status.heightCalibrationValid
    ? "" : "Height needs leg hold and both endpoint captures.";
  if (action === "hold-current" && status.standingEnabled) return "";
  if (!outputsNeutral(status)) return "Confirm all four outputs are neutral first.";
  if (action === "hold-current") return "";
  if (action === "bench-hold") return status.jointSupported && status.extendedHeightCaptured
    ? "" : "Leg-only hold needs the extended reference.";
  if (["capture-bent", "capture-extended"].includes(action)) return "";
  return "Unsupported action.";
}

export function supportKey(status) {
  return [status.firmware, status.controlBootId, status.controlSafetyEpoch].join(":");
}

export function operationSummary(status, now = Date.now()) {
  const signal = cloudPoseSignal(status, now);
  const fresh = signal === "live" && !status.connectionError && status.databaseConnected !== false;
  const issue = actionIssue(status, "hold-current", now);
  const arm = actionIssue(status, "balance", now);
  const sensor = fresh ? sensorIssue(status) : "";
  if (status.connectionError) return ["Connection error", status.connectionError, "warn"];
  if (pendingArm(status, now)) return ["Previous Balance request", "Use All off to clear it. A request is not proof the motors are running.", "warn"];
  if (!fresh) return [signal === "delayed" ? "Delayed telemetry" : "Waiting for TALOS",
    signal === "clock" ? "Check this device’s clock." : "Motor state unknown. Check robot Wi-Fi and the control heartbeat. USB is view-only.", "idle"];
  if (status.emergencyStopActive) return ["Stop active", "Wait for the ESP32 to release the stop cooldown.", "warn"];
  if (sensor) return ["Sensor check required", sensor, "warn"];
  if (status.balancingEnabled) return ["Balance reported on", controlIssue(status, now) || "Local control is active. Verify the robot physically.", "active"];
  if (status.benchMode) return ["Leg-only hold", "Wheels are not balancing. Use Posture for joint targets.", "idle"];
  if (status.commandPending) return ["Request sent", "Waiting for the matching ESP32 acknowledgement.", "idle"];
  if (issue) return ["Motion locked", issue, "warn"];
  if (status.standingEnabled) return [arm ? "Leg hold active" : "Legs settled", arm || "The ESP32 reports ready for a Balance request.", "active"];
  return ["Ready for leg hold", "Hold current keeps the measured angles. Stand moves to 90% of the calibrated range.", "idle"];
}
