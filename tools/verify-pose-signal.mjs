import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { cloudPoseSignal, poseReadout } from "../src/services/poseSignal.js";

const now = 1800000000000;
const sample = { online: true, state: "sensor-fault", imuSampleHealthy: true, tilt: 0.7 };
for (const [age, expected] of [[0, "live"], [2999, "live"], [3000, "delayed"],
  [15000, "delayed"], [15001, "offline"], [-1001, "clock"]]) {
  const signal = cloudPoseSignal({ ...sample, updatedAt: now - age }, now);
  assert.equal(signal, expected);
  const monitor = poseReadout({ ...sample, poseSignal: signal, online: signal === "live" });
  assert.equal(monitor.pitch, ["live", "delayed"].includes(expected) ? 0.7 : null);
  assert.equal(monitor.latched, ["live", "delayed"].includes(expected));
  if (expected === "delayed") assert.equal(monitor.label, "Cloud delayed");
}
assert.equal(cloudPoseSignal({ online: true, updatedAt: 0 }, now), "waiting");
assert.equal(cloudPoseSignal({ online: false, updatedAt: now }, now), "offline");
assert.equal(poseReadout({ ...sample, tilt: undefined }).pitch, null);
assert.equal(poseReadout({ ...sample, poseTransport: "usb", online: false }).label, "USB feed stale");
assert.equal(poseReadout({ ...sample, poseTransport: "usb" }).latched, false);
const badSample = poseReadout({ ...sample, roll: 6.3, imuSampleHealthy: false });
assert.equal(badSample.pitch, null);
assert.equal(badSample.roll, null);
assert.equal(poseReadout({ ...sample, roll: -4.3 }).roll, -4.3);
const server = await createServer({
  // Only render JSX on the server. The dev React plugin prebundles browser dependencies.
  configFile: false,
  esbuild: { jsx: "automatic" },
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
  appType: "custom",
});
try {
  const { default: Panel } = await server.ssrLoadModule("/src/components/AttitudePanel.jsx");
  const display = (overrides) => renderToStaticMarkup(React.createElement(Panel, {
    status: { ...sample, firmware: "talos-stable-control-v17", poseTransport: "cloud", ...overrides }, active: false,
  }));
  assert.match(display({}), /earlier IMU fault/);
  const delayed = display({ online: false, poseSignal: "delayed" });
  assert.match(delayed, /Cloud delayed/);
  assert.match(delayed, /Last reported tilt/);
  assert.match(delayed, /0\.7<small>/);
  assert.match(delayed, /Last angles shown; animation paused/);
  assert.match(display({ online: false, poseSignal: "offline" }), /No cloud signal/);
} finally { await server.close(); }
console.log("PASS: live, delayed, offline, no timestamp, future clock, USB staleness and latched IMU display");
