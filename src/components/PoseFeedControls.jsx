import { Cable, Radio } from "lucide-react";
import { ageLabel } from "../services/robotHealth";

export default function PoseFeedControls({ feed }) {
  const usb = feed.phase === "usb";
  if (feed.status.preview) return null;
  return <div className="feed-tools">
    <div className="feed-row">
      {usb ? <Cable size={16} /> : <Radio size={16} />}
      <span><b>{usb ? "USB pose" : "Cloud pose"}</b>
        <small>{usb ? (feed.sampleRate ? Math.round(feed.sampleRate) + " Hz" : "Waiting") +
          (feed.frameAgeMs !== null ? " · " + Math.round(feed.frameAgeMs) + " ms old" : "") :
          ageLabel(feed.status.updatedAt)}</small>
      </span>
      <button type="button" className="op-button" onClick={usb ? feed.disconnect : feed.connect}
        disabled={!feed.usbSupported || feed.phase === "connecting"}>
        {usb ? "Disconnect" : feed.phase === "connecting" ? "Connecting…" : "Connect USB"}
      </button>
    </div>
    {feed.error && <p role="status" className="op-notice">{feed.error}</p>}
    <details className="pose-setup">
      <summary>Pose source &amp; leg reference</summary>
      <p>USB is view-only. This device calculates and draws the pose. The ESP32 runs the control loop. Hip angles are not wheel speeds.</p>
      {!feed.usbSupported && <p>USB requires a secure, supported desktop browser. It is off in a preview.</p>}
      <p>{feed.status.extendedHeightCaptured ? "The ESP32 has an extended reference." :
        "Absolute bend needs a straight-leg reference. You can mark one here for an uncalibrated drawing only."} Missing or stale inputs hold the last pose.</p>
      {!feed.status.extendedHeightCaptured && <button type="button" className="op-button" onClick={feed.captureReference} disabled={!feed.referenceReady}>
        Mark extended for preview
      </button>}
      {feed.hasLocalReference && <button type="button" className="op-button" onClick={feed.clearReference}>Clear local reference</button>}
      <label className="op-check"><input type="checkbox" checked={feed.diagnostic} onChange={event => feed.setDiagnostic(event.target.checked)}
        disabled={!feed.hasLocalReference && !feed.status.extendedHeightCaptured && !feed.diagnostic} />Preview untrusted angles</label>
      <small>Diagnostic only. Requires detected magnets. Local references clear after reboot and never authorize motion.</small>
    </details>
  </div>;
}
