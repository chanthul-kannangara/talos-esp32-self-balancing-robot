import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { createDisplayWheel } from "../src/components/cadHardware.js";
import { disposeModel, fitAssembly, loadCadAssembly } from "../src/components/cadStudio.js";
import { createCadLegRig } from "../src/components/cadLegRig.js";

const bytes = readFileSync(new URL("../public/models/talos-assembly.glb", import.meta.url));
const originalFetch = globalThis.fetch;
let requests = 0;
globalThis.fetch = async path => {
  assert.equal(path, "/models/talos-assembly.glb");
  requests += 1;
  return requests === 1 ? new Response(null, { status: 503 }) : new Response(bytes);
};
try {
  await assert.rejects(loadCadAssembly(), /unavailable/);
  const [primary, secondary] = await Promise.all([loadCadAssembly(), loadCadAssembly()]);
  assert.equal(requests, 2);
  assert.equal(primary.partCount, 13);
  const first = primary.model.getObjectByName("Head-1");
  const second = secondary.model.getObjectByName("Head-1");
  first.position.y += 1;
  assert.notEqual(first.position.y, second.position.y);
  assert.notEqual(first.geometry, second.geometry);
  assert.notEqual(first.material, second.material);
  disposeModel(primary.model);
  assert.ok(createCadLegRig(secondary.model, "left", createDisplayWheel).setBend(25));
  disposeModel(secondary.model);
} finally {
  globalThis.fetch = originalFetch;
}
const model = (await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), "")).scene;
const originals = [];
model.traverse((part) => {
  if (part.isMesh) originals.push({ part, position: part.position.clone(), quaternion: part.quaternion.clone(), geometry: part.geometry });
});
assert.equal(originals.length, 13);
const rigs = ["left", "right"].map(side => createCadLegRig(model, side, createDisplayWheel));
let worstMismatch = 0;
function verifyMates(rig) {
  const [upper, lower, support, supportClip, wheelClip] = rig.names.map(name => model.getObjectByName(name));
  const point = (part, vertical) => part.localToWorld(new THREE.Vector3(0, vertical, 0));
  const mate = (first, second) => {
    const mismatch = Math.hypot(first.x - second.x, first.y - second.y);
    worstMismatch = Math.max(worstMismatch, mismatch);
    assert.ok(mismatch < 0.000005, rig.names[0] + " bore mismatch: " + mismatch);
  };
  mate(point(upper, 0), point(lower, -0.02481));
  mate(point(support, -0.0257875636), point(lower, 0));
  mate(point(upper, 0), point(wheelClip, 0));
  mate(point(upper, 0.051332348003), point(wheelClip, -0.05133));
  mate(point(support, -0.0257875636), point(supportClip, -0.007982839377));
  mate(point(support, -0.007994051306), point(supportClip, 0.009807160623));
  mate(point(lower, -0.12408), point(rig.wheel, 0));
  const side = rig.wheel.name.split("-")[0];
  for (const [name, owner, vertical] of [
    ["knee-M4", upper, 0], ["upper-retainer-M4", upper, 0.051332348003],
    ["support-retainer-M3", support, -0.007994051306], ["support-hip-M4", support, 0.077725948694],
    ["follower-M4", support, -0.0257875636],
  ]) mate(point(model.getObjectByName(side + "-" + name), 0), point(owner, vertical));
}

