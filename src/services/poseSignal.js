export const CLOUD_HEARTBEAT_MS = 15000;

export function cloudPoseSignal(status, now = Date.now()) {
  const updated = Number(status.updatedAt);
  if (!Number.isFinite(updated) || updated <= 0) return "waiting";
  if (updated > now + 1000) return "clock";
  const age = now - updated;
  if (!status.online || age > CLOUD_HEARTBEAT_MS) return "offline";
  return age < 3000 ? "live" : "delayed";
}

export function poseReadout(status) {
  const usb = status.poseTransport === "usb";
  const delayed = !usb && status.poseSignal === "delayed";
  const latched = usb ? status.online && status.usbImuFault === true :
    (status.online || delayed) && status.state === "sensor-fault";
  const validSample = (status.online || delayed) && status.imuSampleHealthy === true;
  const pitch = validSample && Number.isFinite(status.tilt) ? status.tilt : null;
  const roll = validSample && Number.isFinite(status.roll) ? status.roll : null;
  const signalLabel = delayed ? "Cloud delayed" : status.poseSignal === "clock" ? "Check device clock" :
    status.poseSignal === "waiting" ? "Waiting for cloud" : usb ? "USB feed stale" : "No cloud signal";
  const label = !status.online ? signalLabel : latched ? "Sensor fault" :
    status.emergencyStopActive ? "Stop active" : status.balancingEnabled === true ? "Balance on" :
    status.standingEnabled === true ? "Leg hold" :
    status.balancingEnabled === false && status.standingEnabled === false ? "Disarmed" : "Connected";
  return { delayed, latched, label, pitch, roll };
}
