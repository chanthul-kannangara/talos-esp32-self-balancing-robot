const uint32 = value => Number.isInteger(value) && value >= 0 && value <= 0xffffffff;
export const V18 = "talos-control-v18-candidate";
export const V17 = "talos-stable-control-v17";
const ACTIONS = new Set(["capture-bent", "capture-extended", "stand", "hold-current", "bench-hold", "balance", "height", "joint", "forward", "backward", "left", "right", "stop", "off"]);
let lastSequence = 0;

export function commandBlocker(status, now = Date.now()) {
  if (status.connectionError) return status.connectionError;
  if (status.databaseConnected === false) return "Cloud disconnected. No new motion requests.";
  if (status.firmware === V17) return "V17 · monitoring and All off only. Motion requires V18.";
  if (status.controlProtocolVersion !== 2 || status.firmware !== V18)
    return "Waiting for a V18 control report. Motion is locked.";
  const age = now - status.controlUpdatedAt;
  if (!status.online || !Number.isFinite(status.controlUpdatedAt) || age < -1000 || age > 5000)
    return "Robot command telemetry is stale. Wait for a fresh control heartbeat; pose updates alone are not enough.";
  if (!uint32(status.controlBootId) || !uint32(status.controlUptimeMs) || !uint32(status.controlSafetyEpoch))
    return "Robot command timing is unavailable.";
  if (status.poseBootId !== undefined && status.poseBootId !== status.controlBootId)
    return "The ESP32 restarted. Wait for matching pose and control reports.";
  if (status.poseSafetyEpoch !== undefined && status.poseSafetyEpoch !== status.controlSafetyEpoch)
    return "Stop or fault reported. Wait for a new control heartbeat.";
  return "";
}

export function actionPatch(request, now = Date.now()) {
  if (request && request.action !== "off") return { actionRequest: request };
  return { armed: false, command: "stop", motionRevision: now, emergencyStopNonce: now, actionRequest: request };
}

export function createActionRequest(status, action, values = {}, now = Date.now(), id = globalThis.crypto?.randomUUID?.() ?? String(now) + "-" + Math.random().toString(36).slice(2)) {
  const blocked = commandBlocker(status, now);
  if (blocked) throw new Error(blocked);
  if (!ACTIONS.has(action)) throw new Error("Unsupported robot action.");
  const request = {
    id: `action-${id}`, action,
    bootId: status.controlBootId,
    safetyEpoch: status.controlSafetyEpoch,
    deadlineMs: (status.controlUptimeMs + 8000) >>> 0,
    sequence: Math.max(now * 1000, lastSequence + 1),
  };
  const fields = action === "height" ? ["position", "speed"] : action === "joint" ? ["left", "right", "speed"] : [];
  for (const field of fields) {
    const value = values[field];
    if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`Invalid ${field}.`);
    request[field] = value;
  }
  if (action === "height" && (request.position < 0 || request.position > 100 || request.speed < 0 || request.speed > 100))
    throw new Error("Height and speed must be within 0–100%.");
  if (action === "joint" && (request.left < 0 || request.left > 160 || request.right < 0 || request.right > 160 || request.speed < 1 || request.speed > 15))
    throw new Error("Joint angles/speed are outside the supported range.");
  lastSequence = request.sequence;
  return request;
}

export function readActionResult(ack, id) {
  if (ack?.id !== id) return null;
  if (ack.state === "accepted") return { accepted: true, message: ack.message || "Accepted by the ESP32." };
  if (["rejected", "cancelled"].includes(ack.state)) return { accepted: false, message: ack.message || "Refused by the ESP32." };
  return null;
}
