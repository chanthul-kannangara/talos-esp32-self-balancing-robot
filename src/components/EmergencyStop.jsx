import { OctagonAlert, Power } from "lucide-react";

export default function EmergencyStop({ active, feedback, onDisarm, preview, pending }) {
  const request = async () => {
    try { await onDisarm(); } catch {}
  };
  return <section className={"cutoff" + (active ? " is-active" : "")} aria-label="Emergency stop">
    <OctagonAlert size={18} aria-hidden="true" />
    <div>
      <b>{preview ? "Offline preview" : active ? "ESP32 stop active" : "Emergency stop"}</b>
      <span>{preview ? "Controls disconnected" : "Cloud stops can lag. Support the body and cut servo power for an immediate stop."}</span>
      {feedback && <small role="status">{feedback}</small>}
    </div>
    <button type="button" onClick={request} disabled={preview} title="Request neutral outputs for all four servos">
      <Power size={17} aria-hidden="true" />{pending ? "Retry off" : "All off"}
    </button>
  </section>;
}
