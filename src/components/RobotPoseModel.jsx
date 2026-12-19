import { useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { createDisplayWheel } from "./cadHardware";
import { createCadLegRig } from "./cadLegRig";
import { disposeModel, fitAssembly, lightAssembly, loadCadAssembly } from "./cadStudio";

const views = { iso: [-1, 0.35, 1.18], front: [-1, 0, 0], side: [0, 0, 1] };

function hasImu(status) {
  return status.online && status.imuSampleHealthy === true &&
    Number.isFinite(status.tilt) && Number.isFinite(status.roll);
}

export default function RobotPoseModel({ status, compact = false, view = "iso", subscribe, onGeometry }) {
  const viewRef = useRef(view);
  const resizeRef = useRef(null);
  const canvasRef = useRef(null);
  const drawRef = useRef(null);
  const lastPoseRef = useRef({ left: null, right: null, pitch: 0, roll: 0 });
  const [renderState, setRenderState] = useState("loading");
  const [geometryWarning, setGeometryWarning] = useState(false);
  const imuValid = hasImu(status);
  const poseValid = Boolean(status.online && status.visualLegPoseAvailable);
  const modelOnly = ["simulation", "kinematics"].includes(status.poseTransport);
  const diagnostic = poseValid && status.visualLegPoseDiagnostic;
  const partial = poseValid && (!status.leftVisualAvailable || !status.rightVisualAvailable);
  const demo = status.poseTransport === "demo";
  const caution = geometryWarning || partial || status.state === "sensor-fault" || status.usbImuFault;
  const source = modelOnly || demo ? status.poseTransport : diagnostic ? "diagnostic-encoder-preview" : partial ? "one-hip" :
    poseValid ? "measured" : imuValid ? "live-imu-reference-legs" : "reference-or-held";

  const update = useCallback(next => {
    const desired = lastPoseRef.current;
    const rebooted = next.poseBootId !== undefined && desired.boot !== next.poseBootId;
    if (rebooted) {
      Object.assign(desired, { boot: next.poseBootId, left: null, right: null, pitch: 0, roll: 0, received: -1 });
    }
    if (!next.online) {
      if (rebooted) drawRef.current?.();
      return;
    }
    const { pitch, roll, left, right } = desired;
    if (next.poseTransport === "usb" && next.poseReceivedAtMs < desired.received) return;
    if (next.poseTransport === "usb") desired.received = next.poseReceivedAtMs;
    if (hasImu(next)) {
      desired.pitch = next.tilt;
      desired.roll = next.roll;
    }
    for (const side of ["left", "right"]) {
      if (next[side + "VisualAvailable"] && Number.isFinite(next[side + "BendDeg"]))
        desired[side] = next[side + "BendDeg"];
    }
    if (rebooted || pitch !== desired.pitch || roll !== desired.roll || left !== desired.left || right !== desired.right)
      drawRef.current?.();
  }, []);
  useEffect(() => subscribe?.(update), [subscribe, update]);
  useEffect(() => { update(status); }, [update, status]);
  useEffect(() => {
    if (viewRef.current === view) return;
    viewRef.current = view;
    resizeRef.current?.(true);
  }, [view]);

  useEffect(() => {
    const container = canvasRef.current;
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "low-power" });
    } catch {
      setRenderState("fallback");
      return undefined;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.4;
    renderer.domElement.setAttribute("aria-hidden", "true");
    container.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    lightAssembly(scene);
    const camera = new THREE.PerspectiveCamera(32, 1, 0.01, 5);
    const robot = new THREE.Group();
    scene.add(robot);
    const display = { left: null, right: null, pitch: 0, roll: 0 };
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const target = new THREE.Vector3(0, -0.075, 0);
    let modelSize = new THREE.Vector3(0.2, 0.36, 0.32);
    const direction = new THREE.Vector3(...views[viewRef.current]).normalize();
    const startDirection = direction.clone();
    const goalDirection = direction.clone();
    let transitionStart = null;
    let minimumDistance = 0;
    let frameCamera;
    let rigs;
    let disposed = false;
    let inView = true;
    let previousFrame = 0;
    let warned = false;
    let animation = 0;

    const render = (timestamp = performance.now()) => {
      animation = 0;
      if (disposed || !inView || document.hidden) return;
      const elapsed = previousFrame ? Math.min((timestamp - previousFrame) / 1000, 0.1) : 1 / 60;
      previousFrame = timestamp;
      const blend = reducedMotion.matches ? 1 : 1 - Math.exp(-elapsed / 0.018);
      const desired = lastPoseRef.current;
      if (rigs && display.boot !== desired.boot) {
        rigs.left.alignReference();
        rigs.right.alignReference();
        Object.assign(display, { boot: desired.boot, left: null, right: null, pitch: 0, roll: 0 });
      }
      let remaining = 0;
      let outsideRig = false;
      for (const key of ["pitch", "roll"]) {
        display[key] += (desired[key] - display[key]) * blend;
        remaining = Math.max(remaining, Math.abs(desired[key] - display[key]));
      }
      if (rigs) {
        for (const side of ["left", "right"]) {
          if (desired[side] === null) continue;
          const rig = rigs[side];
          if (!rig.canBend(desired[side])) {
            outsideRig = true;
            continue;
          }
          const origin = display[side] ?? rig.referenceAngleDeg - rig.estimatedExtendedAngleDeg;
          const next = origin + (desired[side] - origin) * blend;
          if (rig.setBend(next)) {
            display[side] = next;
            remaining = Math.max(remaining, Math.abs(desired[side] - next));
          } else outsideRig = true;
        }
      }
      if (warned !== outsideRig) {
        warned = outsideRig;
        setGeometryWarning(outsideRig);
      }
      robot.rotation.z = -THREE.MathUtils.degToRad(display.pitch);
      robot.rotation.x = THREE.MathUtils.degToRad(display.roll);
      container.dataset.leftBend = display.left === null ? "reference" : display.left.toFixed(2);
      container.dataset.rightBend = display.right === null ? "reference" : display.right.toFixed(2);
      container.dataset.pitch = display.pitch.toFixed(2);
      container.dataset.cadPitch = (-display.pitch).toFixed(2);
      container.dataset.roll = display.roll.toFixed(2);
      if (transitionStart !== null) {
        const progress = reducedMotion.matches ? 1 : THREE.MathUtils.clamp((timestamp - transitionStart) / 330, 0, 1);
        direction.lerpVectors(startDirection, goalDirection, THREE.MathUtils.smoothstep(progress, 0, 1)).normalize();
        if (progress >= 1) transitionStart = null;
      }
      if (frameCamera) {
        frameCamera(direction, minimumDistance);
        container.dataset.cameraView = transitionStart === null ? viewRef.current : "moving";
        renderer.render(scene, camera);
      }
      if (remaining >= 0.01 || transitionStart !== null) animation = requestAnimationFrame(render);
    };
    const invalidate = () => {
      if (!disposed && inView && !document.hidden && !animation) animation = requestAnimationFrame(render);
    };
    drawRef.current = invalidate;
    const resize = (switchView = false) => {
      if (switchView === true) {
        startDirection.copy(direction);
        goalDirection.set(...views[viewRef.current]).normalize();
        transitionStart = performance.now();
      }
      const width = container.clientWidth;
      const height = container.clientHeight;
      if (!width || !height || disposed) return;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      const vertical = THREE.MathUtils.degToRad(camera.fov);
      const horizontal = 2 * Math.atan(Math.tan(vertical / 2) * camera.aspect);
      minimumDistance = Math.max(modelSize.y / (2 * Math.tan(vertical / 2)),
        Math.hypot(modelSize.x, modelSize.z) / (2 * Math.tan(horizontal / 2))) * 1.15;
      camera.updateProjectionMatrix();
      invalidate();
    };
    resizeRef.current = resize;
    const observer = new ResizeObserver(() => resize());
    observer.observe(container);
    const visibility = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      if (inView) invalidate();
    });
    visibility.observe(container);
    document.addEventListener("visibilitychange", invalidate);
    reducedMotion.addEventListener("change", invalidate);
    const onContextLost = (event) => {
      event.preventDefault();
      cancelAnimationFrame(animation);
      animation = 0;
      inView = false;
      setRenderState("fallback");
    };
    renderer.domElement.addEventListener("webglcontextlost", onContextLost);
    resize();

    async function loadCad() {
      let loaded;
      try {
        const { model, partCount } = await loadCadAssembly();
        loaded = model;
        if (disposed) { disposeModel(loaded); return; }
        rigs = { left: createCadLegRig(loaded, "left", createDisplayWheel),
          right: createCadLegRig(loaded, "right", createDisplayWheel) };
        const bounds = new THREE.Box3().setFromObject(loaded);
        for (const bend of [0, 30, 55]) {
          rigs.left.setBend(bend);
          rigs.right.setBend(bend);
          bounds.union(new THREE.Box3().setFromObject(loaded));
        }
        rigs.left.alignReference();
        rigs.right.alignReference();
        onGeometry?.({ left: rigs.left.hipHeightMm, right: rigs.right.hipHeightMm,
          leftZeroDeg: rigs.left.estimatedExtendedAngleDeg, rightZeroDeg: rigs.right.estimatedExtendedAngleDeg });
        const body = loaded.getObjectByName("Head-1");
        const pivot = new THREE.Box3().setFromObject(body).getCenter(new THREE.Vector3());
        target.copy(bounds.getCenter(new THREE.Vector3()).sub(pivot));
        modelSize = bounds.getSize(new THREE.Vector3());
        loaded.position.sub(pivot);
        robot.add(loaded);
        frameCamera = fitAssembly(robot, camera, target);
        container.dataset.cadParts = String(partCount);
        setRenderState("ready");
        resize();
      } catch (error) {
        if (loaded && !loaded.parent) disposeModel(loaded);
        if (!disposed && error.name !== "AbortError") setRenderState("fallback");
      }
    }
    loadCad();
    return () => {
      disposed = true;
      drawRef.current = null;
      observer.disconnect();
      visibility.disconnect();
      document.removeEventListener("visibilitychange", invalidate);
      reducedMotion.removeEventListener("change", invalidate);
      renderer.domElement.removeEventListener("webglcontextlost", onContextLost);
      resizeRef.current = null;
      cancelAnimationFrame(animation);
      disposeModel(scene);
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [onGeometry]);

  const badge = geometryWarning ? "Outside linkage range · held" :
    demo ? (!status.online ? "Demo · reference pose" : partial ? "Demo · one hip held" : "Simulated pose") : modelOnly ?
    (status.poseTransport === "simulation" ? "MuJoCo replay" : "Geometry preview") : diagnostic ? "Preview · not calibrated" :
    partial ? (status.leftVisualAvailable ? "Right hip held" : "Left hip held") :
    poseValid ? imuValid ? "IMU + both hips" : "Hip angles · IMU held" :
    imuValid ? "IMU · hips held" : "Reference / held pose";
  return <div className={`pose-model${compact ? " pose-model--compact" : ""}`} data-render-state={renderState}
    data-pose-source={source} role="img" aria-label={`${badge}. 13-part CAD assembly with modeled 85 mm tires.`}>
    <div className="pose-model__canvas" ref={canvasRef} />
    <span className={`pose-model__badge ${caution ? "is-warning" : diagnostic || modelOnly || demo ? "is-diagnostic" : imuValid && poseValid ? "is-live" : ""}`}>{badge}</span>
    {renderState === "loading" ? <p className="pose-model__fallback">Loading your CAD assembly…</p> : null}
    {renderState === "fallback" ? <p className="pose-model__fallback">CAD view unavailable. Use the measured readouts; no substitute model is shown.</p> : null}
  </div>;
}
