import { useState } from "react";
import { ageLabel, firmwareName, hipReading, hips, imuIssue, operationSummary } from "../services/robotHealth";
import { commandBlocker, V18 } from "../services/controlProtocol.mjs";

const numeric = (value, unit = "", digits = 0) => Number.isFinite(value) ? value.toFixed(digits) + unit : "—";
const switchLabel = value => typeof value !== "boolean" ? "Unknown" : value ? "On" : "Off";
const pair = (left, right, unit) => Number.isFinite(left) && Number.isFinite(right) ? left + " / " + right + " " + unit : "—";

function HipCard({ status, side }) {
  const sample = hipReading(status, side);
  const history = status.firmware === V18 && status[side + "FieldHistory"];
  return <section className="hip-report">
    <div><b>{side === "left" ? "Left" : "Right"} AS5600</b><span className={"op-pill " +
      (sample.healthy ? status.cloudSignal === "live" ? "active" : "" : "warn")}>{sample.label}</span></div>
    <strong>{numeric(sample.angle, "°", 2)}</strong>
    <span>{sample.field} · {sample.raw ?? "—"} counts</span>
    <small>Sample age at source: {numeric(sample.age, " ms")}</small>
    {history && <small>Since boot: {history.weak} weak · {history.strong} strong · {history.missing} missing · {history.busErrors} bus errors
      {history.lastWeakRaw >= 0 && " · last weak at " + history.lastWeakRaw + " counts"}</small>}
  </section>;
}

export default function StatusGrid({ status, speed }) {
  const [expanded, setExpanded] = useState(false);
  const [title, detail, tone] = operationSummary(status);
  const last = status.updatedAt > 0;
  const delayed = status.cloudSignal !== "live";
  const protocol = commandBlocker(status);
  const imu = imuIssue(status);
  const items = [
    ["Firmware", firmwareName(status)],
    ["Controller report", status.firmware === V18 ? ageLabel(status.controlUpdatedAt) : "No V18 heartbeat"],
    ["Pose report", ageLabel(status.updatedAt)],
    ["Authority", status.controlOwner || "Unknown"],
    ["Device login reported", status.firmware === V18 ? switchLabel(status.deviceAuthEnabled) : "Not reported"],
    ["Saved arm switch", status.savedArmRequested ? "ON · legacy" : "No ON request"],
    ["ESP32 arm request", status.armEdgePending ? "Pending" : switchLabel(status.armRequested)],
    ["Leg hold / balance", switchLabel(status.standingEnabled) + " / " + switchLabel(status.balancingEnabled)],
    ["Previous stop", (status.lastStopReason || "—").replaceAll("-", " ")],
    ["Wheel pulses · L / R", pair(status.wheelLeftUs, status.wheelRightUs, "µs")],
    ["Leg pulses · L / R", pair(status.legLeftUs, status.legRightUs, "µs")],
    ["Pose / control boot", (status.poseBootId ?? "—") + " / " + (status.controlBootId ?? "—")],
    ["Controller state", status.state || "—"],
    ["Pitch / roll", numeric(status.tilt, "°", 2) + " / " + numeric(status.roll, "°", 2)],
    ["IMU sample", typeof status.imuSampleHealthy !== "boolean" ? "Unknown" : status.imuSampleHealthy ? "OK" : "Invalid"],
    ["IMU errors", numeric(status.imuErrors)],
    ["IMU calibration", status.firmware === V18 && Number.isInteger(status.imuCalibrationSamples) ? status.imuCalibrationSamples + " / 700" : "—"],
    ["Loop rate", numeric(status.measuredControlHz, " Hz", 1)],
    ["IMU to output", numeric(status.imuReadToOutputUs, " µs")],
    ["Tracking error", status.standingEnabled ? numeric(status.legTrackingErrorDeg, "°", 2) : "Hold off"],
    ["Maximum hip speed", numeric(status.legTrackingSpeedDps, "°/s", 1)],
    ["Steady hold", pair(status.legSettledMs, status.legSettleRequiredMs, "ms")],
    ["Pose / control epoch", (status.poseSafetyEpoch ?? "—") + " / " + (status.controlSafetyEpoch ?? "—")],
    ["Hip sensor errors", numeric(status.encoderErrors)],
    ["Relative extension", status.heightCalibrationValid && status.encodersHealthy ? numeric(status.extensionPercent, "%", 1) : "Unavailable"],
    ["Bent / extended saved", switchLabel(status.bentHeightCaptured) + " / " + switchLabel(status.extendedHeightCaptured)],
    ["Drive request limit", numeric(speed, "%")],
    ["Wi-Fi signal", numeric(status.wifiRssi, " dBm")],
    ["Fall cutoff", status.cutoffReported ? numeric(status.fallAngleLimitDeg, "°") : "Unconfirmed"],
    ["Gyro / yaw rate", numeric(status.gyroY, "°/s", 1) + " / " + numeric(status.yawRate, "°/s", 1)],
    ["Acceleration", numeric(status.accelMagnitudeG, " g", 2)],
    ["Wheel authority", numeric(status.wheelAuthorityPercent, "%")],
    ["Predicted pitch", numeric(status.predictedAngle, "°", 2)],
    ["Last command", status.lastCommand || "—"],
  ];

  return <section className="panel telemetry-detail">
    <div className="op-heading">
      <div><span className="op-kicker">{status.demo ? "Offline · simulation" : "Cloud · ESP32"}</span><h2>Controller diagnostics</h2></div>
      <span className={"op-pill " + (delayed ? "warn" : "")}>{!last ? "No report" : delayed ? "Last report only" : "Recent"}</span>
    </div>
    <div className={"readiness " + tone}><div><strong>{title}</strong><p>{detail}</p></div></div>
    {last && <>
      <p className="op-sub">Pose updated {new Date(status.updatedAt).toLocaleString()}. Full controller fields can be older.
        {delayed ? " Historical readings below do not confirm the current state." : ""}</p>
      <div className="hip-reports">{hips.map(side => <HipCard key={side} side={side} status={status} />)}</div>
      {imu && <p className="op-notice">{imu} Keep outputs off for sensor checks.</p>}
      {protocol && <p className="op-sub">{protocol}</p>}
      {!protocol && <div className="block-reasons">
        <p>Hold: {status.holdBlockedReason || "No reported blocker"}</p>
        <p>Stand: {status.standBlockedReason || "No reported blocker"}</p>
        <p>Balance: {status.balanceBlockedReason || "No reported blocker"}</p>
      </div>}
      <dl className="diag-table">
        {items.slice(0, expanded ? items.length : 10).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      <button className="op-button" type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? "Fewer readings" : "All readings"}
      </button>
      {status.actionAck?.message && <p className="op-sub">Last device result: {status.actionAck.message}</p>}
    </>}
    <p className="op-sub">Pulses are output commands, not supply voltage or proof of movement. The two AS5600 sensors measure the hips, not wheel rotation.</p>
  </section>;
}
