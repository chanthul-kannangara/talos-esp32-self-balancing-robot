import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { createDisplayWheel } from "./cadHardware";
import { createCadLegRig } from "./cadLegRig";
import { disposeModel, fitAssembly, lightAssembly, loadCadAssembly } from "./cadStudio";
import RobotDiagram from "./RobotDiagram";

export default function RobotModel({ paused = false }) {
  const containerRef = useRef(null);
  const pausedRef = useRef(paused);
  const updatePlaybackRef = useRef(null);
  const [renderState, setRenderState] = useState("loading");

  useEffect(() => {
    pausedRef.current = paused;
    updatePlaybackRef.current?.();
  }, [paused]);

  useEffect(() => {
    const container = containerRef.current;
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
    renderer.toneMappingExposure = 1.45;
    renderer.domElement.setAttribute("aria-hidden", "true");
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 30);
    const assembly = new THREE.Group();
    scene.add(assembly);
    lightAssembly(scene);

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const displayWheels = [];
    let disposed = false;
    let failed = false;
    let loaded = false;
    let inView = true;
    const direction = new THREE.Vector3(-1, 0.42, 0.85).normalize();
    const target = new THREE.Vector3(0, -0.095, 0);
    let frameCamera;
    let distance = 0;
    let previousFrame = 0;
    let animationTime = 0;

    const render = () => {
      if (disposed || failed || !frameCamera) return;
      distance = frameCamera(direction, distance);
      renderer.render(scene, camera);
    };

    const resize = () => {
      const width = container.clientWidth;
      const height = container.clientHeight;
      if (!width || !height || disposed || failed) return;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      distance = 0;
      camera.updateProjectionMatrix();
      render();
    };

    const animate = (timestamp) => {
      if (timestamp - previousFrame < 1000 / 30) return;
      const elapsed = previousFrame ? Math.min((timestamp - previousFrame) / 1000, 0.07) : 0;
      previousFrame = timestamp;
      animationTime += elapsed;
      assembly.rotation.y = Math.sin(animationTime * 0.38) * 0.18;
      assembly.rotation.z = Math.sin(animationTime * 0.8) * 0.025;
      displayWheels.forEach((wheel) => {
        wheel.rotation.z = Math.sin(animationTime * 0.8) * 0.14;
      });
      render();
    };

    const updatePlayback = () => {
      if (disposed || failed) return;
      previousFrame = 0;
      const canAnimate = loaded && inView && !document.hidden && !pausedRef.current && !reducedMotion.matches;
      container.dataset.playback = canAnimate ? "playing" : reducedMotion.matches ? "reduced-motion" : pausedRef.current ? "paused" : "idle";
      renderer.setAnimationLoop(canAnimate ? animate : null);
      if (inView && !document.hidden) render();
    };
    updatePlaybackRef.current = updatePlayback;

    const onContextLost = (event) => {
      event.preventDefault();
      failed = true;
      renderer.setAnimationLoop(null);
      if (!disposed) setRenderState("fallback");
    };
    renderer.domElement.addEventListener("webglcontextlost", onContextLost);
    document.addEventListener("visibilitychange", updatePlayback);
    reducedMotion.addEventListener("change", updatePlayback);
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);
    const intersectionObserver = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      updatePlayback();
    });
    intersectionObserver.observe(container);
    resize();

    async function loadAssembly() {
      try {
        const { model } = await loadCadAssembly();
        if (disposed || failed) {
          disposeModel(model);
          return;
        }
        assembly.add(model);

        for (const side of ["left", "right"]) {
          const rig = createCadLegRig(model, side, createDisplayWheel);
          rig.alignReference();
          displayWheels.push(rig.wheel);
        }

        const bounds = new THREE.Box3().setFromObject(assembly);
        const center = bounds.getCenter(new THREE.Vector3());
        const scale = 2 / bounds.getSize(new THREE.Vector3()).y;
        assembly.children.forEach((child) => child.position.sub(center));
        assembly.scale.setScalar(scale);
        frameCamera = fitAssembly(assembly, camera, target);
        loaded = true;
        setRenderState("ready");
        resize();
        updatePlayback();
      } catch (error) {
        if (disposed || error.name === "AbortError") return;
        failed = true;
        renderer.setAnimationLoop(null);
        setRenderState("fallback");
      }
    }
    loadAssembly();

    return () => {
      disposed = true;
      updatePlaybackRef.current = null;
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      document.removeEventListener("visibilitychange", updatePlayback);
      reducedMotion.removeEventListener("change", updatePlayback);
      renderer.domElement.removeEventListener("webglcontextlost", onContextLost);
      renderer.setAnimationLoop(null);
      disposeModel(assembly);
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  return (
    <div className={`robot-model robot-model--${renderState}`} role="img" aria-label={renderState === "ready" ? "TALOS 3D CAD preview with illustrative wheels" : "TALOS robot illustration"} data-render-state={renderState}>
      <div className="robot-model__canvas" ref={containerRef} />
      {renderState !== "ready" ? <RobotDiagram animated={!paused} extension={40} /> : null}
    </div>
  );
}
