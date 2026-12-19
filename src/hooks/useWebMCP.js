import { useEffect, useState, useRef } from "react";
import { initWebMCP, webModelContext } from "../services/webmcp";

/**
 * useWebMCP Hook
 * Registers TALOS robot capabilities as WebMCP tools on navigator.modelContext
 * and window.__WEBMCP__, and provides reactive state for UI inspection.
 */
export function useWebMCP({
  status,
  dashboardStatus,
  currentCommand,
  speed,
  mode,
  legPosition,
  legSpeed,
  legAssist,
  balanceTuning,
  fallAngleLimitDeg,
  cameraUrl,
  handleCommand,
  handleSpeedChange,
  handleArmedChange,
  handleEmergencyStop,
  handleStopDisarm,
  handleHeightCommandApply,
  handleLegAssistChange,
  handleBalanceTuningApply,
  handleFallAngleLimitChange,
  handleModeChange,
  handleCameraSave,
}) {
  const [tools, setTools] = useState([]);
  const [executionLogs, setExecutionLogs] = useState([]);
  const [isReady, setIsReady] = useState(false);

  // Maintain latest values in refs for stable tool execution closures
  const stateRef = useRef();
  stateRef.current = {
    status,
    dashboardStatus,
    currentCommand,
    speed,
    mode,
    legPosition,
    legSpeed,
    legAssist,
    balanceTuning,
    fallAngleLimitDeg,
    cameraUrl,
    handleCommand,
    handleSpeedChange,
    handleArmedChange,
    handleEmergencyStop,
    handleStopDisarm,
    handleHeightCommandApply,
    handleLegAssistChange,
    handleBalanceTuningApply,
    handleFallAngleLimitChange,
    handleModeChange,
    handleCameraSave,
  };

  useEffect(() => {
    initWebMCP();

    // Define the 11 WebMCP tools conforming to W3C WebMCP Standard
    const robotTools = [
      {
        name: "talos_get_telemetry",
        description: "Read recent cloud telemetry. Missing, unmeasured or stale values are null. USB is not a command link.",
        inputSchema: {
          type: "object",
          properties: {},
        },
        execute: async () => {
          const { dashboardStatus: snapshot, mode, speed } = stateRef.current;
          const live = Boolean(snapshot?.online && snapshot.cloudSignal === "live" &&
            Date.now() - snapshot.updatedAt < 3000 && snapshot.updatedAt <= Date.now() + 1000);
          const reading = key => live && Number.isFinite(snapshot[key]) ? snapshot[key] : null;
          return {
            online: live,
            armed: live ? snapshot.balancingEnabled ?? null : null,
            emergencyStopActive: live ? snapshot.emergencyStopActive ?? null : null,
            orientation: { pitchDeg: reading("tilt"), rollDeg: reading("roll") },
            battery: { voltage: reading("batteryVoltage"), percentage: reading("batteryPercent") },
            motion: { command: live ? snapshot.lastCommand ?? null : null, requestedSpeed: speed, requestedMode: mode },
            posture: { legPositionPercent: snapshot?.heightCalibrationValid ? reading("extensionPercent") : null,
              leftEncoderDeg: reading("leftEncoderDeg"), rightEncoderDeg: reading("rightEncoderDeg") },
            safety: { fallAngleLimitDeg: snapshot?.cutoffReported ? reading("fallAngleLimitDeg") : null,
              state: live ? snapshot.state ?? null : null, savedArmRequested: snapshot?.savedArmRequested ?? null,
              imuHealthy: live ? snapshot.imuSampleHealthy ?? null : null,
              encodersHealthy: live ? snapshot.encodersHealthy ?? null : null },
            timestamp: snapshot?.updatedAt ? new Date(snapshot.updatedAt).toISOString() : null,
          };
        },
      },
      {
        name: "talos_motion_command",
        description: "Request a one-second drive pulse during active local balance in Manual mode. Stop ends drive only.",
        inputSchema: {
          type: "object",
          properties: {
            direction: {
              type: "string",
              enum: ["stop", "forward", "backward", "left", "right"],
              description: "The desired movement direction",
            },
          },
          required: ["direction"],
        },
        execute: async ({ direction }) => {
          if (!direction || !["stop", "forward", "backward", "left", "right"].includes(direction)) {
            throw new Error("Invalid direction. Must be one of: stop, forward, backward, left, right");
          }
          await stateRef.current.handleCommand(direction);
          return {
            success: true,
            command: direction,
            message: `Motion command '${direction}' accepted by the ESP32.`,
            timestamp: new Date().toISOString(),
          };
        },
      },
      {
        name: "talos_set_speed",
        description: "Request a drive limit from 0 to 100 percent with outputs off.",
        inputSchema: {
          type: "object",
          properties: {
            speed: {
              type: "number",
              minimum: 0,
              maximum: 100,
              description: "Target speed percentage between 0 and 100",
            },
          },
          required: ["speed"],
        },
        execute: async ({ speed: newSpeed }) => {
          if (!Number.isInteger(newSpeed) || newSpeed < 0 || newSpeed > 100) throw new Error("Invalid drive limit.");
          const clamped = newSpeed;
          await stateRef.current.handleSpeedChange(clamped);
          return {
            success: true,
            speed: clamped,
            message: `Requested drive limit: ${clamped}%.`,
          };
        },
      },
      {
        name: "talos_set_armed",
        description: "Request balance after normal leg hold, settling and operator checks. False requests All off.",
        inputSchema: {
          type: "object",
          properties: {
            armed: {
              type: "boolean",
              description: "True to arm and balance, false to disarm into standby.",
            },
          },
          required: ["armed"],
        },
        execute: async ({ armed: shouldArm }) => {
          if (typeof shouldArm !== "boolean") throw new Error("Armed must be a boolean.");
          const result = await stateRef.current.handleArmedChange(shouldArm);
          return { success: true, requested: shouldArm, message: result.message };
        },
      },
      {
        name: "talos_emergency_stop",
        description: "Request neutral outputs via Firebase. Delivery can be delayed. Use physical power cutoff for immediate stop.",
        inputSchema: {
          type: "object",
          properties: {},
        },
        execute: async () => {
          const result = await stateRef.current.handleEmergencyStop();
          return { success: true, stopRequested: true, message: result.message };
        },
      },
      {
        name: "talos_set_leg_posture",
        description: "Request calibrated leg extension. The AS5600 sensors measure hip rotation, not height in cm.",
        inputSchema: {
          type: "object",
          properties: {
            legPosition: {
              type: "integer",
              minimum: 0,
              maximum: 100,
              description: "Leg extension percentage (0 = fully bent / low clearance, 100 = fully extended / high clearance).",
            },
            legSpeed: {
              type: "integer",
              minimum: 0,
              maximum: 100,
              description: "Speed of transition (0 to 100 percent).",
            },
          },
          required: ["legPosition", "legSpeed"],
        },
        execute: async ({ legPosition: pos, legSpeed: spd }) => {
          if (![pos, spd].every(value => Number.isFinite(value) && value >= 0 && value <= 100))
            throw new Error("Expected numeric leg position and speed from 0 to 100.");
          const targetPos = pos;
          const targetSpd = spd;
          await stateRef.current.handleHeightCommandApply(targetPos, targetSpd);
          return {
            success: true,
            legPosition: targetPos,
            legSpeed: targetSpd,
            message: `Posture request accepted: extension ${targetPos}%, motion speed ${targetSpd}%.`,
          };
        },
      },
      {
        name: "talos_toggle_leg_assist",
        description: "Only available if the ESP32 explicitly supports leg assist. Not enabled in the V18 candidate.",
        inputSchema: {
          type: "object",
          properties: {
            enabled: {
              type: "boolean",
              description: "True to enable active leg stabilization assist, false to disable.",
            },
          },
          required: ["enabled"],
        },
        execute: async ({ enabled }) => {
          if (typeof enabled !== "boolean") throw new Error("Enabled must be a boolean.");
          await stateRef.current.handleLegAssistChange(enabled);
          return {
            success: true,
            legAssist: Boolean(enabled),
            message: enabled ? "Dynamic leg assist enabled." : "Dynamic leg assist disabled.",
          };
        },
      },
      {
        name: "talos_tune_pid",
        description: "Request controller settings with outputs off. Check the ESP32 echo for applied values.",
        inputSchema: {
          type: "object",
          properties: {
            kp: { type: "number", minimum: 20, maximum: 250, description: "Proportional gain for tilt error (default: 80)." },
            ki: { type: "number", minimum: 0, maximum: 20, description: "Integral gain for steady-state offset (default: 0)." },
            kd: { type: "number", minimum: 0, maximum: 30, description: "Derivative gyro rate damping gain (default: 2.5)." },
            balanceTrimDeg: { type: "number", minimum: -5, maximum: 5, description: "Zero-angle mechanical pitch trim in degrees." },
            predictionTimeMs: { type: "number", minimum: 10, maximum: 80, description: "Filter lead prediction horizon in milliseconds." },
            maxWheelOutputUs: { type: "integer", minimum: 300, maximum: 500, description: "Max wheel servo pulse delta in microseconds." },
            minActiveWheelOutputUs: { type: "integer", minimum: 100, maximum: 450, description: "Deadband overcome pulse threshold in microseconds." },
          },
        },
        execute: async (tuningUpdates = {}) => {
          const currentTuning = stateRef.current.balanceTuning || {};
          const merged = { ...currentTuning, ...tuningUpdates };
          await stateRef.current.handleBalanceTuningApply(merged);
          return {
            success: true,
            tuning: merged,
            message: "Saved in Firebase. Verify the ESP32 settings echo.",
          };
        },
      },
      {
        name: "talos_set_fall_limit",
        description: "Request an allowed fall cutoff with outputs off. Check the controller echo.",
        inputSchema: {
          type: "object",
          properties: {
            limitDeg: {
              type: "integer",
              enum: [30, 60, 80],
              description: "Fall detection angle cutoff in degrees (30, 60, or 80).",
            },
          },
          required: ["limitDeg"],
        },
        execute: async ({ limitDeg }) => {
          if (![30, 60, 80].includes(limitDeg)) throw new Error("Unsupported cutoff.");
          const validLimit = limitDeg;
          await stateRef.current.handleFallAngleLimitChange(validLimit);
          return {
            success: true,
            fallAngleLimitDeg: validLimit,
            message: `Requested fall cutoff: ${validLimit} degrees.`,
          };
        },
      },
      {
        name: "talos_set_mode",
        description: "Request Manual or Balance only mode with outputs off.",
        inputSchema: {
          type: "object",
          properties: {
            mode: {
              type: "string",
              enum: ["manual", "balance-only"],
              description: "Operational mode.",
            },
          },
          required: ["mode"],
        },
        execute: async ({ mode: newMode }) => {
          await stateRef.current.handleModeChange(newMode);
          return {
            success: true,
            mode: newMode,
            message: `Requested drive mode: '${newMode}'.`,
          };
        },
      },
      {
        name: "talos_get_camera_feed",
        description: "Report whether a camera address is configured. This does not establish a video connection.",
        inputSchema: {
          type: "object",
          properties: {},
        },
        execute: async () => {
          return { configured: Boolean(stateRef.current.cameraUrl), online: null, message: "Check the viewer in Connections." };
        },
      },
    ];

    // Register all tools into the WebMCP registry
    robotTools.forEach(tool => webModelContext.registerTool({
      ...tool,
      execute: async (args = {}) => {
        const readOnly = tool.name === "talos_get_camera_feed" || tool.name === "talos_get_telemetry";
        const stopping = tool.name === "talos_emergency_stop" ||
          (tool.name === "talos_set_armed" && args.armed === false) ||
          (tool.name === "talos_motion_command" && args.direction === "stop");
        if (!readOnly && !stopping && (document.hidden ||
          !window.confirm("Operator review: " + tool.name + "\n" + JSON.stringify(args).slice(0, 450) +
            "\nThis changes the real robot or its settings. Proceed?")))
          throw new Error("Operator did not confirm the request.");
        return tool.execute(args);
      },
    }));

    setTools(webModelContext.getTools());
    setIsReady(true);

    // Subscribe to tool execution events for reactive UI display
    const unsubscribe = webModelContext.subscribe((event, data) => {
      if (event === "executed") {
        setExecutionLogs((prev) => [data, ...prev].slice(0, 20));
      }
      setTools(webModelContext.getTools());
    });

    return () => {
      unsubscribe();
      robotTools.forEach((t) => webModelContext.unregisterTool(t.name));
    };
  }, []);

  return {
    isReady,
    tools,
    executionLogs,
    executeTool: (name, args) => webModelContext.executeTool(name, args),
  };
}
