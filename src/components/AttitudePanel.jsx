import { Activity, ArrowUp, Box, ChevronDown, Radio } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import PoseFeedControls from "./PoseFeedControls";
import { poseReadout } from "../services/poseSignal";
import { hipReading, hips, imuIssue } from "../services/robotHealth";

const RobotPoseModel = lazy(() => import("./RobotPoseModel"));

export function PoseStage({ status, active = true, subscribe, onGeometry, replay = false }) {
  const [view, setView] = useState("iso");
  const { delayed, pitch, roll } = poseReadout(status);
  return <div className="pose-stage">
    <div className="view-picker" style={{ "--selected": ["iso", "front", "side"].indexOf(view) }} role="group" aria-label="CAD view">
      {[["iso", "3D"], ["front", "Front"], ["side", "Side"]].map(([id, label]) =>
        <button type="button" key={id} aria-pressed={view === id} onClick={() => setView(id)}>{label}</button>)}
    </div>
    {!replay && <div className="pose-angles">
      <Angle label={delayed ? "Last reported tilt" : "Pitch"} value={pitch} />
      <Angle label={delayed ? "Last roll" : "Roll"} value={roll} />
    </div>}
    {active && <Suspense fallback={<div className="pose-placeholder" role="status">Loading CAD…</div>}>
      <RobotPoseModel status={status} compact view={view} subscribe={subscribe} onGeometry={onGeometry} />
    </Suspense>}
    <span className="cad-note"><Box size={13} aria-hidden="true" />Assem1 · 85 mm</span>
  </div>;
}

function Angle({ label, value }) {
  return <div><small>{label}</small><strong>{value === null ? "—" : (Math.abs(value) < 0.05 ? 0 : value).toFixed(1)}<small>°</small></strong></div>;
}

export function SensorStrip({ status }) {
  const issue = imuIssue(status);
  return <div className="sensor-strip" aria-label="Pose sensors">
    <Sensor label="MPU6050" active={status.online} warning={issue} detail={status.state === "sensor-fault" ?
      "Fault latched" : issue ? "Check IMU" : "Sample OK"} value={status.imuSampleHealthy === true && Number.isFinite(status.gyroY) ? status.gyroY.toFixed(1) + " °/s" : "—"} />
    {hips.map(side => {
      const sample = hipReading(status, side);
      return <Sensor key={side} active={status.online} label={side === "left" ? "Left hip" : "Right hip"}
        detail={sample.label} warning={sample.issue}
        value={sample.readable ? sample.angle.toFixed(1) + "°" : sample.field} />;
    })}
  </div>;
}

function Sensor({ active, label, warning, detail, value }) {
  return <div className={"sensor-cell " + (!active ? "is-idle" : warning ? "is-warning" : "is-good")}>
    <span>{label}</span><strong>{active ? value : "—"}</strong>
    <small>{active ? detail : "No live data"}</small>
  </div>;
}

export default function AttitudePanel({ status: controllerStatus, poseFeed, active = true, onTelemetry }) {
  const status = poseFeed?.status || controllerStatus;
  const { delayed, latched, label } = poseReadout(status);
  const hasRate = status.online && status.measuredControlHz > 0;
  const extension = status.online && status.heightCalibrationValid && status.encodersHealthy && Number.isFinite(status.extensionPercent);
  const usb = status.poseTransport === "usb";
  return <section id="robot-monitor" className="panel monitor" tabIndex={-1} aria-labelledby="attitude-heading">
    <div className="monitor-main">
      <div className="op-heading">
        <h2 id="attitude-heading">Balance monitor</h2>
        <span className={"op-pill " + (latched || delayed || (status.online && imuIssue(status)) ? "warn" : status.online ? "active" : "")}>
          <Radio size={14} aria-hidden="true" />{usb && status.online ? "USB · " + label : label}
        </span>
      </div>
      {delayed && <p className="op-notice">Delayed cloud pose. Last angles shown; animation paused.</p>}
      {latched && <p className="op-notice">{imuIssue(status)}</p>}
      <PoseStage status={status} active={active} subscribe={poseFeed?.subscribe} />
    </div>
    <div className="monitor-readings">
      <button type="button" className="motion-jump" onClick={() => {
        const section = document.getElementById("motion-control");
        section.focus({ preventScroll: true });
        section.scrollIntoView({ block: "start" });
      }}>
        <ArrowUp size={17} aria-hidden="true" />
        <span>Back to commands</span>
      </button>
      <details className="sensor-details">
        <summary>Sensor readings <ChevronDown size={16} aria-hidden="true" /></summary>
        <div className="op-metrics">
          <Metric label="Control loop" value={hasRate ? Math.round(status.measuredControlHz) + " Hz" : "—"} />
          <Metric label="PID output" value={status.online && Number.isFinite(status.pidOutput) ? Math.round(status.pidOutput) + " µs" : "—"} />
          <Metric label="Extension" value={extension ? status.extensionPercent.toFixed(0) + "%" : "—"} />
        </div>
        <SensorStrip status={status} />
        {onTelemetry && <button className="diagnostic-link" type="button" onClick={onTelemetry}><Activity size={14} />Diagnostics</button>}
      </details>
      {poseFeed && <PoseFeedControls feed={poseFeed} />}
    </div>
  </section>;
}

function Metric({ label, value }) {
  return <div><span>{label}<strong>{value}</strong></span></div>;
}
