import { Download, RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";
import { angleChanges, appendPose, csvTrace, historyLimit } from "../services/poseHistory";
import { hips } from "../services/robotHealth";

export function useHipHistory(status) {
  const [history, setHistory] = useState([]);
  useEffect(() => {
    setHistory(points => appendPose(points, status));
  }, [status]);
  return { history, clear: () => setHistory([]) };
}

export function SignalPlot({ samples, selected = -1 }) {
  const series = hips.map(side => angleChanges(samples, side));
  const extent = Math.max(1, ...series.flat().filter(Number.isFinite).map(Math.abs));
  const scale = Math.ceil(extent * 10) / 10;
  const xAt = index => 12 + 576 * index / Math.max(samples.length - 1, 1);
  const yAt = delta => 73 - delta * 60 / scale;
  return <div className="signal-chart">
    <div className="plot-scale"><span>+{scale}°</span><span>0°</span><span>−{scale}°</span></div>
    <svg viewBox="0 0 600 146" preserveAspectRatio="none" role="img" aria-label="Change in raw hip angles by sample, in degrees. Amber markers indicate field warnings.">
      {[13, 43, 73, 103, 133].map(row => <path key={row} d={"M0," + row + "h600"} stroke="var(--border)" strokeDasharray={row === 73 ? undefined : "4 5"} />)}
      {selected >= 0 && <path d={"M" + xAt(selected) + " 0v146"} stroke="var(--text-tertiary)" strokeDasharray="3 3" />}
      {series.map((values, sideIndex) => <g key={sideIndex} className={"trace-" + hips[sideIndex]}>
        <path d={values.map((value, index) => value === null ? "" :
          ((index && values[index - 1] !== null) ? "L" : "M") + xAt(index) + "," + yAt(value)).join(" ")}
          stroke="currentColor" strokeWidth="2.5" fill="none" vectorEffect="non-scaling-stroke" />
        {values.map((value, index) => value !== null && (samples.length < 40 || index === samples.length - 1 ||
          !samples[index][hips[sideIndex]].healthy) &&
          <circle key={index} cx={xAt(index)} cy={yAt(value)} r={selected === index ? 6 : samples.length < 40 ? 4 : 2.4}
            fill={samples[index][hips[sideIndex]].healthy ? "currentColor" : "var(--field-warning)"}
            stroke="currentColor" strokeWidth="1"><title>{hips[sideIndex]} {value.toFixed(2)}° · {samples[index][hips[sideIndex]].label}</title></circle>)}
      </g>)}
    </svg>
    {!samples.length && <div className="empty-trace">Waiting for fresh hip samples</div>}
  </div>;
}

export function PlotKey() {
  return <div className="plot-key"><span className="trace-left">Left hip</span><span className="trace-right">Right hip</span>
    <span className="trace-warning">Field warning</span></div>;
}

function downloadTrace(samples) {
  const href = URL.createObjectURL(new Blob([csvTrace(samples)], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = href;
  const latest = samples.at(-1);
  link.download = `talos-${latest.source}-${latest.time}.csv`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(href), 1000);
}

export default function HipHistory({ history, clear, status }) {
  const latest = history.at(-1);
  return <section className="panel trace-panel">
    <div className="op-heading"><div><span className="op-kicker">{status.demo ? "Demo · simulated hips" : "AS5600 · this browser"}</span><h2>Hip angle change</h2></div>
      <div className="trace-actions">
        <button type="button" className="op-button" disabled={!latest} onClick={clear} aria-label="Clear local chart"><RotateCcw size={15} /></button>
        <button type="button" className="op-button" disabled={!latest} onClick={() => downloadTrace(history)}><Download size={15} />CSV</button>
      </div>
    </div>
    <PlotKey />
    <SignalPlot samples={history} />
    <div className="trace-caption"><span>{latest?.source.toUpperCase() || "Pose"} · {history.length} / {historyLimit} samples</span>
      <span>{status.online && latest?.source === status.poseTransport ? "Collecting" : "Paused"}</span>
    </div>
    <p className="op-sub">Raw change by sample, not calibrated bend. Gaps restart at zero. Boot or source changes start a new trace. CSV includes timing and output commands, not network details.</p>
  </section>;
}
