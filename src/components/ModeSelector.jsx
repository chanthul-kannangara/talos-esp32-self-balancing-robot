export default function ModeSelector({ mode, onModeChange, disabled }) {
  return <div className="op-modes" style={{ "--selected": mode === "balance-only" ? 1 : 0 }} role="group" aria-label="Drive mode">
    {[["manual", "Manual drive"], ["balance-only", "Balance only"]].map(([value, label]) =>
      <button type="button" aria-pressed={mode === value} key={value} disabled={disabled}
        onClick={() => onModeChange(value)}>{label}</button>)}
  </div>;
}
