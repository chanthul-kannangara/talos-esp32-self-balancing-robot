import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronDown, CircleStop,
  MoveVertical, ScanLine, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { actionIssue, operationSummary, pendingArm } from "../services/robotHealth";
import SpeedSlider from "./SpeedSlider";
import ModeSelector from "./ModeSelector";

const directions = [
  ["forward", "Forward", ArrowUp], ["left", "Left", ArrowLeft], ["stop", "Stop drive", CircleStop],
  ["right", "Right", ArrowRight], ["backward", "Backward", ArrowDown],
];

export function SupportCheck({ checked, onChange, disabled }) {
  return <label className="op-check">
    <input type="checkbox" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
    <span>Robot supported, wheels clear, hands clear</span>
  </label>;
}

function commandNotice(status, live, holdIssue, standIssue, balanceIssue, settling) {
  const [title, detail, tone] = operationSummary(status);
  if (pendingArm(status)) return "Previous Balance request. Use All off to clear it.";
  if (!live) return status.connectionError || "Unknown motor state. Waiting for a live report.";
  if (tone === "warn") return detail;
  if (status.commandPending) return "";
  if (status.benchMode) return "Leg-only hold. Wheels off.";
  if (status.balancingEnabled) return "";
  if (holdIssue) return detail || title;
  if (!status.standingEnabled && standIssue) return standIssue;
  if (status.heightTrajectoryActive) return "Moving legs…";
  if (settling && status.balanceBlockedReason === "") return "";
  if (status.standingEnabled && balanceIssue) return balanceIssue;
  return "";
}

export default function ControlPanel({ status, feedback, supported, setSupported, supportDisabled,
  onCommand, onTelemetry, onPosture, speed, onSpeedChange, mode, onModeChange, configBlock }) {
  const [error, setError] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  useEffect(() => { setError(""); }, [feedback]);
  const live = status.online && status.cloudSignal === "live";
  const locked = !supported || status.commandPending;
  const holdIssue = actionIssue(status, "hold-current");
  const standIssue = actionIssue(status, "stand");
  const balanceIssue = actionIssue(status, "balance");
  const driveIssue = actionIssue(status, "forward");
  const holding = live && status.standingEnabled;
  const balancing = live && status.balancingEnabled;
  const settling = holding && !balancing && !status.benchMode && !status.legsSettled &&
    status.legSettleRequiredMs === 1200 && Number.isFinite(status.legSettledMs);
  const notice = commandNotice(status, live, holdIssue, standIssue, balanceIssue, settling);
  const postureLink = status.benchMode || (!holdIssue && status.heightCalibrationValid !== true);
  const zeroLimit = Number(speed) === 0 || (live && status.speedPercent === 0);
  const driveHelp = !live ? "" : mode !== "manual" ? "Manual drive is off." :
    zeroLimit ? "Drive limit is 0%." : !balancing ? "Balance required" :
    driveIssue || (!supported ? "Confirm support again." : "1 second per tap");
  async function run(task) {
    setError("");
    try { await task(); }
    catch (failure) { if (failure.name !== "AbortError") setError(failure.message || "Request failed."); }
  }

  return <div className="operator-column">
    <section id="motion-control" tabIndex={-1} className="panel motion-card" aria-labelledby="motion-heading">
      <div className="op-heading">
        <h2 id="motion-heading">Commands</h2>
        <button type="button" className="monitor-jump" onClick={() => {
          const monitor = document.getElementById("robot-monitor");
          monitor.focus({ preventScroll: true });
          monitor.scrollIntoView({ block: "start" });
        }}>3D view<ArrowDown size={14} aria-hidden="true" /></button>
      </div>
      {notice && <div className={"command-notice" + (supportDisabled || !live ? " warn" : "")}>
        <span id="command-guide" role="status">{notice}</span>
        {postureLink ? <button type="button" onClick={onPosture}>Posture<ArrowRight size={15} /></button>
          : (supportDisabled || !live) && <button type="button" onClick={onTelemetry}>Diagnostics<ArrowRight size={15} /></button>}
      </div>}
      <SupportCheck checked={supported} onChange={setSupported} disabled={supportDisabled} />
      <div className="motion-actions" role="group" aria-label="Leg and balance commands" aria-describedby={notice ? "command-guide" : undefined}>
        <button type="button" disabled={locked || !!holdIssue || holding} title={holdIssue || "Hold both measured hip angles"}
          onClick={() => run(() => onCommand("hold-current"))}><ScanLine size={17} />Hold current</button>
        <button type="button" disabled={locked || !!standIssue} title={standIssue || "Move to 90% calibrated extension"}
          onClick={() => run(() => onCommand("stand"))}><MoveVertical size={17} />Stand · 90%</button>
        <button className="op-primary" type="button" disabled={locked || !!balanceIssue} title={balanceIssue || "Request local balance"}
          onClick={() => run(() => onCommand("balance"))}><ShieldCheck size={17} />{balancing ? "Balancing" : "Balance on"}</button>
      </div>
      {settling && <div className="settle-progress">
        <span>Steady hold</span>
        <progress aria-label="Continuous leg settling" value={status.legSettledMs} max={1200} />
        <b>{(status.legSettledMs / 1000).toFixed(2)} / 1.20 s</b>
      </div>}
      <p className={"request-feedback" + (error ? " is-error" : "")} role="status">{error || feedback}</p>
    </section>

    <section className="panel drive-card" aria-labelledby="drive-heading">
      <div className="op-heading">
        <h2 id="drive-heading">Drive</h2>
        <button className="drive-config" type="button" aria-controls="drive-settings" aria-expanded={settingsOpen}
          aria-label="Drive settings" onClick={() => setSettingsOpen(!settingsOpen)}>
          {mode === "manual" ? "Manual" : "Balance only"} · {speed}% <ChevronDown size={16} />
        </button>
      </div>
      <div className="drive-settings" id="drive-settings" hidden={!settingsOpen}>
        <SpeedSlider speed={speed} disabled={!!configBlock} onSpeedChange={value => run(() => onSpeedChange(value))} />
        <ModeSelector mode={mode} disabled={!!configBlock} onModeChange={value => run(() => onModeChange(value))} />
        {configBlock && <small>{configBlock}</small>}
      </div>
      <div className="drive-pad" role="group" aria-label="One-second drive pulses" aria-describedby="drive-help">
        {directions.map(([command, label, Direction]) => {
          const stop = command === "stop";
          const issue = actionIssue(status, command);
          return <button key={command} type="button" aria-label={label} className={"pad-" + command}
            title={issue || (stop ? "Stop drive only. Balance remains on." : locked || zeroLimit ? driveHelp : label + " for one second")}
            disabled={!!issue || (!stop && (locked || zeroLimit))} onClick={() => run(() => onCommand(command))}>
            <Direction size={21} /><small>{command === "backward" ? "Back" : label}</small>
          </button>;
        })}
      </div>
      <div className="drive-caption">
        <span id="drive-help">{driveHelp}</span>
        {balancing && <span className="drive-report">Last drive: <b className="op-pill">{status.lastCommand || "None"}</b></span>}
      </div>
    </section>
  </div>;
}
