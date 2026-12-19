import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

export function lightAssembly(scene) {
  const key = new THREE.DirectionalLight(0xfff9f3, 5);
  key.position.set(-4, 6, 2);
  const edge = new THREE.DirectionalLight(0xc8dcff, 5.8);
  edge.position.set(2, 3, -4);
  const fill = new THREE.DirectionalLight(0xdee3ff, 1.35);
  fill.position.set(-3, -1, -5);
  scene.add(new THREE.HemisphereLight(0xf4f8ff, 0x888da1, 3.2), key, edge, fill);
}

let assemblySource;

async function readAssembly() {
  const response = await fetch(typeof TALOS_INLINE_CAD === "string" ? TALOS_INLINE_CAD : "/models/talos-assembly.glb");
  if (!response.ok) throw new Error("CAD assembly unavailable");
  const { scene } = await new GLTFLoader().parseAsync(await response.arrayBuffer(), "/models/");
  let partCount = 0;
  scene.traverse(part => { if (part.isMesh) partCount += 1; });
  if (partCount !== 13) throw new Error("Unexpected CAD assembly");
  return { scene, partCount };
}

export async function loadCadAssembly() {
  assemblySource ??= readAssembly().catch(error => {
    assemblySource = undefined;
    throw error;
  });
  const { scene, partCount } = await assemblySource;
  const model = scene.clone(true);
  const shell = new THREE.MeshStandardMaterial({ color: 0x222836, roughness: 0.43, metalness: 0.2 });
  const links = new THREE.MeshStandardMaterial({ color: 0x47536b, roughness: 0.39, metalness: 0.31 });
  model.traverse(part => {
    if (!part.isMesh) return;
    part.geometry = part.geometry.clone();
    part.material = /Head|Face/.test(part.name) ? shell : links;
  });
  return { model, partCount };
}

export function disposeModel(model) {
  const geometries = new Set();
  const materials = new Set();
  model.traverse((object) => {
    if (object.isInstancedMesh) object.dispose();
    if (object.geometry) geometries.add(object.geometry);
    const objectMaterials = Array.isArray(object.material) ? object.material : [object.material];
    objectMaterials.filter(Boolean).forEach((material) => materials.add(material));
  });
  geometries.forEach((geometry) => geometry.dispose());
  materials.forEach((material) => {
    Object.values(material).forEach((value) => {
      if (value?.isTexture) value.dispose();
    });
    material.dispose();
  });
}

export function fitAssembly(model, camera, target) {
  const bounds = [];
  model.traverse(part => {
    if (!part.isMesh) return;
    const source = part.isInstancedMesh ? part : part.geometry;
    if (!source.boundingBox) source.computeBoundingBox();
    const { min, max } = source.boundingBox;
    const corners = [];
    for (const horizontal of [min.x, max.x])
      for (const vertical of [min.y, max.y])
        for (const depth of [min.z, max.z])
          corners.push(new THREE.Vector3(horizontal, vertical, depth));
    bounds.push({ part, corners });
  });
  const view = new THREE.Matrix4();
  const relative = new THREE.Matrix4();
  const projected = new THREE.Vector3();
  return (direction, minimumDistance = 0) => {
    model.updateMatrixWorld(true);
    camera.position.copy(target).add(direction);
    camera.lookAt(target);
    camera.position.copy(target);
    camera.updateMatrixWorld();
    view.copy(camera.matrixWorldInverse);
    const vertical = 0.935 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const horizontal = vertical * camera.aspect;
    let distance = minimumDistance;
    for (const { part, corners } of bounds) {
      relative.multiplyMatrices(view, part.matrixWorld);
      for (const point of corners) {
        projected.copy(point).applyMatrix4(relative);
        distance = Math.max(distance, projected.z + Math.max(camera.near,
          Math.abs(projected.x) / horizontal, Math.abs(projected.y) / vertical));
      }
    }
    camera.position.addScaledVector(direction, distance);
    camera.updateMatrixWorld();
    return distance;
  };
}
