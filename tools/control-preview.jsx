import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { FlaskConical, Power } from "lucide-react";
import DashboardWorkspace from "../src/DashboardWorkspace";
import { initialControlState } from "../src/data/mockStatus";
import { actionIssue, controlIssue, outputsNeutral, sensorIssue } from "../src/services/robotHealth";
import { V17, V18 } from "../src/services/controlProtocol.mjs";
import { createVisualPose } from "../src/services/poseTelemetry";
import "../src/styles/global.css";
import "../src/styles/workspace.css";
import "../src/styles/console.css";
import "../src/styles/studio.css";
import "./preview.css";

const scenarios = [
  ["ready", "V18 · Ready"], ["weak", "Weak left hip"], ["imu", "Latched IMU fault"],
  ["legacy", "V17 · Monitor"], ["offline", "No signal"],
];

function idle(left = 32, right = 30) {
  return {
    left, right, leftTarget: left, rightTarget: right, progress: 0, started: 0, duration: 0,
    holding: false, bench: false, balancing: false, drive: "stop", driveEnd: 0,
  };
}

function encoderAngle(angle) {
  const raw = Math.round(angle / 360 * 4096);
  return { raw, degrees: raw * 360 / 4096 };
}

function sample(scenario, state, settings, now) {
  const legacy = scenario === "legacy";
  const online = scenario !== "offline";
  const imuFault = scenario === "imu";
  const weak = scenario === "weak";
  const left = encoderAngle(350 - state.left);
  const right = encoderAngle(86 - state.right);
  const driving = state.drive !== "stop";
  const settled = state.progress >= 1200;
  const moving = state.duration > 0;
  return {
    preview: true, demo: true, online, databaseConnected: online, cloudSignal: online ? "live" : "offline",
    firmware: legacy ? V17 : V18, controlProtocolVersion: legacy ? 1 : 2, controlOwner: "dashboard",
    updatedAt: online ? now : 0, controlUpdatedAt: online && !legacy ? now : 0,
    poseBootId: 42, controlBootId: 42, poseSafetyEpoch: 1, controlSafetyEpoch: 1,
    controlUptimeMs: 16000, legSettleRequiredMs: 1200, legSettledMs: state.progress, legsSettled: settled,
    legTrackingSpeedDps: moving ? 9 : 0, legTrackingErrorDeg: Math.max(Math.abs(state.leftTarget - state.left), Math.abs(state.rightTarget - state.right)),
    heightTrajectoryActive: moving, standingEnabled: state.holding, balancingEnabled: state.balancing,
    state: imuFault ? "sensor-fault" : state.balancing ? "armed" : "disarmed", armRequested: state.balancing,
    emergencyStopActive: false, armEdgePending: false, requestedMode: settings.mode, lastCommand: state.drive,
    tilt: driving ? 2.8 : -1.2, roll: 3.2, gyroY: -0.1, pidOutput: state.balancing ? 6 : 0, speedPercent: settings.speed,
    imuSampleHealthy: true, imuFaultReason: imuFault ? "imu-motion" : "", imuCalibrationSamples: 700,
    measuredControlHz: 500, encodersHealthy: !weak, leftMagneticStatus: weak ? 55 : 39, rightMagneticStatus: 39,
    leftEncoderI2cOk: true, rightEncoderI2cOk: true, leftEncoderSampleAgeMs: 4, rightEncoderSampleAgeMs: 3,
    leftEncoderRaw: left.raw, rightEncoderRaw: right.raw, leftEncoderDeg: left.degrees, rightEncoderDeg: right.degrees,
    leftExtendedEncoderDeg: 350, rightExtendedEncoderDeg: 86, leftEncoderSign: 1, rightEncoderSign: 1,
    leftBendLimitDeg: 50, rightBendLimitDeg: 50, leftBendTargetDeg: state.leftTarget, rightBendTargetDeg: state.rightTarget,
    extensionPercent: 100 - state.left - state.right, heightCalibrationValid: true,
    extendedHeightCaptured: true, bentHeightCaptured: true, jointSupported: !legacy,
    legLeftUs: 1500, legRightUs: 1500, wheelLeftUs: 1500, wheelRightUs: 1500,
    benchMode: state.bench, benchModeActive: state.bench, holdBlockedReason: "", standBlockedReason: "",
    balanceBlockedReason: !state.holding ? "Leg hold is off." : "",
    fallAngleLimitDeg: settings.fallAngleLimitDeg, settingsReported: online, cutoffReported: online,
    tuning: settings.tuning, wifiSsid: online ? "Studio · Demo" : "", wifiRssi: -52,
    wifiProfiles: ["Studio · Demo"], deviceAuthEnabled: false,
  };
}

function advance(previous, time) {
  if (previous.duration) {
    const fraction = Math.min(1, (time - previous.started) / previous.duration);
    const eased = fraction * fraction * (3 - 2 * fraction);
    return {
      ...previous, left: previous.fromLeft + (previous.leftTarget - previous.fromLeft) * eased,
      right: previous.fromRight + (previous.rightTarget - previous.fromRight) * eased,
      duration: fraction === 1 ? 0 : previous.duration,
      started: fraction === 1 ? time : previous.started,
    };
  }
  if (previous.holding && previous.progress < 1200)
    return { ...previous, progress: Math.min(1200, Math.round(time - previous.started)) };
  if (previous.driveEnd && previous.driveEnd <= time)
    return { ...previous, drive: "stop", driveEnd: 0 };
  return previous;
}

