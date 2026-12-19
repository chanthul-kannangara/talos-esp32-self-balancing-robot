import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { PoseStage } from "./AttitudePanel";
import { PlotKey, SignalPlot } from "./HipHistory";
import { hips } from "../services/robotHealth";
import { wrapDegrees } from "../services/poseTelemetry";

const samples = [
  ["08:00:25", "Legs extended", 3662, 637, 0x33, 0x33],
  ["08:10:13", "Left bent", 3616, 642, 0x27, 0x33],
  ["08:10:26", "Left held", 3616, 643, 0x27, 0x33],
  ["08:11:38", "Both bent", 3626, 580, 0x27, 0x27],
  ["08:11:51", "Both held", 3630, 582, 0x27, 0x27],
  ["08:12:46", "Right straightened", 3631, 625, 0x27, 0x37],
  ["08:13:01", "Right held straight", 3638, 625, 0x27, 0x37],
].map(([time, label, left, right, fieldLeft, fieldRight]) => {
  function read(raw, field) {
    const healthy = (field & 0x38) === 0x20;
    return { angle: raw * 360 / 4096, raw, field: "0x" + field.toString(16), healthy,
      label: healthy ? "Field OK" : "Weak field" };
  }
  return { time, label, left: read(left, fieldLeft), right: read(right, fieldRight) };
});

export default function TraceReplay() {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const point = samples[index];
  const end = index === samples.length - 1;
  const bend = side => wrapDegrees(samples[0][side].angle - point[side].angle);
  const pose = {
    online: true, poseTransport: "replay", visualLegPoseDiagnostic: true,
    visualLegPoseAvailable: true, leftVisualAvailable: true, rightVisualAvailable: true,
    leftBendDeg: bend("left"), rightBendDeg: bend("right"),
  };
  function seek(next) {
    setPlaying(false);
    setIndex(next);
  }
  useEffect(() => {
    if (!playing || end) return;
    const timer = window.setTimeout(() => {
      setIndex(index + 1);
      if (index + 1 === samples.length - 1) setPlaying(false);
    }, 1600);
    return () => clearTimeout(timer);
  }, [playing, index, end]);

  return <section className="trace-replay" aria-label="Recorded sensor review">
    <div className="panel replay-cad">
      <div className="op-heading"><div><span className="op-kicker">28 Nov 2026 · V17</span><h2>Manual leg test</h2></div>
        <span className="op-pill warn">Replay only</span></div>
      <PoseStage status={pose} replay />
      <div className="play-caption"><b>{point.label}</b><span>{point.time} UTC · {index + 1} / {samples.length}</span></div>
      <div className="trace-controls">
        <button type="button" onClick={() => { if (end) setIndex(0); setPlaying(!playing); }} aria-label={playing ? "Pause" : "Play"}>
          {playing ? <Pause size={17} /> : <Play size={17} />}</button>
        <button type="button" disabled={!index} onClick={() => seek(index - 1)} aria-label="Previous sample"><ChevronLeft size={17} /></button>
        <input type="range" min="0" max={samples.length - 1} value={index}
          aria-label="Recorded sample" aria-valuetext={point.label + " " + point.time} onChange={event => seek(Number(event.target.value))} />
        <button type="button" disabled={end} onClick={() => seek(index + 1)} aria-label="Next sample"><ChevronRight size={17} /></button>
      </div>
      <p className="op-sub">Seven snapshots, equally spaced for review. The first sample sets the drawing reference only. Chassis attitude is fixed; the legs show relative encoder change, not verified joint angles.</p>
    </div>
    <div className="panel replay-info">
      <div className="op-heading"><div><span className="op-kicker">Raw readings</span><h2>Hip angle change</h2></div></div>
      <PlotKey /><SignalPlot samples={samples} selected={index} />
      <div className="replay-hips">
        {hips.map(side => <div key={side} className={point[side].healthy ? "good" : "warning"}>
          <span>{side === "left" ? "Left" : "Right"} hip</span>
          <b>{point[side].angle.toFixed(2)}°</b>
          <span>{point[side].raw} counts</span>
          <strong>{point[side].field} · {point[side].label}</strong>
        </div>)}
      </div>
      <p className="op-sub">The raw-angle graph uses the sensor sign. With the current encoder sign convention, a decrease draws more bend.</p>
      <div className="readiness warn">
        <div><strong>Field quality changed with leg position</strong>
          <p>Both hips reported weak fields when extended. Both reported clear fields when bent. The right warning returned when straightened. Check magnet alignment, spacing and mount play across travel before calibration.</p>
        </div>
      </div>
    </div>
  </section>;
}
