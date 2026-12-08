#!/usr/bin/env node
// WebGL: настоящие GPU-проходы, включая карты теней; свой Chrome и профиль.
// node tools/bench/gl.mjs [путь/к/project.json]
// GL_BENCH_CAMERA='{"at":{"x":0,"y":0,"z":1600},"yaw":0,"pitch":0}'
// GL_BENCH_RATIO=2 GL_BENCH_MOTION=1 — адаптация на настоящих последовательных кадрах.
// GL_BENCH_SIZE='{"width":1600,"height":1000}' — ракурс и размер кадра.
// GL_BENCH_IMAGE=/tmp/after.png — снимок, GL_BENCH_COMPARE=/tmp/before.png —
// пиксельная сверка того же последнего кадра. Исходный объект не меняется.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromePath } from "../schemeSheets.mjs";
import { BENCH_SCENES } from "./scenes.mjs";
const root = fileURLToPath(new URL("../../", import.meta.url));
const port = 8476;
const input = process.argv[2] ? JSON.parse(readFileSync(resolve(process.argv[2]), "utf8")) : BENCH_SCENES.flat().project;
let result;
const types = { ".js": "text/javascript", ".mjs": "text/javascript", ".html": "text/html" };
const server = createServer(async (req, res) => {
  if (req.url === "/result") {
    let body = "";
    for await (const chunk of req) body += chunk;
    result = JSON.parse(body);
    if (process.env.GL_BENCH_IMAGE && result.image) writeFileSync(process.env.GL_BENCH_IMAGE, Buffer.from(result.image.split(",")[1], "base64"));
    delete result.image;
    res.end("ok");
    return;
  }
  if (req.url === "/compare.png" && process.env.GL_BENCH_COMPARE) { res.setHeader("content-type", "image/png"); res.end(readFileSync(process.env.GL_BENCH_COMPARE)); return; }
  if (req.url === "/input.json") { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ project: input, fastLight: process.env.GL_BENCH_FAST === "1", motion: process.env.GL_BENCH_MOTION === "1", ratio: Number(process.env.GL_BENCH_RATIO) || 1, camera: process.env.GL_BENCH_CAMERA ? JSON.parse(process.env.GL_BENCH_CAMERA) : null, compare: Boolean(process.env.GL_BENCH_COMPARE), size: process.env.GL_BENCH_SIZE ? JSON.parse(process.env.GL_BENCH_SIZE) : null })); return; }
  const path = req.url === "/" ? "/tools/bench/gl.html" : req.url;
  if (!/^\/(src\/|web\/vendor\/three\/|tools\/bench\/gl.html$)/.test(path) || path.includes("..")) { res.writeHead(404).end(); return; }
  try { res.setHeader("content-type", types[extname(path)] || "application/octet-stream"); res.setHeader("cache-control", "no-store"); res.end(readFileSync(path === "/src/volumeGl.js" && process.env.GL_BENCH_RENDERER ? process.env.GL_BENCH_RENDERER : path === "/src/volumeGlLighting.js" && process.env.GL_BENCH_LIGHTING ? process.env.GL_BENCH_LIGHTING : join(root, path))); }
  catch { res.writeHead(404).end(); }
});
await new Promise((done, fail) => { server.once("error", fail); server.listen(port, "127.0.0.1", done); });
const profile = mkdtempSync(join(tmpdir(), "scheme-gl-bench-"));
const chrome = spawn(chromePath(), ["--headless=new", "--no-first-run", "--no-default-browser-check", "--user-data-dir=" + profile, "--remote-debugging-port=9476", `http://127.0.0.1:${port}/`], { stdio: "ignore" });
try {
  for (let at = 0; at < 1200 && !result; at++) await new Promise((done) => setTimeout(done, 250));
  if (!result) throw new Error("Нет ответа стенда за 5 минут");
  if (result.error) throw new Error(result.error);
  console.log(JSON.stringify(result, null, 2));
} finally {
  const gone = new Promise((done) => chrome.once("exit", done));
  chrome.kill();
  await Promise.race([gone, new Promise((done) => setTimeout(done, 5000))]);
  server.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
