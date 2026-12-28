import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const imagesDir = process.env.VIZ_SCREENSHOT_DIR || path.join(rootDir, "images");
const tmpRoot = path.join(rootDir, "tmp");
const chromeCandidates = [
  process.env.CHROME_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"
].filter(Boolean);
const chromePath = chromeCandidates.find(existsSync);
if (!chromePath) throw new Error("找不到 Chrome 或 Edge，请设置 CHROME_PATH");

const port = 12300 + Math.floor(Math.random() * 1000);
const pageUrl = pathToFileURL(path.join(rootDir, "index.html")).href;

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const runtimeErrors = [];
let socket = null;
let nextId = 1;
const pending = new Map();

async function waitForDebugger() {
  let lastError = null;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (response.ok) {
        const pages = await response.json();
        const page = pages.find((item) => item.type === "page");
        if (page) return page;
      }
    } catch (error) {
      lastError = error;
    }
    await sleep(100);
  }
  throw new Error("浏览器调试端口未就绪：" + (lastError?.message || "超时"));
}

export function rpc(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId;
    nextId += 1;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
}

export async function evaluate(expression) {
  const response = await rpc("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true
  });
  if (response.exceptionDetails) {
    throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
  }
  return response.result?.value;
}

export async function frames() {
  await evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
  await sleep(60);
}

async function openPage() {
  const page = await waitForDebugger();
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  socket.addEventListener("message", function (event) {
    const message = JSON.parse(String(event.data));
    if (message.id && pending.has(message.id)) {
      const handlers = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) handlers.reject(new Error(message.error.message));
      else handlers.resolve(message.result || {});
      return;
    }
    if (message.method === "Runtime.exceptionThrown") {
      runtimeErrors.push(message.params.exceptionDetails.text + ": " +
        (message.params.exceptionDetails.exception?.description || ""));
    }
    if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") {
      runtimeErrors.push(message.params.args.map((arg) => arg.value || arg.description || "").join(" "));
    }
    if (message.method === "Log.entryAdded" && message.params.entry.level === "error") {
      runtimeErrors.push(message.params.entry.text);
    }
  });

  await rpc("Runtime.enable");
  await rpc("Page.enable");
  await rpc("Log.enable");
  await rpc("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1100,
    deviceScaleFactor: 1,
    mobile: false
  });

  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (await evaluate("document.readyState === 'complete' && !!document.querySelector('.vital-rates')")) break;
    await sleep(100);
  }
}

export async function saveScreenshot(fileName, clip, captureBeyondViewport = true) {
  const shot = await rpc("Page.captureScreenshot", { format: "png", clip, captureBeyondViewport });
  writeFileSync(path.join(imagesDir, fileName), Buffer.from(shot.data, "base64"));
}

export async function runInBrowser(task) {
  mkdirSync(imagesDir, { recursive: true });
  mkdirSync(tmpRoot, { recursive: true });
  const tempDir = mkdtempSync(path.join(tmpRoot, "chrome-"));
  const chrome = spawn(chromePath, [
    "--headless=new",
    "--disable-gpu",
    "--disable-background-networking",
    "--disable-dev-shm-usage",
    "--no-first-run",
    "--remote-debugging-port=" + port,
    "--user-data-dir=" + tempDir,
    "--window-size=1440,1100",
    pageUrl
  ], { stdio: "ignore" });
  try {
    await openPage();
    await task(runtimeErrors);
  } catch (error) {
    if (runtimeErrors.length) console.error("Runtime errors:\n" + runtimeErrors.join("\n"));
    throw error;
  } finally {
    try { socket?.close(); } catch {}
    try { chrome.kill(); } catch {}
    await sleep(200);
    try { rmSync(tempDir, { recursive: true, force: true, maxRetries: 3 }); } catch {}
  }
}
