import { build } from "vite";
import react from "@vitejs/plugin-react";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const demo = process.argv[2] === "--demo";
const output = resolve(process.argv[demo ? 3 : 2] || (demo ? "TALOS-Dashboard.html" : "TALOS-Review.html"));
const title = demo ? "Offline dashboard demo" : "Offline review";
const license = await readFile(new URL("../public/fonts/dm-sans-OFL.txt", import.meta.url), "utf8");
const model = await readFile(new URL("../public/models/talos-assembly.glb", import.meta.url));
const bundle = await build({
  configFile: false,
  plugins: [react()],
  publicDir: false,
  define: { TALOS_INLINE_CAD: "globalThis.TALOS_INLINE_CAD" },
  build: {
    write: false, cssCodeSplit: false, target: "es2022", assetsInlineLimit: 256000,
    rollupOptions: { input: demo ? "tools/control-preview.jsx" : "tools/field-review.jsx", output: { format: "iife", inlineDynamicImports: true } },
  },
});
const chunks = bundle.output.filter(item => item.type === "chunk");
const styles = bundle.output.filter(item => item.fileName.endsWith(".css"));
if (chunks.length !== 1 || styles.length !== 1 ||
    Object.keys(chunks[0].modules).some(name => /firebase|robotApi|authApi|usbPoseStream/i.test(name)))
  throw new Error("Expected one offline program, no device or cloud code, and one stylesheet.");
if (/firebaseio|firebaseapp\.com|googleapis\.com|navigator\.serial|navigator\.modelContext/.test(chunks[0].code)
  || /url\((?!["']?data:)/i.test(styles[0].source)) throw new Error("Found an external dependency in the offline file.");
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src blob: data:; connect-src data: blob:; base-uri 'none'; form-action 'none'">
<title>TALOS ONE · ${title}</title>
<style>${styles[0].source}</style></head>
<body><div id="root"></div><noscript>Enable JavaScript to inspect the recorded data.</noscript>
<template id="font-licenses">${license.replaceAll("&", "&amp;").replaceAll("<", "&lt;")}</template>
<script>globalThis.TALOS_INLINE_CAD="data:model/gltf-binary;base64,${model.toString("base64")}";</script>
<script>${chunks[0].code.replace(/<\/script/gi, "<\\/script")}</script></body></html>`;
await writeFile(output, html);
console.log(title, output, Buffer.byteLength(html), "bytes");
