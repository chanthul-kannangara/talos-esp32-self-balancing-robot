import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { hipReading, hips } from "../services/robotHealth";
import PoseFeedControls from "./PoseFeedControls";
import { PoseStage } from "./AttitudePanel";

function degrees(value) {
  return Number.isFinite(value) ? value.toFixed(1) + "°" : "—";
}

export default function RobotPosePanel({ status, active, poseFeed, controller = status }) {
  const [geometry, setGeometry] = useState(null);
  const levelHeight = side => {
    const estimate = status.visualLegPoseTrusted && geometry?.[side](status[side + "BendDeg"]);
    return Number.isFinite(estimate) ? estimate.toFixed(0) + " mm" : "—";
  };
  const calibrated = status.extendedHeightCaptured === true;
  const sameSession = Number.isInteger(status.poseBootId) && controller.poseBootId === status.poseBootId &&
    controller.controlBootId === status.poseBootId && controller.poseSafetyEpoch === controller.controlSafetyEpoch;
  const targetsAvailable = sameSession && status.online && calibrated && controller.cloudSignal === "live" &&
    controller.extendedHeightCaptured === true && controller.jointSupported === true;
  const available = status.online && status.visualLegPoseAvailable;
  const diagnostic = available && status.visualLegPoseDiagnostic;
  return <section className="panel pose-panel" aria-labelledby="pose-heading">
    <div className="panel-heading"><div><span className="section-kicker">Encoder / 3D pose</span><h2 id="pose-heading">Hip tracking</h2><p className="panel-sub">Independent encoder feedback, calculated on this device.</p></div></div>
    {poseFeed ? <PoseFeedControls feed={poseFeed} /> : null}
    <PoseStage active={active} status={status} subscribe={poseFeed?.subscribe} onGeometry={setGeometry} />
    <div className="pose-readouts">
      {hips.map(side => {
        const sample = hipReading(status, side);
        const label = diagnostic ? "preview (untrusted)" : status.demo ? "simulated bend" : "measured bend";
        return <div key={side}>
          <span>{side === "left" ? "Left" : "Right"} {label}</span>
          <strong>{available && status[side + "VisualAvailable"] ? degrees(status[side + "BendDeg"]) : "—"}</strong>
          <small>{status.poseTransport === "usb" ? "Cloud target" : "Target"} {targetsAvailable ? degrees(controller[side + "BendTargetDeg"]) : "—"}</small>
          <small>Raw {status.online ? degrees(sample.angle) : "—"}</small>
          <small>CAD pivot · {levelHeight(side)}</small>
        </div>;
      })}
    </div>
    <p className="pose-source-note">{status.demo ? "Offline demo. Both hip readings are simulated; no commands leave this page." : !status.online ? "Stale / offline: reference or held pose. Reconnect to receive new measurements." : diagnostic ? "Untrusted preview only: raw encoder changes move each leg independently. Weak magnetic fields or missing controller references prevent accuracy claims and powered joint tests." : !status.encodersHealthy ? "Encoder warning: powered joint control remains blocked. Use the optional diagnostic preview to inspect manual changes with servo power OFF." : !calibrated ? "Live IMU attitude. Set a visual extended reference for manual preview, or commission the controller reference after correcting the magnets." : "Measured left/right hip bend and IMU attitude. Display interpolation never commands the robot."}</p>
    <p className="pose-geometry-note">CAD pivot height assumes a level body and wheel contact. It is not ground clearance. 13 CAD parts · 8 M4 and 2 M3 modeled heads · 85 mm tires. Check pivot alignment and straight-leg registration against the build. The hip sensors cannot measure wheel spin.</p>
    <div className="guide-footnote"><ShieldCheck size={16} aria-hidden="true" /><span>Keep the chassis securely supported during angle tests.</span></div>
  </section>;
}
