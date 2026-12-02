import { spawn } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const imagesDir = path.join(rootDir, "images");
const tempDir = path.join(rootDir, "tmp", "chrome-figures-" + process.pid);
const candidates = [
  process.env.CHROME_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"
].filter(Boolean);
const chromePath = candidates.find(existsSync);
if (!chromePath) throw new Error("找不到 Chrome 或 Edge");

mkdirSync(imagesDir, { recursive: true });
mkdirSync(tempDir, { recursive: true });

const port = 13500 + Math.floor(Math.random() * 400);
const pageUrl = pathToFileURL(path.join(rootDir, "index.html")).href;
const chrome = spawn(chromePath, [
  "--headless=new",
  "--disable-gpu",
  "--no-sandbox",
  "--disable-background-networking",
  "--no-first-run",
  "--allow-file-access-from-files",
  "--remote-debugging-port=" + port,
  "--user-data-dir=" + tempDir,
  "--window-size=1440,1100",
  pageUrl
], { stdio: ["ignore", "ignore", "pipe"] });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let socket;
let nextId = 1;
const pending = new Map();

async function pageTarget() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (response.ok) {
        const targets = await response.json();
        const page = targets.find((item) => item.type === "page");
        if (page) return page;
      }
    } catch {}
    await sleep(100);
  }
  throw new Error("浏览器未启动");
}

function rpc(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const response = await rpc("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true
  });
  if (response.exceptionDetails) throw new Error(response.exceptionDetails.text);
  return response.result?.value;
}

async function main() {
  const page = await pageTarget();
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  socket.addEventListener("message", function (event) {
    const message = JSON.parse(String(event.data));
    if (!message.id || !pending.has(message.id)) return;
    const handlers = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) handlers.reject(new Error(message.error.message));
    else handlers.resolve(message.result || {});
  });

  await rpc("Runtime.enable");
  await rpc("Page.enable");
  await rpc("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1100,
    deviceScaleFactor: 1,
    mobile: false
  });
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (await evaluate("document.readyState === 'complete' && !!document.querySelector('#chart-trend svg')")) break;
    await sleep(100);
  }
  await evaluate("Viz.state.emit('year', 2023); true");
  await evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");

  const figures = [
    ["#chart-pyramid", "chart-pyramid.png"],
    ["#chart-compare", "chart-compare.png"],
    ["#chart-trend", "chart-trend.png"],
    ["#chart-age-structure", "chart-age-structure.png"]
  ];
  for (const [selector, fileName] of figures) {
    const box = await evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      el.scrollIntoView({behavior:'instant', block:'center'});
      const r = el.getBoundingClientRect();
      return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height };
    })()`);
    await sleep(120);
    const capture = await rpc("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: true,
      clip: { x: box.x, y: box.y, width: box.width, height: box.height, scale: 1 }
    });
    writeFileSync(path.join(imagesDir, fileName), Buffer.from(capture.data, "base64"));
    console.log(`[ok] images/${fileName}`);
  }
}

main()
  .catch((error) => {
    console.error(error.stack || error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    try { socket?.close(); } catch {}
    try { chrome.kill(); } catch {}
    await sleep(200);
    try { rmSync(tempDir, { recursive: true, force: true }); } catch {}
  });
