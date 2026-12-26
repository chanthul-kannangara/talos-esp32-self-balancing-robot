import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { initializeApp, deleteApp } from "firebase/app";
import { connectDatabaseEmulator, get, getDatabase, goOffline, ref, set, update } from "firebase/database";
import { actionPatch, createActionRequest } from "../src/services/controlProtocol.mjs";

const host = "127.0.0.1";
const project = "demo-talos";
const cache = join(homedir(), ".cache", "firebase", "emulators");
const jar = process.env.DATABASE_EMULATOR_JAR || join(cache,
  (await readdir(cache)).filter(file => /^firebase-database-emulator-v[0-9.]+\.jar$/.test(file)).sort().at(-1));
const socket = createServer();
await new Promise(resolve => socket.listen(0, host, resolve));
const port = socket.address().port;
await new Promise(resolve => socket.close(resolve));
const server = spawn(process.env.JAVA_BIN || "java", ["-jar", jar, "--host", host, "--port", String(port)],
  { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
let log = "";
server.stderr.on("data", data => { log = (log + data).slice(-1000); });
const apps = [];
const origin = "http://" + host + ":" + port;
const deadline = setTimeout(() => { server.kill(); process.exit(1); }, 40000);

function client(uid) {
  const app = initializeApp({ projectId: project, databaseURL: origin + "?ns=" + project }, uid || "anonymous");
  const database = getDatabase(app);
  connectDatabaseEmulator(database, host, port, uid ? { mockUserToken: { sub: uid } } : {});
  apps.push({ app, database });
  return path => ref(database, path);
}

async function setup(path, body) {
  const response = await fetch(origin + "/" + path + ".json?ns=" + project, {
    method: "PUT", headers: { "Content-Type": "application/json", Authorization: "Bearer owner" }, body,
  });
  assert.equal(response.ok, true, await response.text());
}

try {
  for (let retry = 0; retry < 100; retry++) {
    if (server.exitCode !== null) throw Error(log);
    try { await fetch(origin + "/.json?ns=" + project); break; }
    catch { await delay(150); }
  }
  await setup(".settings/rules", await readFile(new URL("../database.secure.rules.json", import.meta.url), "utf8"));
  await setup("talosRoles", JSON.stringify({ laptop: "operator", esp: "device" }));
  const operator = client("laptop");
  const device = client("esp");
  const other = client("other");
  const anonymous = client();
  const status = "robot/status";
  const control = "robot/control";
  const deny = task => assert.rejects(task, /permission[ _]denied/i);
  await set(device(status), { online: true, updatedAt: Date.now() });
  await update(device(status), { tilt: -1.2 });
  assert.equal((await get(operator("robot"))).val().status.tilt, -1.2);
  await update(operator(control), { speed: 100 });
  for (const clientRef of [anonymous, other]) {
    await deny(get(clientRef(control)));
    await deny(get(clientRef("robot")));
    await deny(update(clientRef(status), { online: true }));
    // Use a valid payload so only the caller's role can cause the denial.
    await deny(update(clientRef(control), { speed: 100 }));
    await deny(set(clientRef("talosRoles/other"), "operator"));
  }
  await deny(update(operator(status), { online: false }));
  await deny(update(device(control), { speed: 100 }));
  await deny(get(device("robot")));
  await deny(set(operator("talosRoles/laptop"), "device"));
  await deny(update(operator(control), { armed: true }));
  await deny(update(operator(control), { postureCommand: { id: "legacy", action: "capture-bent" } }));
  await deny(update(operator(control), { speed: 101 }));
  await deny(update(operator(control), { actionRequest: { action: "stand" } }));
  const frame = { online: true, controlUpdatedAt: Date.now(), controlBootId: 7, controlUptimeMs: 10,
    controlSafetyEpoch: 0, firmware: "talos-control-v18-candidate", controlProtocolVersion: 2 };
  for (const action of ["hold-current", "stand", "balance", "capture-extended", "capture-bent", "height", "joint", "off"]) {
    const request = createActionRequest(frame, action, { left: 2, right: 3, position: 60, speed: 5 });
    await update(operator(control), actionPatch(request));
    assert.equal((await get(device(control))).val().actionRequest.id, request.id);
  }
  await update(operator(control), actionPatch(null));
  const stopped = (await get(device(control))).val();
  assert.equal(stopped.armed, false);
  assert.equal(stopped.actionRequest, undefined);
  console.log("PASS: local emulator roles, no anonymous access, device-only status, operator actions, capture, legacy rejection and All off");
} finally {
  clearTimeout(deadline);
  for (const { app, database } of apps) { goOffline(database); await deleteApp(app); }
  server.kill();
}