const wheel = createDisplayWheel();
const probe = new THREE.Vector3();
const instance = new THREE.Matrix4();
let maximumRadius = 0;
wheel.updateMatrixWorld(true);
wheel.traverse(part => {
  if (!part.isMesh) return;
  const positions = part.geometry.getAttribute("position");
  for (let repeat = 0; repeat < (part.count ?? 1); repeat++) {
    if (part.isInstancedMesh) part.getMatrixAt(repeat, instance);
    else instance.identity();
    for (let index = 0; index < positions.count; index++) {
      probe.fromBufferAttribute(positions, index).applyMatrix4(instance).applyMatrix4(part.matrixWorld);
      maximumRadius = Math.max(maximumRadius, Math.hypot(probe.x, probe.y));
    }
  }
});
assert.ok(Math.abs(maximumRadius - 0.0425) < 0.000002);
for (const rig of rigs) assert.equal(rig.applyReference(), true);
for (const { part, position, quaternion, geometry } of originals) {
  assert.ok(part.position.distanceTo(position) < 1e-7, `${part.name} reference position changed`);
  assert.ok(part.quaternion.toArray().every((value, index) => Math.abs(value - quaternion.toArray()[index]) < 1e-7), `${part.name} reference orientation changed`);
  assert.equal(part.geometry, geometry);
}
const results = [];
for (const [index, rig] of rigs.entries()) {
  const opposite = originals.filter(({ part }) => rigs[1 - index].names.includes(part.name));
  const before = opposite.map(({ part }) => ({ position: part.position.clone(), quaternion: part.quaternion.clone() }));
  const supportedAngles = [];
  for (let angle = 0; angle <= 160; angle += 1) {
    if (rig.setBend(angle)) {
      supportedAngles.push(angle);
      verifyMates(rig);
    }
    for (const [otherIndex, { part }] of opposite.entries()) {
      assert.ok(part.position.distanceTo(before[otherIndex].position) < 1e-10);
      assert.deepEqual(part.quaternion.toArray(), before[otherIndex].quaternion.toArray());
    }
  }
  assert.ok(supportedAngles.length >= 55);
  const hipHeight = rig.hipHeightMm(0);
  assert.ok(hipHeight > 234 && hipHeight < 237, "Unexpected hip height " + hipHeight);
  assert.ok(rig.hipHeightMm(15) < hipHeight);
  assert.equal(rig.hipHeightMm(140), null);
  assert.ok(rig.alignReference());
  verifyMates(rig);
  rig.restoreReference();
  results.push({ side: index === 0 ? "left" : "right", extendedHipHeightMm: hipHeight, referenceAngle: rig.referenceAngleDeg,
    estimatedExtendedAngle: rig.estimatedExtendedAngleDeg, supportedRange: [supportedAngles[0], supportedAngles.at(-1)], feasibleCount: supportedAngles.length });
}
for (const { part, position, quaternion } of originals) {
  assert.deepEqual(part.position.toArray(), position.toArray());
  assert.deepEqual(part.quaternion.toArray(), quaternion.toArray());
}
const camera = new THREE.PerspectiveCamera(32, 1, 0.01, 10);
const pivot = new THREE.Box3().setFromObject(model.getObjectByName("Head-1")).getCenter(new THREE.Vector3());
const robot = new THREE.Group();
model.position.sub(pivot);
robot.add(model);
const target = new THREE.Vector3(0, -0.095, 0);
const fit = fitAssembly(robot, camera, target);
const directions = [[-1, 0.35, 1.18], [-1, 0, 0], [0, 0, 1], [-1, 0.42, 0.85]];
let framingChecks = 0;
for (const [left, right, pitch, roll] of [[0, 0, 0, 0], [55, 55, 0, 0], [38, 5, 20, 15], [0, 50, -25, -20], [15, 15, 65, 8]]) {
  assert.ok(rigs[0].setBend(left) && rigs[1].setBend(right));
  robot.rotation.z = -THREE.MathUtils.degToRad(pitch);
  robot.rotation.x = THREE.MathUtils.degToRad(roll);
  for (const aspect of [0.64, 1, 1.85, 2.5]) {
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    for (const vector of directions) {
      fit(new THREE.Vector3(...vector).normalize());
      let extent = 0;
      robot.traverse(part => {
        if (!part.isMesh) return;
        const box = (part.isInstancedMesh ? part : part.geometry).boundingBox;
        for (let index = 0; index < 8; index++) {
          probe.set(index & 1 ? box.max.x : box.min.x, index & 2 ? box.max.y : box.min.y, index & 4 ? box.max.z : box.min.z);
          probe.applyMatrix4(part.matrixWorld).project(camera);
          assert.ok(Math.abs(probe.z) <= 1, part.name + " clipped by camera depth");
          extent = Math.max(extent, Math.abs(probe.x), Math.abs(probe.y));
        }
      });
      assert.ok(extent <= 0.936 && extent >= 0.934, "Invalid projected CAD bounds " + extent);
      framingChecks += 1;
    }
  }
}
console.log(JSON.stringify({ framingChecks, structuralParts: originals.length, maxBoreMismatchMm: worstMismatch * 1000, wheelDiameterMm: maximumRadius * 2000, referencePreserved: true, independentLegs: true, results }, null, 2));
