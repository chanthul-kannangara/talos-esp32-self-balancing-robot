import { useEffect, useState } from "react";

export default function SpeedSlider({ speed, onSpeedChange, disabled }) {
  const [draft, setDraft] = useState(speed);
  useEffect(() => setDraft(speed), [speed, disabled]);
  return <div className="speed-block">
    <div className="setting-title-row">
      <label className="setting-label" htmlFor="wheel-speed">Drive limit</label>
      {draft !== speed && !disabled && <button type="button" aria-label="Apply drive limit" className="speed-apply" onClick={() => onSpeedChange(draft)}>Apply</button>}
      <strong>{draft}<small>%</small></strong>
    </div>
    <input id="wheel-speed" className="wheel-speed-range" type="range" min="0" max="100" step="1"
      disabled={disabled} value={draft} onChange={event => setDraft(Number(event.target.value))}
      style={{ "--speed-percent": draft + "%" }} aria-valuetext={draft + " percent"} />
  </div>;
}
