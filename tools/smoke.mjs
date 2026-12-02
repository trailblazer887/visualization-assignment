import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const imagesDir = path.join(rootDir, "images");
const tempDir = path.join(rootDir, "tmp", "chrome-smoke-" + process.pid);
const chromeCandidates = [
  process.env.CHROME_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"
].filter(Boolean);
const chromePath = chromeCandidates.find(existsSync);
if (!chromePath) throw new Error("找不到 Chrome 或 Edge，无法运行浏览器烟雾测试");

mkdirSync(tempDir, { recursive: true });
mkdirSync(imagesDir, { recursive: true });

const port = 12300 + Math.floor(Math.random() * 1000);
const pageUrl = pathToFileURL(path.join(rootDir, "index.html")).href;
const chrome = spawn(chromePath, [
  "--headless=new",
  "--disable-gpu",
  "--no-sandbox",
  "--disable-background-networking",
  "--disable-dev-shm-usage",
  "--no-first-run",
  "--allow-file-access-from-files",
  "--remote-debugging-port=" + port,
  "--user-data-dir=" + tempDir,
  "--window-size=1440,1100",
  pageUrl
], { stdio: ["ignore", "ignore", "pipe"] });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const passes = [];
const runtimeErrors = [];
let socket = null;
let nextId = 1;
const pending = new Map();

function pass(name) {
  passes.push(name);
}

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

function rpc(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId;
    nextId += 1;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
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

async function frames() {
  await evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
  await sleep(60);
}

async function screenshot(fileName) {
  const metrics = await rpc("Page.getLayoutMetrics");
  const size = metrics.cssContentSize;
  const capture = await rpc("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: true,
    clip: { x: 0, y: 0, width: size.width, height: size.height, scale: 1 }
  });
  writeFileSync(path.join(imagesDir, fileName), Buffer.from(capture.data, "base64"));
}

async function dragBrush() {
  await evaluate("document.querySelector('#chart-trend').scrollIntoView({behavior:'instant', block:'center'}); true");
  await sleep(350);
  await frames();
  const rect = await evaluate(`(() => {
    const r = document.querySelector('#chart-trend .trend-brush .overlay').getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height };
  })()`);
  const startX = rect.x + rect.width * 0.30;
  const endX = rect.x + rect.width * 0.55;
  const y = rect.y + rect.height * 0.48;
  await rpc("Input.dispatchMouseEvent", { type: "mousePressed", x: startX, y, button: "left", buttons: 1, clickCount: 1 });
  for (let step = 1; step <= 8; step += 1) {
    await rpc("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: startX + (endX - startX) * step / 8,
      y,
      button: "left",
      buttons: 1
    });
  }
  await rpc("Input.dispatchMouseEvent", { type: "mouseReleased", x: endX, y, button: "left", buttons: 0, clickCount: 1 });
  await frames();
}

