import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { allPoseOutputsNeutral, createVisualPose } from "../services/poseTelemetry";
import { openUsbPoseStream, usbPoseAvailable } from "../services/usbPoseStream";
import { hipReading, hips } from "../services/robotHealth";
import { cloudPoseSignal } from "../services/poseSignal";

export function usePoseFeed(cloudStatus) {
  const sessionRef = useRef(null);
  const mountedRef = useRef(true);
  const connectingRef = useRef(false);
  const [frame, setFrame] = useState(null);
  const visualRef = useRef({});
  const listeners = useRef(new Set());
  const subscribe = useCallback(listener => {
    listeners.current.add(listener);
    return () => listeners.current.delete(listener);
  }, []);
  const [clock, setClock] = useState(performance.now());
  const [phase, setPhase] = useState("cloud");
  const [error, setError] = useState("");
  const [localReference, setLocalReference] = useState(null);
  const [diagnostic, setDiagnostic] = useState(false);
  visualRef.current = { localReference, diagnostic };
  const metricsRef = useRef({ start: 0, count: 0, rate: 0 });
  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
      sessionRef.current?.close();
    };
  }, []);
  useEffect(() => {
    if (phase !== "usb") return undefined;
    const timer = window.setInterval(() => setClock(performance.now()), 100);
    return () => clearInterval(timer);
  }, [phase]);
  const connect = useCallback(async () => {
    if (connectingRef.current || sessionRef.current) return;
    if (!window.confirm("Opening USB can reset the ESP32. Keep the robot securely supported with wheels clear and servo power OFF. Ready to select its USB port? This connection sends telemetry commands only.")) return;
    connectingRef.current = true;
    metricsRef.current = { start: 0, count: 0, rate: 0 };
    setError("");
    setPhase("connecting");
    try {
      const session = await openUsbPoseStream({
        onFrame: (next) => {
          if (!mountedRef.current) return;
          const metric = metricsRef.current;
          if (!metric.start) metric.start = next.poseReceivedAtMs;
          metric.count++;
          if (next.poseReceivedAtMs - metric.start >= 1000) {
            metric.rate = metric.count * 1000 / (next.poseReceivedAtMs - metric.start);
            metric.count = 0;
            metric.start = next.poseReceivedAtMs;
          }
          const visual = createVisualPose(next, visualRef.current.localReference, visualRef.current.diagnostic);
          for (const listener of listeners.current) listener(visual);
          if (metric.boot !== next.poseBootId || next.poseReceivedAtMs - metric.drawn >= 80) {
            metric.boot = next.poseBootId;
            metric.drawn = next.poseReceivedAtMs;
            setClock(next.poseReceivedAtMs);
            setFrame(next);
          }
        },
        onError: (message) => { if (mountedRef.current) setError(message); },
        onClose: () => {
          sessionRef.current = null;
          if (mountedRef.current) { setPhase("cloud"); setFrame(null); }
        },
      });
      if (!mountedRef.current) { await session.close(); return; }
      if (session.closed) return;
      sessionRef.current = session;
      setPhase("usb");
    } catch (connectError) {
      if (mountedRef.current) {
        setError(connectError.name === "NotFoundError" ? "USB selection cancelled." : connectError.message);
        setPhase("cloud");
      }
    } finally { connectingRef.current = false; }
  }, []);
  const disconnect = useCallback(() => sessionRef.current?.close(), []);
  const usbSelected = phase === "usb";
  const frameAgeMs = frame ? Math.max(0, clock - frame.poseReceivedAtMs) : Infinity;
  const usbFresh = usbSelected && frameAgeMs < 250;
  const cloudSignal = cloudPoseSignal(cloudStatus);
  const status = useMemo(() => {
    const base = usbSelected ? { ...frame, online: usbFresh, poseTransport: "usb" } :
      { ...cloudStatus, online: cloudSignal === "live", poseTransport: "cloud", poseSignal: cloudSignal };
    return createVisualPose(base, localReference, diagnostic);
  }, [cloudStatus, frame, usbSelected, usbFresh, cloudSignal, localReference, diagnostic]);
  const sameBoot = status.controlBootId === undefined || status.controlBootId === status.poseBootId;
  useEffect(() => {
    if (localReference && Number.isInteger(status.poseBootId) && localReference.bootId !== status.poseBootId) {
      setLocalReference(null);
      setDiagnostic(false);
    }
  }, [localReference, status.poseBootId]);
  const referenceReady = status.online && sameBoot && Number.isInteger(status.poseBootId) && allPoseOutputsNeutral(status) &&
    hips.every(side => hipReading(status, side).readable);
  const captureReference = () => {
    if (!referenceReady || !window.confirm("Visual reference only: with servo power OFF and the robot securely supported, are BOTH legs at their true fully extended position? This sets a browser-only drawing reference, not controller calibration or motor commands. Weak-field angles remain untrusted.")) return;
    setLocalReference({ bootId: status.poseBootId, left: Number(status.leftEncoderDeg), right: Number(status.rightEncoderDeg) });
    setDiagnostic(true);
  };
  const clearReference = () => { setLocalReference(null); setDiagnostic(false); };
  return { status, phase, error, subscribe, clearReference, usbSupported: !cloudStatus.preview && usbPoseAvailable(), connect, disconnect, diagnostic, setDiagnostic,
    captureReference, referenceReady, hasLocalReference: Boolean(localReference && localReference.bootId === status.poseBootId),
    sampleRate: metricsRef.current.rate, frameAgeMs: Number.isFinite(frameAgeMs) ? frameAgeMs : null };
}
