import { createInterface } from "node:readline";

const databaseURL = process.env.TALOS_BRIDGE_DATABASE_URL;
if (!databaseURL || !/^https:\/\/[a-z0-9.-]+\/?$/i.test(databaseURL)) {
  throw new Error("Set TALOS_BRIDGE_DATABASE_URL to a dedicated legacy test database.");
}
const statusUrl = new URL("/robot/status.json", databaseURL);
const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });

for await (const line of lines) {
  if (!line.trim()) continue;
  try {
    const response = await fetch(statusUrl, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: line,
    });
    if (!response.ok) {
      console.error(`Firebase HTTP ${response.status}: ${await response.text()}`);
    }
  } catch (error) {
    console.error(`Firebase update failed: ${error.message}`);
  }
}