async function main() {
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
    if (await evaluate("document.readyState === 'complete' && !!document.querySelector('#chart-trend svg')")) break;
    await sleep(100);
  }

  const initial = await evaluate(`(() => ({
    year: Viz.state.get().year,
    countryLines: document.querySelectorAll('#chart-compare .compare-series-item').length,
    rateLines: document.querySelectorAll('#chart-trend .rate-line').length,
    brush: !!document.querySelector('#chart-trend .trend-brush .overlay'),
    popKpi: document.querySelector('#kpi-pop').textContent.trim(),
    latest: Viz.data.latest(),
    china2022: (() => { const r = Viz.data.rates('CHN'); const i = r.yearsRates.indexOf(2022); return [r.birth[i], r.death[i], r.natural[i]]; })()
  }))()`);
  assert.equal(initial.year, 2023);
  assert.equal(initial.countryLines, 5);
  assert.equal(initial.rateLines, 3);
  assert.equal(initial.brush, true);
  assert.notEqual(initial.popKpi, "—");
  assert.deepEqual(initial.latest, {
    popYear: 2025,
    pop: 1406585000,
    birthYear: 2024,
    birth: 6.77,
    deathYear: 2024,
    death: 7.76
  });
  assert.deepEqual(initial.china2022, [6.77, 7.37, -0.6]);
  pass("真实数据首屏与关键官方数值");

  await screenshot("smoke-desktop.png");
  pass("桌面整页截图");

  await evaluate(`document.querySelector('[data-country-key="JPN"]').click(); true`);
  await frames();
  assert.equal(await evaluate("Viz.state.get().compareCountry"), "JPN");
  assert.equal(await evaluate("document.querySelectorAll('#chart-trend .rate-line').length"), 6);
  assert.equal(await evaluate("document.querySelector('#compare-kpi-card').hidden"), false);
  pass("选择日本后图 2 出现六条序列");

  await evaluate(`document.querySelector('[data-metric="0-14"]').click(); true`);
  await frames();
  assert.equal(await evaluate("Viz.state.get().compareMetric"), "0-14");
  assert.match(await evaluate("document.querySelector('#compare-kpi-label').textContent"), /日本.*0–14/);
  pass("切换 0–14 指标并同步 KPI");

  await evaluate("Viz.state.emit('year', 2050); true");
  await frames();
  assert.equal(await evaluate("document.querySelector('#control-year').textContent"), "2050");
  assert.equal(await evaluate("document.querySelector('#year-range').value"), "2050");
  pass("年份事件同步控件与图表");

  await dragBrush();
  const brushState = await evaluate("Viz.state.get().brushRange");
  assert.ok(Array.isArray(brushState) && brushState.length === 2 && brushState[1] > brushState[0]);
  assert.equal(await evaluate("!!document.querySelector('#chart-trend .trend-brush .selection')"), true);
  pass("框选交互产生 brush 载荷");

  await evaluate("Viz.state.emit('brush', null); true");
  await frames();
  assert.equal(await evaluate("Viz.state.get().brushRange"), null);
  pass("清除框选");

  await evaluate("document.querySelector('.population-toggle').click(); true");
  await frames();
  assert.equal(await evaluate("!!document.querySelector('#chart-trend .population-line')"), true);
  pass("总人口副轴开关");

  await evaluate("Viz.state.emit('country', null); true");
  await frames();
  assert.equal(await evaluate("Viz.state.get().compareCountry"), null);
  assert.equal(await evaluate("document.querySelectorAll('#chart-trend .rate-line').length"), 3);
  pass("取消对比后恢复三条中国序列");

  await evaluate("document.querySelector('#play-button').click(); true");
  await sleep(280);
  await evaluate("document.querySelector('#play-button').click(); true");
  const playedYear = await evaluate("Viz.state.get().year");
  assert.ok(playedYear !== 2050);
  pass("播放和暂停");

  await rpc("Emulation.setDeviceMetricsOverride", {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true
  });
  await frames();
  const mobile = await evaluate(`({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    trendHeight: document.querySelector('#chart-trend').getBoundingClientRect().height,
    compareHeight: document.querySelector('#chart-compare').getBoundingClientRect().height
  })`);
  assert.ok(mobile.scrollWidth <= mobile.clientWidth + 1, "移动端出现横向溢出");
  assert.equal(Math.round(mobile.trendHeight), 320);
  assert.equal(Math.round(mobile.compareHeight), 560);
  await screenshot("smoke-mobile.png");
  pass("390px 移动端无横向溢出");

  assert.deepEqual(runtimeErrors, [], "页面存在运行时错误：" + runtimeErrors.join(" | "));
  pass("控制台无运行时错误");

  console.log(`[ok] ${passes.length} 组浏览器交互检查通过`);
  passes.forEach((name) => console.log("[ok] " + name));
}

main()
  .catch((error) => {
    console.error(error.stack || error.message);
    if (runtimeErrors.length) console.error("Runtime errors:\n" + runtimeErrors.join("\n"));
    process.exitCode = 1;
  })
  .finally(async () => {
    try { socket?.close(); } catch {}
    try { chrome.kill(); } catch {}
    await sleep(200);
    try { rmSync(tempDir, { recursive: true, force: true }); } catch {}
  });
