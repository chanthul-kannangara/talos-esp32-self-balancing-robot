import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { commandBlocker } from "../services/controlProtocol.mjs";
import { actionIssue, controlIssue, outputsNeutral, sensorIssue, supportKey } from "../services/robotHealth";
import { cloudPoseSignal } from "../services/poseSignal";
import {
  applyBalanceTuning, listenToRobotStatus, requestRobotAction,
  requestWifiAction, saveCameraUrl, stopAndDisarm, updateFallAngleLimit, updateLegAssist,
  updateMode, updateSpeed,
} from "../services/robotApi";

function logEntry(message) {
  return {
    id: Date.now() + "-" + Math.random().toString(16).slice(2),
    message,
    time: new Date().toLocaleTimeString("en", { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
  };
}

export function useRobotDashboard(preview = false) {
  const [robot, setRobot] = useState(() => listenToRobotStatus());
  const [connected, setConnected] = useState(false);
  const [connectionError, setConnectionError] = useState("");
  const [cameraDraft, setCameraDraft] = useState(null);
  const [clockMs, setClockMs] = useState(Date.now);
  const [confirmation, setConfirmation] = useState(null);
  const [commandPending, setCommandPending] = useState(false);
  const [stopMessage, setStopMessage] = useState("");
  const [commandFeedback, setCommandFeedback] = useState("");
  const [activityEntries, setActivityEntries] = useState(() => [logEntry("Dashboard opened")]);
  const commandSerial = useRef(0);
  const inFlight = useRef(false);
  const pendingAck = useRef(null);
  useEffect(() => () => pendingAck.current?.abort(), []);

  useEffect(() => {
    if (preview) return;
    return listenToRobotStatus(next => {
      setRobot(next);
      setConnectionError("");
    }, failure => {
      setConnectionError(/permission/i.test(failure.code + failure.message)
        ? "Firebase denied access. Check the signed-in dashboard account."
        : "Telemetry subscription failed. Check connectivity and reload.");
      setConnected(false);
    }, setConnected);
  }, [preview]);

  useEffect(() => {
    const timer = window.setInterval(() => setClockMs(Date.now()), 500);
    const clear = () => { setConfirmation(null); setClockMs(Date.now()); };
    document.addEventListener("visibilitychange", clear);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", clear);
    };
  }, []);

  const status = useMemo(() => {
    const snapshot = robot.status;
    const signal = cloudPoseSignal(snapshot, Math.max(clockMs, Date.now()));
    return {
      ...snapshot, databaseConnected: connected, commandPending, connectionError, preview,
      online: connected && !connectionError && ["live", "delayed"].includes(signal),
      cloudSignal: connected ? signal : "offline",
    };
  }, [robot, connected, connectionError, commandPending, clockMs, preview]);

  const scope = supportKey(status);
  const invalidSupport = Boolean(controlIssue({ ...status, commandPending: false }) ||
    sensorIssue(status) || status.holdBlockedReason);
  const supported = Boolean(!invalidSupport && confirmation?.key === scope && confirmation.until > Date.now());
  useEffect(() => {
    if (invalidSupport || confirmation?.key !== scope) setConfirmation(null);
  }, [invalidSupport, scope, confirmation]);
  const setSupported = checked => setConfirmation(checked && !invalidSupport
    ? { key: scope, until: Date.now() + 90000 } : null);

  const addLogEntry = useCallback(message => {
    setActivityEntries(entries => [logEntry(message), ...entries].slice(0, 25));
  }, []);

  function requireConfirmation() {
    if (!supported || confirmation.until <= Date.now() || document.hidden)
      throw new Error("Confirm the physical support and clearance check first.");
  }

  async function send(action, values) {
    const stop = action === "off" || action === "stop";
    if (preview) throw new Error("Local preview does not send commands.");
    const blocked = actionIssue(status, action);
    if (blocked) throw new Error(blocked);
    if (!stop) {
      requireConfirmation();
      if (inFlight.current) throw new Error("Wait for the pending request.");
    } else if (action === "off") setConfirmation(null);
    const serial = ++commandSerial.current;
    pendingAck.current?.abort();
    const abort = new AbortController();
    pendingAck.current = abort;
    inFlight.current = true;
    setCommandPending(true);
    setStopMessage(action === "off" ? "Requested · not confirmed" : "");
    setCommandFeedback(action === "off" ? "All off requested. Delivery unconfirmed." : action + ": awaiting ESP32…");
    try {
      let result;
      if (action === "off" && commandBlocker(status)) {
        await stopAndDisarm();
        result = { message: "All off saved in Firebase. Verify fresh ESP32 output readings." };
      } else {
        result = await requestRobotAction(status, action, values, abort.signal);
      }
      if (commandSerial.current === serial) {
        setCommandFeedback(result.message);
        if (action === "off") setStopMessage(result.accepted ? "Acknowledged · verify outputs" : "Saved · not confirmed");
      }
      addLogEntry(action + ": " + result.message);
      return result;
    } catch (error) {
      if (commandSerial.current === serial) {
        setCommandFeedback(error.message);
        if (action === "off") setStopMessage("Unconfirmed · check power");
        setConfirmation(null);
      }
      addLogEntry(action + ": " + error.message);
      throw error;
    } finally {
      if (commandSerial.current === serial) {
        pendingAck.current = null;
        inFlight.current = false;
        setCommandPending(false);
      }
    }
  }

  const configBlock = controlIssue(status) || (!outputsNeutral(status) ? "Confirm neutral outputs before editing settings." : "");
  async function configure(action, message) {
    if (preview || configBlock || controlIssue(status) || inFlight.current)
      throw new Error(configBlock || "Wait for a fresh controller report.");
    try {
      await action();
      addLogEntry(message + " requested");
    } catch (failure) {
      addLogEntry(failure.message);
      throw failure;
    }
  }

  const { control, camera } = robot;
  const cameraUrl = cameraDraft ?? camera.streamUrl;
  const handleStopDisarm = () => send("off");

  return {
    activityEntries, commandFeedback, stopMessage, status, dashboardStatus: status, supported, setSupported,
    supportDisabled: invalidSupport, configBlock, cameraUrl, setCameraUrl: setCameraDraft,
    currentCommand: status.lastCommand || "stop", speed: control.speed, mode: control.mode,
    legPosition: control.legPosition, legSpeed: control.legSpeed, legAssist: status.legAssistEnabled === true,
    fallAngleLimitDeg: status.fallAngleLimitDeg, balanceTuning: status.tuning,
    handleCommand: send, handleStopDisarm, handleEmergencyStop: handleStopDisarm,
    handleArmedChange: enabled => enabled === true ? send("balance") : handleStopDisarm(),
    handleHeightCommandApply: (position, speed) => send("height", { position, speed }),
    handleJointCommandApply: (left, right, speed) => send("joint", { left, right, speed }),
    handlePostureCalibration: send,
    handleBalanceTuningApply: tuning => {
      if (!status.settingsReported) throw new Error("Wait for a complete ESP32 settings report.");
      return configure(() => applyBalanceTuning(tuning), "Controller settings");
    },
    handleFallAngleLimitChange: limit => configure(() => updateFallAngleLimit(limit), "Cutoff " + limit + "°"),
    handleWifiAction: (action, options) => configure(() => requestWifiAction(action, options), "Wi-Fi " + action),
    handleSpeedChange: speed => configure(() => updateSpeed(speed), "Drive limit " + speed + "%"),
    handleModeChange: mode => configure(() => updateMode(mode), "Mode " + mode),
    handleLegAssistChange: enabled => {
      if (status.assistSupported !== true) throw new Error("No leg assist on this firmware.");
      return configure(() => updateLegAssist(enabled), "Leg assist");
    },
    handleCameraSave: async event => {
      event.preventDefault();
      if (preview) throw new Error("Local preview is read only.");
      await saveCameraUrl(cameraUrl);
      setCameraDraft(null);
      addLogEntry("Camera address saved");
    },
  };
}
