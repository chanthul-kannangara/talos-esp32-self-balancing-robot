import {
  ArrowRight,
  ChevronDown,
  Activity,
  Gauge,
  MoveVertical,
  Ruler,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { actionIssue, controlIssue, hipReading, sensorIssue } from "../services/robotHealth";
import { SupportCheck } from "./ControlPanel";

function reportedBend(status, side) {
  const bend = status[side + "BendDeg"];
  if (status.cloudSignal !== "live" || !status.extendedHeightCaptured ||
      status.poseBootId !== status.controlBootId || !hipReading(status, side).healthy ||
      !Number.isFinite(bend)) return null;
  return bend;
}

function initialAngle(angle, limit) {
  return angle === null || !limit ? "" : Math.min(limit, Math.max(0, Math.round(angle * 2) / 2));
}

function formatCommandState(value) {
  return String(value || "idle")
    .replaceAll("_", "-")
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export default function ServoControls({
  legAssist,
  onCommands,
  legSpeed,
  status,
  onHeightCommandApply,
  onLegAssistChange,
  onPostureCalibration,
  onJointCommandApply,
  onStopDisarm,
  supported, setSupported, supportDisabled, configBlock,
}) {
  const [heightDraft, setHeightDraft] = useState(null);
  const jointSection = useRef(null);
  const [busyAction, setBusyAction] = useState("");
  const [result, setResult] = useState(null);
  const [angleDraft, setAngleDraft] = useState(null);
  const [jointSpeed, setJointSpeed] = useState(2);
  const [linked, setLinked] = useState(true);

  const commonIssue = controlIssue(status) || sensorIssue(status) || status.holdBlockedReason;
  const extensionValid = status.cloudSignal === "live" && status.heightCalibrationValid && status.encodersHealthy &&
    Number.isFinite(status.extensionPercent) && status.extensionPercent >= 0 && status.extensionPercent <= 100;
  const heightIssue = actionIssue(status, "height");
  const heightControlReady = supported && !heightIssue && extensionValid;
  const draftPosition = heightDraft?.position ?? (extensionValid ? Math.round(status.extensionPercent) : 0);
  const draftSpeed = heightDraft?.speed ?? Number(legSpeed);
  const speedValid = Number.isFinite(draftSpeed) && draftSpeed >= 0 && draftSpeed <= 100;
  const canStartHold = !status.standingEnabled && !actionIssue(status, "hold-current");
  useEffect(() => {
    setHeightDraft(null);
  }, [status.controlBootId, status.controlSafetyEpoch, status.standingEnabled, status.benchMode,
    status.balancingEnabled, supported, extensionValid]);
  useEffect(() => {
    if (status.benchMode && jointSection.current) jointSection.current.open = true;
  }, [status.benchMode]);
  const jointReady = supported && !actionIssue(status, "joint");
  const leftLimit = Math.max(0, Number(status.leftBendLimitDeg || 0));
  const rightLimit = Math.max(0, Number(status.rightBendLimitDeg || 0));
  const measuredLeft = reportedBend(status, "left");
  const measuredRight = reportedBend(status, "right");
  const leftBend = angleDraft?.left ?? initialAngle(measuredLeft, leftLimit);
  const rightBend = angleDraft?.right ?? initialAngle(measuredRight, rightLimit);
  const anglesAvailable = measuredLeft !== null && measuredRight !== null && leftLimit > 0 && rightLimit > 0;
  const jointDraftValid = angleDraft && anglesAvailable && (!linked || leftBend === rightBend) &&
    Number.isFinite(leftBend) && leftBend >= 0 && leftBend <= leftLimit &&
    Number.isFinite(rightBend) && rightBend >= 0 && rightBend <= rightLimit &&
    Number.isFinite(jointSpeed) && jointSpeed >= 1 && jointSpeed <= 15;
  useEffect(() => {
    setAngleDraft(null);
  }, [status.controlBootId, status.controlSafetyEpoch, status.benchMode, supported, anglesAvailable]);
  const calibrationLocked = !supported || !!actionIssue(status, "capture-bent");

  async function runAction(name, action, successMessage) {
    setBusyAction(name);
    setResult(null);
    try {
      const response = await action();
      setResult({ name, message: response?.message || successMessage });
      return true;
    } catch (actionError) {
      setResult({ name, error: true, message: actionError?.message || "The request could not be sent." });
      return false;
    } finally {
      setBusyAction("");
    }
  }

  function feedbackFor(...names) {
    if (!result || !names.includes(result.name)) return null;
    return <p className={"height-feedback " + (result.error ? "is-error" : "is-success")}
      role={result.error ? "alert" : "status"}>{result.message}</p>;
  }

  function applyHeight() {
    if (!heightControlReady || !heightDraft || !speedValid || busyAction) return;
    runAction(
      "height",
      () => onHeightCommandApply(draftPosition, draftSpeed),
      `Extension request accepted: ${draftPosition}% at ${draftSpeed}% movement speed.`,
    ).then((succeeded) => {
      if (succeeded) setHeightDraft(null);
    });
  }

  function captureEndpoint(action) {
    const endpointName = action === "capture-bent" ? "fully bent" : "fully extended";
    const confirmed = window.confirm(
      `Servo power must be OFF. Is TALOS securely supported at the ${endpointName} endpoint and motionless? This overwrites that endpoint.`,
    );
    if (!confirmed) return;

    runAction(
      action,
      () => onPostureCalibration(action),
      `${endpointName} endpoint saved by the ESP32. Verify both readings.`,
    );
  }

  function enableBenchHold() {
    if (!window.confirm("Support the chassis securely with both wheels clear of the ground. Keep hands and wires clear of the linkages. Enable leg-only hold? Wheels stay OFF.")) return;
    runAction("bench-hold", () => onPostureCalibration("bench-hold"),
      "Leg-only hold requested. Wait for the ESP32 acknowledgement before applying angles.");
  }

  function changeBend(side, value) {
    const next = value === "" ? "" : Number(value);
    setAngleDraft(linked ? { left: next, right: next } : { left: leftBend, right: rightBend, [side]: next });
  }

  return (
    <div className="servo-controls">
      {commonIssue ? <p className="op-notice">{commonIssue}</p> :
        canStartHold && status.heightCalibrationValid && <div className="posture-start">
          <span>Choose Hold current or Stand to unlock extension.</span>
          <button type="button" onClick={onCommands}>Commands <ArrowRight size={15} /></button>
        </div>}
      <SupportCheck checked={supported} onChange={setSupported} disabled={supportDisabled} />
      <div className="height-readout" aria-label="Leg extension">
        <span><Ruler size={15} aria-hidden="true" />Measured extension</span>
        <strong>{extensionValid
          ? status.extensionPercent.toFixed(1) + "%" : status.heightCalibrationValid ? "Unavailable" : "Not calibrated"}</strong>
        <small>{extensionValid ? "Relative to saved hip endpoints" : "Requires two endpoints and valid hip readings"}</small>
      </div>

      <div className="height-readout">
        <span>
          <Gauge size={15} aria-hidden="true" />
          Wheel authority
        </span>
        <strong>{status.cloudSignal === "live" && Number.isFinite(status.wheelAuthorityPercent) ? status.wheelAuthorityPercent.toFixed(0) + "%" : "—"}</strong>
        <small>{status.heightCalibrationValid ? "Height-scheduled controller limits" : "Base limits · height calibration missing"}</small>
      </div>

      <label className="range-control range-control--wide" htmlFor="leg-position">
        <span>Target extension</span>
        <strong>{extensionValid ? draftPosition + "% extended" : "—"}</strong>
      </label>
      <input
        className="native-range native-range--wide"
        id="leg-position"
        type="range"
        min="0"
        max="100"
        step="1"
        value={draftPosition}
        disabled={!heightControlReady || Boolean(busyAction)}
        onChange={event => setHeightDraft({ position: Number(event.target.value), speed: draftSpeed })}
        style={{ "--range-percent": `${draftPosition}%` }}
      />
      <div className="height-endpoints" aria-hidden="true">
        <span>Bent · 0%</span>
        <span>Extended · 100%</span>
      </div>

      <label className="range-control range-control--wide" htmlFor="leg-speed">
        <span>Leg movement speed</span>
        <strong>{speedValid ? draftSpeed + "%" : "—"}</strong>
      </label>
      <input
        className="native-range native-range--wide"
        id="leg-speed"
        type="range"
        min="0"
        max="100"
        step="1"
        value={speedValid ? draftSpeed : 0}
        disabled={!heightControlReady || Boolean(busyAction)}
        onChange={event => setHeightDraft({ position: draftPosition, speed: Number(event.target.value) })}
        style={{ "--range-percent": `${speedValid ? draftSpeed : 0}%` }}
      />

      <button
        className="height-apply-button"
        type="button"
        onClick={applyHeight}
        disabled={!heightControlReady || !heightDraft || !speedValid || Boolean(busyAction)}
      >
        <MoveVertical size={17} aria-hidden="true" />
        {busyAction === "height" ? "Sending height…" : "Apply coordinated height"}
      </button>

      {feedbackFor("height")}
      {!commonIssue && <p className={`height-control-state ${heightControlReady ? "is-ready" : ""}`}>
        {status.balancingEnabled ? "Height changes are locked while balance is on." :
          status.benchMode ? "Leg-only hold is active. Use the angle controls below." :
          !status.heightCalibrationValid ? "Save both endpoints in calibration before changing extension." :
          !extensionValid ? "Waiting for measured extension." :
          !supported ? "Confirm support and clearance first." :
          !status.standingEnabled ? "The slider unlocks when the controller reports a leg hold." :
          heightIssue || (status.heightTrajectoryActive ? "Moving to the requested extension. Check both hips." :
            !speedValid ? "Choose a leg movement speed." : draftSpeed === 0 ? "0% speed pauses height movement." :
            heightDraft ? "Check the target and speed, then apply." : "Adjust extension or speed, then apply. Dragging alone sends no commands.")}
      </p>}

      <details ref={jointSection} className="joint-disclosure">
        <summary className="joint-controls__heading">
          <ChevronDown size={17} aria-hidden="true" />
          <span>Precise leg angles</span>
          <span className="joint-mode-badge">{status.cloudSignal !== "live" ? "State unknown" : status.balancingEnabled ? "Balance on" : status.benchMode ? "Leg-only hold" : "Bench mode off"}</span>
        </summary>
        <div className="joint-controls">
          <p>0° is fully extended. Leg-only hold keeps the wheels off. Targets start from measured angles, rounded to 0.5°.</p>
          {status.standingEnabled && !status.benchMode && <p className="op-notice">Support the robot before using All off to leave normal hold.</p>}
          <div className="joint-actions">
            <button type="button" onClick={enableBenchHold} disabled={calibrationLocked || !!actionIssue(status, "bench-hold") || Boolean(busyAction)}>Enable leg-only hold</button>
            <button type="button" onClick={() => runAction("stop-hold", onStopDisarm, "Stop requested for all four servos.")} disabled={status.preview && !status.demo}>All off</button>
          </div>
          {feedbackFor("bench-hold", "stop-hold")}
          <label className="joint-link"><input type="checkbox" checked={linked} onChange={(event) => {
            setLinked(event.target.checked);
            if (event.target.checked) setAngleDraft(null);
          }} />Move both legs together</label>
          <div className="joint-fields">
            {[["left", "Left", leftBend, leftLimit, measuredLeft], ["right", "Right", rightBend, rightLimit, measuredRight]].map(([side, label, bend, limit, measured]) => (
              <div key={side} className="joint-field">
                <label htmlFor={`${side}-bend`}>{label} bend <span>Max {limit.toFixed(1)}°</span></label>
                <div><input id={`${side}-bend`} type="number" min="0" max={limit} step="0.5" value={bend} placeholder="—" disabled={!jointReady || !anglesAvailable} onChange={(event) => changeBend(side, event.target.value)} /><span>°</span></div>
                <input aria-label={`${label} bend slider`} type="range" min="0" max={limit || 8} step="0.5" value={bend === "" ? 0 : bend} disabled={!jointReady || !anglesAvailable} onChange={(event) => changeBend(side, event.target.value)} />
                <small>Measured {measured === null ? "—" : `${measured.toFixed(1)}°`}</small>
              </div>
            ))}
          </div>
          <label className="joint-speed" htmlFor="joint-speed">Joint speed <span><input id="joint-speed" type="number" min="1" max="15" step="1" value={jointSpeed} disabled={!jointReady || !anglesAvailable} onChange={(event) => setJointSpeed(event.target.value === "" ? "" : Number(event.target.value))} />°/s</span></label>
          {jointReady && !anglesAvailable && <p className="op-notice">Waiting for both measured hip angles and limits.</p>}
          {jointReady && anglesAvailable && angleDraft && !jointDraftValid && <p className="op-notice">Enter both angles within the displayed limits and a joint speed of 1–15°/s.</p>}
          <button className="height-apply-button" type="button" disabled={!jointReady || !jointDraftValid || Boolean(busyAction)} onClick={() => runAction("joint", () => onJointCommandApply(leftBend, rightBend, jointSpeed), "Angle request sent. Check measured angles and device acknowledgement.").then(accepted => { if (accepted) setAngleDraft(null); })}>Apply leg angles</button>
          {feedbackFor("joint")}
          <p className="joint-feedback" role="status">{!status.online ? "Connect TALOS to use joint control." : !status.jointSupported ? "Joint controls need a V18 control report." : status.controlOwner === "serial" ? "USB owns control. Dashboard motion is locked." : !status.extendedHeightCaptured ? "Capture the fully extended reference first." : [formatCommandState(status.jointCommandState), status.jointCommandMessage].filter(Boolean).join(" · ")}</p>
          {status.online && status.encoderMagnetWarning ? <p className="height-feedback is-error" role="alert">{status.encoderHealthMessage} Leg movement remains blocked.</p> : null}
          {!status.heightCalibrationValid ? <small>Range limited to 8° until both mechanical endpoints are calibrated. Do not force a linkage against its stop.</small> : null}
        </div>
      </details>

      {status.assistSupported === true && <label className="assist-toggle" htmlFor="leg-assist">
        <span className="assist-toggle__copy">
          <Activity size={17} aria-hidden="true" />
          <span>
            <strong>Dynamic four-servo assist</strong>
            <small>Bounded recovery crouch plus roll-rate leveling</small>
          </span>
        </span>
        <input
          id="leg-assist"
          type="checkbox"
          checked={legAssist}
          disabled={!!configBlock || !status.online || !status.heightCalibrationValid || status.benchMode}
          onChange={(event) => onLegAssistChange(event.target.checked)}
        />
        <span className="toggle-track" aria-hidden="true"><span /></span>
      </label>}

      <details className="height-calibration">
        <summary><ChevronDown size={17} aria-hidden="true" />Endpoint calibration</summary>
        <p>
          Keep servo power OFF and the chassis supported. Do not force the links. Capture the actual mechanical endpoints.
          The level CAD model puts the extended hip pivot about 235 mm above the floor with 85 mm wheels.
          The former 292 mm estimate is closer to the body top. Commands use extension, not centimetres.
        </p>
        <div className="height-calibration__actions">
          <button
            type="button"
            onClick={() => captureEndpoint("capture-bent")}
            disabled={status.preview || calibrationLocked || Boolean(busyAction)}
          >
            Capture bent
          </button>
          <button
            type="button"
            onClick={() => captureEndpoint("capture-extended")}
            disabled={status.preview || calibrationLocked || Boolean(busyAction)}
          >
            Capture extended
          </button>
        </div>
        <small>
          ESP32: {formatCommandState(status.postureCommandState)} · {status.postureCommandMessage || "No capture requested."}
        </small>
      </details>

      {feedbackFor("capture-bent", "capture-extended")}
    </div>
  );
}
