import * as THREE from "three";

export const axleOffset = -0.12408;
export const tireRadius = 0.0425;
export const bores = {
  driveHip: 0.1, driveRetainer: 0.051332348003, driveKnee: 0,
  supportHip: 0.077725948694, supportRetainer: -0.007994051306, follower: -0.0257875636,
  supportClip: -0.007982839377, supportClipRetainer: 0.009807160623,
  driveClipRetainer: -0.05133, lowerKnee: -0.02481,
};

function axialCylinder(radius, depth, material, segments = 24) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, depth, segments), material);
  mesh.rotation.x = Math.PI / 2;
  return mesh;
}

export function addPinHeads(upper, support, side) {
  const hex = new THREE.MeshStandardMaterial({ color: 0xd6a35c, metalness: 0.52, roughness: 0.35 });
  const silver = new THREE.MeshStandardMaterial({ color: 0xc4ccd3, metalness: 0.6, roughness: 0.32 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x18212a });
  const pins = [
    [upper, "knee", bores.driveKnee, -0.015, 4, false],
    [upper, "upper-retainer", bores.driveRetainer, -0.015, 4, true],
    [support, "support-hip", bores.supportHip, 0.016, 4, false],
    [support, "follower", bores.follower, 0.025, 4, false],
    [support, "support-retainer", bores.supportRetainer, 0.025, 3, true],
  ];
  for (const [parent, role, vertical, face, diameter, socket] of pins) {
    const direction = Math.sign(face);
    const depth = socket ? diameter * 0.001 : 0.0028;
    const head = axialCylinder(socket ? diameter * 0.0009 : 0.00404, depth, socket ? silver : hex, socket ? 16 : 6);
    head.name = side + "-" + role + "-M" + diameter;
    head.position.set(0, vertical, face + direction * depth / 2);
    parent.add(head);
    if (socket) {
      const recess = axialCylinder(diameter * 0.00043, 0.00025, dark, 6);
      recess.position.set(0, vertical, face + direction * depth);
      parent.add(recess);
    }
  }
}

export function createDisplayWheel() {
  const wheel = new THREE.Group();
  const tire = new THREE.MeshStandardMaterial({ color: 0x191f24, roughness: 0.9 });
  const metal = new THREE.MeshStandardMaterial({ color: 0xc3cfdf, roughness: 0.27, metalness: 0.52 });
  const inset = new THREE.MeshStandardMaterial({ color: 0x303d4b, roughness: 0.48 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xc19054, metalness: 0.56 });
  wheel.add(axialCylinder(tireRadius - 0.003, 0.034, tire, 56));
  const rows = 7;
  const around = 28;
  const tread = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0012, 0.00185, 0.0035, 7), tire, rows * around);
  const transform = new THREE.Object3D();
  const pegRadius = Math.sqrt(tireRadius ** 2 - 0.0012 ** 2) - 0.00175;
  for (let row = 0; row < rows; row++) {
    for (let index = 0; index < around; index++) {
      const angle = 2 * Math.PI * (index + (row % 2) / 2) / around;
      transform.position.set(Math.sin(angle) * pegRadius, Math.cos(angle) * pegRadius, (row - 3) * 0.0048);
      transform.rotation.set(0, 0, -angle);
      transform.updateMatrix();
      tread.setMatrixAt(row * around + index, transform.matrix);
    }
  }
  wheel.add(tread);
  for (const direction of [-1, 1]) {
    const disc = axialCylinder(0.029, 0.0008, inset, 48);
    disc.position.z = direction * 0.017;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.0288, 0.002, 10, 48), metal);
    rim.position.z = direction * 0.018;
    const hub = axialCylinder(0.007, 0.005, metal);
    hub.position.z = direction * 0.02;
    const shaft = axialCylinder(0.003, 0.004, brass, 12);
    shaft.position.z = direction * 0.022;
    const spokes = new THREE.InstancedMesh(new THREE.BoxGeometry(0.006, 0.024, 0.003), metal, 5);
    for (let index = 0; index < 5; index++) {
      const angle = index * Math.PI * 2 / 5;
      transform.position.set(Math.sin(angle) * 0.017, Math.cos(angle) * 0.017, direction * 0.0185);
      transform.rotation.set(0, 0, -angle);
      transform.updateMatrix();
      spokes.setMatrixAt(index, transform.matrix);
    }
    wheel.add(disc, rim, hub, shaft, spokes);
  }
  return wheel;
}
