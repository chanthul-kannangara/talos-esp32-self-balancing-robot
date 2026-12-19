import { useEffect, useMemo, useRef, useState } from "react";
import { Activity, Box, ChartNoAxesColumn, ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from "lucide-react";
import { PoseStage } from "./AttitudePanel";
import TraceReplay from "./TraceReplay";
import study from "../data/commissioningReview.json";
import "../styles/review.css";

const modes = [["sensors", "Leg test", Activity], ["geometry", "CAD explorer", Box], ["trials", "MuJoCo", ChartNoAxesColumn]];
const presets = { leftBendDeg: 30, rightBendDeg: 30, tilt: 0, roll: 0 };
const preview = { online: true, imuSampleHealthy: true, visualLegPoseAvailable: true,
  leftVisualAvailable: true, rightVisualAvailable: true };

function Explorer() {
  const [state, setState] = useState(presets);
  const [geometry, setGeometry] = useState(null);
  const status = { ...preview, ...state, poseTransport: "kinematics" };
  return <section className="trace-replay">
    <div className="panel replay-cad">
      <div className="op-heading"><div><span className="op-kicker">Assem1 · Four-bar linkage</span><h2>CAD explorer</h2></div>
        <span className="op-pill">View only</span></div>
      <PoseStage status={status} onGeometry={setGeometry} />
      <div className="replay-hips">
        {["left", "right"].map(side => {
          const height = geometry?.[side](state[side + "BendDeg"]);
          return <div key={side}><span>{side === "left" ? "Left" : "Right"} pivot</span>
            <b>{height ? height.toFixed(1) + " mm" : "—"}</b><span>Level, wheel on floor</span></div>;
        })}
      </div>
    </div>
    <div className="panel replay-info">
      <div className="op-heading"><div><span className="op-kicker">Virtual pose</span><h2>Explore travel</h2></div>
        <button type="button" className="op-button" onClick={() => setState(presets)}><RotateCcw size={15} />Reset</button></div>
      <div className="lab-sliders">
        {[["leftBendDeg", "Left hip", 0, 50], ["rightBendDeg", "Right hip", 0, 50],
          ["tilt", "Pitch", -25, 25], ["roll", "Roll", -20, 20]].map(([key, label, min, max]) =>
          <label key={key}><span>{label}<b>{state[key]}°</b></span>
            <input type="range" aria-label={label} value={state[key]} min={min} max={max}
              onChange={event => setState({ ...state, [key]: Number(event.target.value) })} />
          </label>)}
      </div>
      <p className="op-sub">The level estimates use the axle and a 42.5 mm tire radius. They ignore body tilt, tire compression and floor contact on the other side.</p>
      <div className="readiness"><div><strong>13 CAD parts · 8 M4 + 2 M3</strong>
        <p>The clips follow their links. The smaller pins sit at the support retainers. Bolt lengths and the wheels are illustrative. Zero is a geometric reference, not a calibrated end stop.</p>
      </div></div>
    </div>
  </section>;
}

function caseTitle(trial) {
  const launch = trial.fixture ? "Supported" : "Cold";
  const initial = trial.centered ? "model trim" : "level";
  return launch + " · " + initial + (trial.case.startsWith("push") ? " · 1 N push" : "");
}

function PitchPlot({ frames, index }) {
  const plot = useMemo(() => {
    const peak = Math.max(10, ...frames.map(frame => Math.abs(frame[1])));
    return { peak, path: frames.map((frame, position) =>
      (position ? "L" : "M") + position * 576 / (frames.length - 1) + "," + (57 - 48 * frame[1] / peak)).join(" ") };
  }, [frames]);
  const cursor = index * 576 / (frames.length - 1);
  return <div className="pitch-plot">
    <div><span>Body pitch</span><b>{frames[index][1].toFixed(2)}°</b></div>
    <svg viewBox="-4 0 584 114" role="img" aria-label="Simulated body pitch from start to end of selected trial">
      <path d="M0 57H576" stroke="var(--border-strong)" strokeDasharray="5 4" />
      <path d={plot.path} fill="none" stroke="var(--trace-left)" strokeWidth="2" />
      <path d={"M" + cursor + " 0V114"} stroke="var(--text-secondary)" strokeWidth="1.5" />
      <circle cx={cursor} cy={57 - 48 * frames[index][1] / plot.peak} r="4" fill="var(--accent)" />
    </svg>
    <div><small>0 s</small><small>Scale ±{plot.peak.toFixed(1)}°</small><small>{frames.at(-1)[0].toFixed(2)} s</small></div>
  </div>;
}

function TrialComparison() {
  return <details className="lab-details">
    <summary>All {study.batches.reduce((count, batch) => count + batch.cases, 0)} evaluation runs</summary>
    <table><thead><tr><th>Policy / start</th><th>Released</th><th>Held 10 s</th><th>Strict</th></tr></thead>
      <tbody>{study.batches.map((batch, index) =>
        <tr key={index}><td><strong>{{ prior: "Earlier", initial: "Baseline", fit: "Tuned" }[batch.controller]}</strong>
          <small>{caseTitle({ ...batch, case: "" })}</small></td>
          <td>{batch.released}</td><td>{batch.survived}</td><td>{batch.strict}/{batch.cases}</td></tr>)}</tbody>
    </table>
    <p>Each row uses 24 matched cases: 7 starting angles, 10 randomized models, 3 height targets, 2 pushes and 2 lag increases. Level and trim are the centers of the starting-angle sets.</p>
    <p>Strict passes require 10 s upright, final-half RMS error ≤5° from the original geometric pitch reference, hips ≤3°, base speed ≤0.1 m/s, and no more than 1° beyond the simulated hip limits. Unreleased cases count as failures.</p>
    <p>Supported trials taper vertical support over 1.4 s and use a virtual pitch fixture until 1.2 s of steady tracking. All support is removed at replay start. The {study.center.toFixed(2)}° trim comes from assumed mass distribution, not a hardware setting.</p>
    <p>MuJoCo {study.mujoco} · 2 kg assumed · 50 Hz actuator model · {study.training_steps.toLocaleString("en")} training steps after release. No real motor response, electrical limits, backlash or printed-joint friction measurements.</p>
  </details>;
}

function Simulation() {
  const [trialIndex, setTrialIndex] = useState(0);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [geometry, setGeometry] = useState(null);
  const trial = study.replays[trialIndex];
  const { frames } = trial;
  const end = frames.length - 1;
  const [seconds, tilt, roll, left, right, displacement, wheel] = frames[index];
  const status = { ...preview, poseTransport: "simulation", tilt, roll,
    leftBendDeg: geometry ? left - geometry.leftZeroDeg : null,
    rightBendDeg: geometry ? right - geometry.rightZeroDeg : null };
  function seek(value) { setPlaying(false); setIndex(value); }
  useEffect(() => {
    if (!playing) return;
    const start = performance.now() - index * 20;
    let request;
    const animate = now => {
      const position = Math.min(end, Math.max(0, Math.floor((now - start) / 20)));
      setIndex(position);
      if (position === end) setPlaying(false);
      else request = requestAnimationFrame(animate);
    };
    const visibility = () => { if (document.hidden) setPlaying(false); };
    document.addEventListener("visibilitychange", visibility);
    request = requestAnimationFrame(animate);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      cancelAnimationFrame(request);
    };
  }, [playing, end]);

  return <section className="trace-replay">
    <div className="panel replay-cad">
      <div className="op-heading"><div><span className="op-kicker">Tuned policy · simulation</span><h2>Balance replay</h2></div>
        <span className={"op-pill " + (trial.outcome === "fell" ? "warn" : "active")}>
          {trial.outcome === "fell" ? "Fell" : "Held 10 s"}</span></div>
      <select className="trial-picker" aria-label="Simulated trial" value={trialIndex}
        onChange={event => { seek(0); setTrialIndex(Number(event.target.value)); }}>
        {study.replays.map((item, order) => <option key={order} value={order}>{caseTitle(item)}</option>)}
      </select>
      <PoseStage status={status} onGeometry={setGeometry} />
      <div className="play-caption"><b>{seconds.toFixed(2)} / {frames[end][0].toFixed(2)} s</b>
        <span>{trial.case.startsWith("push") ? "1 N at 2 s for 0.1 s" : "No external push"}</span></div>
      <div className="trace-controls">
        <button type="button" aria-label={playing ? "Pause trial" : "Play trial"} onClick={() => {
          if (index === end) setIndex(0);
          setPlaying(!playing);
        }}>{playing ? <Pause size={16} /> : <Play size={16} />}</button>
        <button type="button" aria-label="Previous frame" disabled={!index} onClick={() => seek(index - 1)}><ChevronLeft size={18} /></button>
        <input type="range" aria-label="Simulation time" min="0" max={end} value={index}
          aria-valuetext={seconds.toFixed(2) + " seconds"} onChange={event => seek(Number(event.target.value))} />
        <button type="button" aria-label="Next frame" disabled={index === end} onClick={() => seek(index + 1)}><ChevronRight size={18} /></button>
      </div>
      <p className="op-sub">Body-centered replay of simulated attitude and hip angles. Travel and wheel commands are shown as numbers, not wheel rotation. This is not a live robot.</p>
    </div>
    <div className="panel replay-info">
      <div className="op-heading"><div><span className="op-kicker">Simulation only</span><h2>Trial results</h2></div></div>
      <PitchPlot frames={frames} index={index} />
      <div className="replay-hips">
        <div><span>Base position</span><b>{(displacement * 100).toFixed(1)} cm</b></div>
        <div><span>Wheel request</span><b>{Math.round(wheel * 100)}%</b></div>
      </div>
      <div className="readiness warn"><div><strong>Not ready for hardware</strong>
        <p>With support and modeled trim, the new baseline passed 18/24; tuning passed 17/24. The tuned policy passed 0/24 from an unsupported level start. Both high-lag cases failed to settle on the fixture.</p>
      </div></div>
      <TrialComparison />
    </div>
  </section>;
}

export default function ReviewLab({ focusOnLoad = false, initialMode = "sensors" }) {
  const [mode, setMode] = useState(initialMode);
  const root = useRef(null);
  useEffect(() => {
    if (focusOnLoad) {
      root.current?.scrollIntoView({ block: "start" });
      root.current?.focus({ preventScroll: true });
    }
  }, [focusOnLoad]);
  return <div className="review-lab" ref={root} tabIndex={-1}>
    <div className="lab-nav" role="group" aria-label="Offline tools">
      {modes.map(([id, label, Icon]) => <button type="button" key={id} aria-pressed={mode === id} onClick={() => setMode(id)}>
        <Icon size={16} aria-hidden="true" />{label}</button>)}
    </div>
    {mode === "sensors" ? <TraceReplay /> : mode === "geometry" ? <Explorer /> : <Simulation />}
  </div>;
}
