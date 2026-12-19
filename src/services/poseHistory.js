import { hipReading, hips } from "./robotHealth.js";
import { wrapDegrees } from "./poseTelemetry.js";

export const historyLimit = 240;

export function appendPose(history, status, now = Date.now()) {
  if (!status.online || !Number.isInteger(status.poseBootId)) return history;
  const source = ["usb", "demo"].includes(status.poseTransport) ? status.poseTransport : "cloud";
  const time = source === "usb" ? now : status.updatedAt;
  const id = source === "usb" ? status.poseSequence : time;
  if (!Number.isFinite(id) || !Number.isFinite(time)) return history;
  const previous = history.at(-1);
  const same = previous?.source === source && previous.boot === status.poseBootId;
  if (same && (previous.id === id || (source !== "usb" && previous.time >= time))) return history;
  const point = { source, time, id, boot: status.poseBootId };
  for (const key of ["tilt", "roll", "gyroY", "wheelLeftUs", "wheelRightUs", "legLeftUs", "legRightUs"])
    point[key] = Number.isFinite(status[key]) ? status[key] : null;
  point.imuHealthy = status.imuSampleHealthy === true;
  for (const side of hips) {
    const sample = hipReading(status, side);
    point[side] = { angle: sample.angle, field: sample.field, label: sample.label, healthy: sample.healthy };
  }
  return same ? [...history.slice(1 - historyLimit), point] : [point];
}

export function angleChanges(history, side) {
  let previous = null;
  let delta = 0;
  return history.map(point => {
    const angle = point[side].angle;
    if (!Number.isFinite(angle)) { previous = null; return null; }
    delta = previous === null ? 0 : delta + wrapDegrees(angle - previous);
    previous = angle;
    return delta;
  });
}

export function csvTrace(history) {
  const header = "time_utc,source,pitch_deg,roll_deg,gyro_dps,imu_sample_ok,left_deg,left_status,left_health,right_deg,right_status,right_health,wheel_l_us,wheel_r_us,leg_l_us,leg_r_us";
  const rows = history.map(point => [
    new Date(point.time).toISOString(), point.source, point.tilt, point.roll, point.gyroY, point.imuHealthy,
    ...hips.flatMap(side => [point[side].angle, point[side].field, point[side].label]),
    point.wheelLeftUs, point.wheelRightUs, point.legLeftUs, point.legRightUs,
  ].join(","));
  return [header, ...rows].join("\r\n") + "\r\n";
}