function Sandbox() {
  const [scenario, setScenario] = useState("ready");
  const [theme, setTheme] = useState("light");
  const [clock, setClock] = useState(Date.now);
  const [settings, setSettings] = useState(initialControlState);
  const [supported, setSupported] = useState(false);
  const [entries, setEntries] = useState([]);
  const [state, setState] = useState(() => idle());
  const updating = state.duration > 0 || (state.holding && state.progress < 1200) || state.driveEnd > 0;

  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => {
    const tick = () => {
      if (document.hidden) return;
      setClock(Date.now());
      if (updating) setState(previous => advance(previous, performance.now()));
    };
    const timer = setInterval(tick, updating ? 60 : 650);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [updating]);

  const readings = sample(scenario, state, settings, clock);
  const status = createVisualPose({ ...readings, poseTransport: "demo", poseSignal: readings.cloudSignal });
  const log = action => {
    const label = {
      "hold-current": "Hold current", "bench-hold": "Leg-only hold", "off": "All off", "balance": "Balance on",
      "stand": "Stand", "stop": "Stop drive", "height": "Extension", "joint": "Leg angles",
      "changed speed": "Drive limit updated", "changed mode": "Drive mode updated",
    }[action] || action[0].toUpperCase() + action.slice(1);
    const message = "Simulated: " + label;
    const now = new Date();
    setEntries(rows => [{ id: now.getTime() + action, time: now.toLocaleTimeString(), message }, ...rows].slice(0, 20));
    return { message };
  };
  const update = (key, value) => {
    setSettings(previous => ({ ...previous, [key]: value }));
    log("changed " + key);
  };
  const command = async (name, left = state.left, right = state.right) => {
    const locked = actionIssue(status, name);
    if (locked) throw new Error(locked);
    const time = performance.now();
    if (name === "off") {
      setState(idle(state.left, state.right));
      setSupported(false);
    } else if (name === "balance") {
      setState({ ...state, balancing: true });
    } else if (["stop", "left", "right", "forward", "backward"].includes(name)) {
      setState({ ...state, drive: name, driveEnd: name === "stop" ? 0 : time + 1000 });
    } else if (["hold-current", "stand", "height", "bench-hold", "joint"].includes(name)) {
      const target = name === "stand" ? 5 : null;
      const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
      const leftTarget = target ?? left;
      const rightTarget = target ?? right;
      const duration = smooth && (leftTarget !== state.left || rightTarget !== state.right) ? 950 : 0;
      setState({
        ...state, leftTarget, rightTarget, left: duration ? state.left : leftTarget, right: duration ? state.right : rightTarget,
        fromLeft: state.left, fromRight: state.right, started: time, duration,
        bench: name === "bench-hold" || name === "joint", progress: 0, holding: true,
      });
    } else throw new Error("Endpoint capture needs real sensor data. It is disabled in the demo.");
    return log(name);
  };

  const dashboard = {
    status, dashboardStatus: status, supported, setSupported, supportDisabled: !!(controlIssue(status) || sensorIssue(status)),
    activityEntries: entries, commandFeedback: entries[0]?.message || "",
    configBlock: controlIssue(status) || (outputsNeutral(status) ? "" : "Confirm neutral outputs before editing settings."),
    speed: settings.speed, mode: settings.mode, legAssist: false, legPosition: settings.legPosition,
    legSpeed: settings.legSpeed, fallAngleLimitDeg: settings.fallAngleLimitDeg, balanceTuning: settings.tuning,
    handleCommand: command, handleStopDisarm: () => command("off"), handlePostureCalibration: command,
    handleSpeedChange: value => update("speed", value), handleModeChange: value => update("mode", value),
    handleBalanceTuningApply: value => update("tuning", value),
    handleFallAngleLimitChange: value => update("fallAngleLimitDeg", value),
    handleJointCommandApply: (left, right) => command("joint", left, right),
    handleHeightCommandApply: (position, speed) => {
      setSettings({ ...settings, legPosition: position, legSpeed: speed });
      if (speed === 0) return command("height", state.left, state.right);
      return command("height", (100 - position) / 2, (100 - position) / 2);
    },
  };
  const poseFeed = { status };
  const demoBar = <section className="cutoff demo-bar" aria-label="Offline simulation">
    <FlaskConical size={19} aria-hidden="true" />
    <div><b>Offline demo</b><span>No hardware connection</span></div>
    <select aria-label="Demo scenario" value={scenario} onChange={event => {
      setScenario(event.target.value);
      setSupported(false);
      setState(idle());
      setSettings(initialControlState);
      setEntries([]);
      setClock(Date.now());
    }}>
      {scenarios.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select>
    <button type="button" onClick={() => command("off")}><Power size={17} />All off</button>
  </section>;
  return <DashboardWorkspace key={scenario} preview theme={theme}
    handleThemeToggle={() => setTheme(theme === "light" ? "dark" : "light")}
    dashboard={dashboard} poseFeed={poseFeed} demoBar={demoBar} />;
}

createRoot(document.getElementById("root")).render(<Sandbox />);
