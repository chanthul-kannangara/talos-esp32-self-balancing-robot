import assert from "node:assert/strict";
import { setImmediate as tick } from "node:timers/promises";
import { imuIssue } from "../src/services/robotHealth.js";
import { poseReadout } from "../src/services/poseSignal.js";
import { parseUsbPose } from "../src/services/poseTelemetry.js";
import { openUsbPoseStream, usbPoseAvailable } from "../src/services/usbPoseStream.js";

const packet = {
  talosPose: 1, boot: 409, seq: 0, us: 4294967295, a: [-1.2, 3.2, -0.1, 0],
  e: [3616, 642, 39, 39, 4, 3], c: [0, 0, 0, 1, 1], m: [1500, 1500, 1500, 1500],
  h: [2, 1, 0, 0, 0], hz: 500, p: 0,
};
const encode = changes => JSON.stringify({ ...packet, ...changes }) + "\n";
assert.equal(parseUsbPose(encode({})).encodersHealthy, true);
assert.equal(parseUsbPose(encode({ b: [0, 1] })).encodersHealthy, false);
const latched = parseUsbPose(encode({ f: "imu-motion", b: [1, 1] }));
assert.equal(latched.imuSampleHealthy, true);
assert.equal(poseReadout(latched).latched, true);
assert.match(imuIssue(latched), /varied.*latched/);
for (const invalid of [
  { boot: -1 }, { seq: 0x100000000 }, { a: [0, 1, 2] }, { m: [0, 1000, 1500, 1500] },
  { e: [4200, 99, 39, 39, 4, 4] }, { b: [true, true] }, { f: 1 }, { f: "unrecognized" },
  { c: [0, 0, 0, 0, 1] }, { h: [0, 1, 0, 1, 2] },
]) assert.equal(parseUsbPose(encode(invalid)), null);
let clock = 0;
let pulse;
let selected;
const serial = new EventTarget();
serial.requestPort = async () => selected;
Object.defineProperty(globalThis, "navigator", { configurable: true, value: { serial } });
Object.defineProperty(globalThis, "performance", { configurable: true, value: { now: () => clock } });
globalThis.window = { isSecureContext: false, setTimeout, clearTimeout,
  setInterval: callback => { pulse = callback; return 1; }, clearInterval: () => { pulse = undefined; } };
assert.equal(usbPoseAvailable(), false);
window.isSecureContext = true;
assert.equal(usbPoseAvailable(), true);
async function mockStream() {
  let feed;
  let finished = 0;
  let closed = 0;
  const frames = [], errors = [], commands = [];
  selected = {
    open: async options => assert.equal(options.baudRate, 115200),
    setSignals: async signals => assert.deepEqual(signals, { dataTerminalReady: false, requestToSend: false }),
    readable: new ReadableStream({ start(controller) { feed = controller; } }),
    writable: new WritableStream({ write(chars) { commands.push(new TextDecoder().decode(chars).trim()); } }),
    close: async () => { closed++; },
  };
  const stream = await openUsbPoseStream({ onFrame: frame => frames.push(frame),
    onError: error => errors.push(error), onClose: () => { finished++; } });
  return {
    frames, errors, commands,
    async push(text) { feed.enqueue(new TextEncoder().encode(text)); await tick(); },
    async finish() {
      await stream.close();
      await stream.close();
      assert.equal(closed, 1);
      assert.equal(finished, 1);
      assert.equal(stream.closed, true);
      assert.equal(pulse, undefined);
      assert.equal(commands[0], "pose-stream on");
      assert.equal(commands.at(-1), "pose-stream off");
      assert.ok(commands.every(command => /^pose-stream (on|off)$/.test(command)));
    },
  };
}
const active = await mockStream();
const fragmented = encode({ seq: 0xfffffffe });
await active.push("booting\r\n" + fragmented.slice(0, 20));
assert.equal(active.frames.length, 0);
await active.push(fragmented.slice(20));
await active.push(encode({ seq: 0xffffffff }) + encode({ seq: 0 }) + encode({ seq: 0xffffffff }));
await active.push(encode({ seq: 0 }));
// A repeated sequence number is valid only across a boot change.
await active.push(encode({ seq: 0, boot: 410, f: "imu-timeout" }));
assert.deepEqual(active.frames.map(frame => [frame.poseBootId, frame.poseSequence]),
  [[409, 0xfffffffe], [409, 0], [410, 0]]);
assert.equal(active.frames.at(-1).usbImuFault, true);
clock = 2500;
pulse();
await tick();
assert.deepEqual(active.commands, ["pose-stream on", "pose-stream on"]);
clock = 3001;
pulse();
await active.finish();
assert.match(active.errors[0], /stalled/);
for (const bytes of ["", "not telemetry\n"]) {
  const quiet = await mockStream();
  if (bytes) await quiet.push(bytes);
  clock += 10000;
  pulse();
  await quiet.finish();
  assert.match(quiet.errors[0], bytes ? /none were valid/ : /No USB bytes/);
}
const manual = await mockStream();
await manual.finish();
assert.deepEqual(manual.errors, []);
console.log("PASS: synthetic USB only, split frames, latest sample, sequence wrap, reboot, timeouts, clean close and fault latch");
