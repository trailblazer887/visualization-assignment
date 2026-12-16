import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const imagesDir = process.env.VIZ_SCREENSHOT_DIR || path.join(rootDir, "images");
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
  "--disable-background-networking",
  "--disable-dev-shm-usage",
  "--no-first-run",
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
  await evaluate("window.scrollTo({ top: 0, behavior: 'instant' })");
  await frames();
  const metrics = await rpc("Page.getLayoutMetrics");
  const size = metrics.cssContentSize;
  const capture = await rpc("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: true,
    clip: { x: 0, y: 0, width: size.width, height: size.height, scale: 1 }
  });
  writeFileSync(path.join(imagesDir, fileName), Buffer.from(capture.data, "base64"));
}

async function captureSettings(fileName) {
  if (!process.env.VIZ_SCREENSHOT_DIR) return;
  await sleep(200);
  const clip = await evaluate(`(() => {
    const box = document.querySelector('#year-settings').getBoundingClientRect();
    return { x: box.left - 72, y: box.top - 54, width: box.width + 144, height: box.height + 108, scale: 1.5 };
  })()`);
  const shot = await rpc("Page.captureScreenshot", { format: "png", clip });
  writeFileSync(path.join(imagesDir, fileName), Buffer.from(shot.data, "base64"));
}

async function clickCompareCurve(country) {
  await evaluate("document.querySelector('#chart-compare').scrollIntoView({behavior:'instant', block:'center'})");
  const point = await evaluate(`(() => {
    const path = document.querySelector('#chart-compare [data-country="${country}"] .country-projection-line');
    const end = path.getPointAtLength(path.getTotalLength() - 2).matrixTransform(path.getScreenCTM());
    return { x: end.x, y: end.y };
  })()`);
  await rpc("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", buttons: 1, clickCount: 1 });
  await rpc("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", buttons: 0, clickCount: 1 });
  await frames();
}

async function clickPyramidCurve(country) {
  await evaluate("document.querySelector('#chart-pyramid').scrollIntoView({behavior:'instant', block:'center'})");
  const point = await evaluate(`(() => {
    const path = document.querySelector('#chart-pyramid .py-curve-hit[data-country="${country}"]');
    for (let i = 10; i < 90; i++) {
      const point = path.getPointAtLength(path.getTotalLength() * i / 100).matrixTransform(path.getScreenCTM());
      if (document.elementFromPoint(point.x, point.y) === path) return { x: point.x, y: point.y };
    }
    return null;
  })()`);
  assert.ok(point, `${country} 曲线应存在可点击区域`);
  await rpc("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", buttons: 1, clickCount: 1 });
  await rpc("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", buttons: 0, clickCount: 1 });
  await frames();
}

async function clickTrendCurve(country, metric, year, touch = false) {
  await evaluate("document.querySelector('#chart-trend').scrollIntoView({behavior:'instant', block:'center'})");
  await frames();
  const point = await evaluate(`(() => {
    const chart = document.querySelector('#chart-trend');
    const segment = ${year} < 2025 ? '.rate-history-line' : '.rate-projection-line';
    const path = chart.querySelector(segment + '[data-country="${country}"][data-metric="${metric}"]');
    const width = Number(chart.querySelector('.trend-brush .overlay').getAttribute('width'));
    const x = width * (${year} - 1960) / (2050 - 1960);
    let low = 0;
    let high = path.getTotalLength();
    for (let step = 0; step < 20; step++) {
      const mid = (low + high) / 2;
      if (path.getPointAtLength(mid).x < x) low = mid;
      else high = mid;
    }
    const point = path.getPointAtLength((low + high) / 2).matrixTransform(path.getScreenCTM());
    return { x: point.x, y: point.y };
  })()`);
  if (touch) {
    await rpc("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    await rpc("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    await rpc("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
    await rpc("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", buttons: 1, clickCount: 1 });
    await rpc("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", buttons: 0, clickCount: 1 });
  }
  await frames();
}

async function dragBrush() {
  await evaluate("document.querySelector('#chart-trend').scrollIntoView({behavior:'instant', block:'center'}); true");
  await sleep(350);
  await frames();
  const rect = await evaluate(`(() => {
    const r = document.querySelector('#chart-trend .trend-brush .overlay').getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height };
  })()`);
  const startX = rect.x + rect.width * 0.77;
  const endX = rect.x + rect.width * 0.93;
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
    pyramidBars: document.querySelectorAll('#chart-pyramid .py-bar').length,
    heatCells: document.querySelectorAll('#chart-pyramid .py-cell').length,
    ageLayers: document.querySelectorAll('#chart-age-structure .age-layer').length,
    countryLines: document.querySelectorAll('#chart-compare .compare-series-item').length,
    rateLines: document.querySelectorAll('#chart-trend .rate-line').length,
    brush: !!document.querySelector('#chart-trend .trend-brush .overlay'),
    latest: Viz.data.latest(),
    china2022: (() => { const r = Viz.data.rates('CHN'); const i = r.yearsRates.indexOf(2022); return [r.birth[i], r.death[i], r.natural[i]]; })()
  }))()`);
  assert.equal(initial.year, 2023);
  assert.equal(initial.pyramidBars, 42);
  assert.equal(initial.heatCells, 21 * 101);
  assert.equal(initial.ageLayers, 3);
  assert.equal(initial.countryLines, 5);
  assert.equal(initial.rateLines, 6);
  assert.equal(initial.brush, true);
  assert.deepEqual(initial.latest, {
    popYear: 2025,
    pop: 1406585000,
    birthYear: 2024,
    birth: 6.77,
    deathYear: 2024,
    death: 7.76
  });
  assert.deepEqual(initial.china2022, [6.77, 7.37, -0.6]);
  pass("四张图使用真实数据渲染，关键官方数值正确");

  assert.deepEqual(await evaluate(`(() => {
    const toolbar = document.querySelector('.system-bar');
    const group = toolbar.querySelector('.system-group');
    const play = toolbar.querySelector('#play-button');
    const settings = toolbar.querySelector('#settings-button');
    return {
      title: toolbar.querySelector('h1').textContent.trim(),
      groupName: group.textContent,
      background: getComputedStyle(toolbar).backgroundColor,
      controlsInOrder: group.getBoundingClientRect().right <= play.getBoundingClientRect().left &&
        play.getBoundingClientRect().right <= settings.getBoundingClientRect().left,
      oldControls: document.querySelectorAll('.dashboard .control-deck').length,
      settingsMax: document.querySelector('#year-settings input[name=year]').max,
      ageMax: document.querySelector('#chart-age-structure .age-hit').getAttribute('aria-valuemax'),
      ageEndLabel: document.querySelector('.age-year-axis .tick:last-child').textContent
    };
  })()`), {
    title: "中国人口老龄化可视分析系统",
    groupName: "第7组",
    background: "rgb(23, 47, 54)",
    controlsInOrder: true,
    oldControls: 0,
    settingsMax: "2050",
    ageMax: "2050",
    ageEndLabel: "2050"
  });
  pass("顶部显示系统标题和组名，组名位于播放键左侧");

  assert.equal(await evaluate("document.querySelectorAll('.hero, .kpi-section, footer').length"), 0);
  assert.doesNotMatch(await evaluate("document.querySelector('#chart-pyramid svg').textContent"), /中国\s*·\s*2023 年/);
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('#chart-pyramid .py-column-label'), label => label.textContent)"),
    ["男", "女", "（万人）", "年龄", "各年龄组占全国人口比例"]);
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.visual-grid .chart-title'), title => title.textContent)"),
    ["中国人口金字塔", "五国老龄化趋势", "中国人口年龄结构", "出生、死亡与自然增长趋势"]);
  pass("四张图均有简短标题");

  assert.equal(await evaluate(`(() => {
    const white = 'rgb(255, 255, 255)';
    const panels = [...document.querySelectorAll('.visual-grid .panel')];
    const grid = document.querySelector('.visual-grid');
    return getComputedStyle(document.body).backgroundColor === white &&
      getComputedStyle(document.body, '::before').content === 'none' &&
      panels.every(panel => {
        const css = getComputedStyle(panel);
        return css.backgroundColor === white && css.borderRadius === '0px' && css.boxShadow === 'none' &&
          parseFloat(css.borderLeftWidth) <= 1 && css.borderRightWidth === '0px' &&
          parseFloat(getComputedStyle(panel.querySelector('h2')).fontSize) >= 16;
      }) && getComputedStyle(grid).gap === '0px' &&
      getComputedStyle(grid.querySelector('.bottom-charts')).borderTopWidth === '1px';
  })()`), true);
  pass("桌面图表使用白底、细分隔线与清晰标题");

  assert.deepEqual(await evaluate(`(() => {
    const rows = [...document.querySelectorAll('.country-rank')].map(group => {
      const code = group.parentNode.dataset.country;
      const share = Viz.data.compare(code, 65).values.at(-1);
      const bar = group.querySelector('.country-rank-bar');
      return {
        correct: group.querySelector('.country-rate').textContent === (share * 100).toFixed(1) + '%',
        width: +bar.getAttribute('width'), y: +bar.getAttribute('y')
      };
    }).sort((a,b) => a.y - b.y);
    const fills = [...document.querySelectorAll('.rate-gaps path')];
    return {
      ranked: rows.length === 5 && rows.every((row, i) => row.correct && (!i || rows[i-1].width > row.width)),
      signs: new Set(fills.map(path => path.getAttribute('fill'))).size,
      crossings: fills.every((p,i) => !i || (p.__data__.rows[0].birth === p.__data__.rows[0].death &&
        p.__data__.rows[0].year === fills[i-1].__data__.rows.at(-1).year)),
      labels: document.querySelectorAll('.age-label text').length
    };
  })()`), { ranked: true, signs: 2, crossings: true, labels: 3 });
  pass("2050 年排名、差值色带交点与年龄占比标签正确");

  await evaluate(`(() => {
    const hit = document.querySelector('.py-heat-hit');
    const p = hit.getBoundingClientRect();
    hit.dispatchEvent(new MouseEvent('click', {clientX: p.left + p.width * .5, clientY: p.top + 2}));
  })()`);
  await frames();
  assert.deepEqual(await evaluate(`[Viz.state.get().year, document.querySelector('#year-range').value,
    document.querySelector('#control-year').textContent, document.querySelector('#old-share').textContent]`),
    [2000, "2000", "2000", await evaluate("(Viz.data.share(2000,65)*100).toFixed(1)+'%'")]);
  await evaluate(`(() => {
    const range = document.querySelector('#year-range');
    range.value = 2023;
    range.dispatchEvent(new Event('input'));
  })()`);
  await frames();
  assert.equal(await evaluate("Viz.state.get().year"), 2023);
  pass("热力图、顶部年份滑块及 65 岁以上占比联动");

  await evaluate(`document.querySelector('.compare-series-item[data-country="USA"] .country-rank-bar')
    .dispatchEvent(new MouseEvent("click", { bubbles: true }))`);
  await frames();
  assert.deepEqual(await evaluate(`[Viz.state.get().compareCountry, document.querySelectorAll('.py-cell').length,
    document.querySelectorAll('.py-total-line').length, document.querySelector('#clear-comparison').hidden]`),
    ["USA", 0, 2, false]);
  await evaluate("document.querySelector('#clear-comparison').click()");
  await frames();
  assert.equal(await evaluate("document.querySelectorAll('.py-cell').length"), 21 * 101);
  pass("点击排名条切换两国曲线，取消后恢复热力图");

  assert.equal(await evaluate("document.querySelectorAll('.panel-note, .compare-legend, .metric-switch, .population-toggle, .trend-annotations').length"), 0);
  assert.equal(await evaluate("document.querySelector('#chart-compare .axis-label').textContent"), "65 岁及以上占比");
  assert.equal(await evaluate("getComputedStyle(document.querySelector('#chart-compare .axis-label')).fontSize"),
    await evaluate("getComputedStyle(document.querySelector('#chart-pyramid .py-column-label:last-child')).fontSize"));
  assert.deepEqual(await evaluate(`(() => {
    const chart = document.querySelector('#chart-trend');
    const hit = chart.querySelector('.trend-brush .overlay');
    const box = hit.getBoundingClientRect();
    hit.dispatchEvent(new PointerEvent('pointermove', {
      bubbles: true, clientX: box.left + box.width * (2022 - 1960) / (2050 - 1960),
      clientY: box.top + box.height / 2
    }));
    const values = Array.from(chart.querySelectorAll('.chart-tooltip .tip-value'), value => value.textContent);
    const ticks = Array.from(chart.querySelectorAll('.chart-grid + .chart-axis text'), tick => tick.textContent);
    chart.querySelector('.trend-brush').dispatchEvent(new PointerEvent('pointerleave'));
    return { values, ticks };
  })()`), { values: ["0.677%", "0.737%", "−0.06%"], ticks: ["−1%", "0%", "1%", "2%", "3%", "4%", "5%"] });
  pass("图 2 标注字号与图 1 一致，趋势图纵轴和悬浮提示使用百分比");
  assert.equal(await evaluate("document.querySelector('#chart-trend .trend-forecast-tick').textContent"), "2025");
  assert.equal(await evaluate(`Array.from(document.querySelectorAll('#chart-trend .rate-projection-line')).every(path => {
    const { country, metric } = path.dataset;
    const history = document.querySelector('.rate-history-line[data-country="' + country + '"][data-metric="' + metric + '"]');
    const last = history.getPointAtLength(history.getTotalLength());
    const first = path.getPointAtLength(0);
    return Math.hypot(last.x - first.x, last.y - first.y) < 0.01 &&
      path.getTotalLength() > 0 && path.__data__.at(-1).year === 2050 && path.getAttribute('stroke-dasharray');
  })`), true);
  assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('#chart-trend .chart-axis text'), tick => tick.textContent)
    .filter(text => /^\\d{4}$/.test(text))`), ["1960", "1980", "2000", "2025", "2050"]);
  pass("趋势图的预测曲线和年份刻度均截止到 2050 年");

  assert.equal(await evaluate(`(() => {
    const age = document.querySelector('.panel-age').getBoundingClientRect();
    const trend = document.querySelector('.panel-trend').getBoundingClientRect();
    return age.right <= trend.left && age.top === trend.top && age.height === trend.height &&
      Math.abs(trend.width - age.width * 2) < 1;
  })()`), true);
  pass("桌面端年龄结构图与出生死亡趋势图的宽度比为 1:2");

  await sleep(200);
  await screenshot("smoke-desktop.png");
  pass("桌面整页截图");

  await clickTrendCurve("CHN", "birth", 1963);
  await frames();
  assert.deepEqual(await evaluate(`[Viz.state.get().cohort?.start,
    document.querySelectorAll('.cohort-trail .cohort-stop').length,
    document.querySelectorAll('.cohort-bar').length, document.querySelectorAll('.age-entry path').length,
    document.querySelectorAll('.compare-entry').length, document.querySelectorAll('.cohort-birth-window').length,
    document.querySelector('#cohort-summary').textContent]`),
    [1963, 17, 2, 1, 1, 1, "1968 年 0–4 岁组 → 55–59 岁 · 1.14 亿人"]);
  await rpc("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 });
  await sleep(230);
  if (process.env.VIZ_SCREENSHOT_DIR) await screenshot("cohort-desktop.png");
  await evaluate("document.getElementById('toggle-growth').click()");
  await frames();
  assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('.growth-value'), d => d.textContent)`),
    ["+7024", "−4213", "+2811", "+10399", "−4686", "+5713"]);
  assert.equal(await evaluate("document.querySelector('.growth-summary').textContent.includes('2.03 倍')"), true);
  await evaluate("Viz.state.emit('year', 2033)");
  await frames();
  await sleep(230);
  assert.equal(await evaluate("document.getElementById('cohort-summary').textContent.includes('65–69 岁 · 1.04 亿人')"), true);
  if (process.env.VIZ_SCREENSHOT_DIR) await screenshot("growth-desktop.png");
  await evaluate("document.getElementById('play-cohort').click()");
  await frames();
  assert.deepEqual(await evaluate("[Viz.state.get().year, Viz.state.get().playing]"), [1968, true]);
  await evaluate(`new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('轨迹没有前进')), 3500);
    const unsubscribe = Viz.state.on(state => {
      if (state.year !== 1973) return;
      unsubscribe();
      clearTimeout(timeout);
      document.getElementById('play-cohort').click();
      resolve();
    });
  })`);
  assert.deepEqual(await evaluate("[Viz.state.get().year, Viz.state.get().playing]"), [1973, false]);
  await evaluate("document.getElementById('play-cohort').click()");
  assert.deepEqual(await evaluate("[Viz.state.get().year, Viz.state.get().playing]"), [1973, true]);
  assert.deepEqual(await evaluate(`new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('轨迹没有自动结束')), 18000);
    const steps = [];
    const unsubscribe = Viz.state.on((state, type) => {
      if (type === "year") steps.push(state.year);
      if (state.playing) return;
      unsubscribe();
      clearTimeout(timeout);
      resolve(steps);
    });
  })`), [1978, 1983, 1988, 1993, 1998, 2003, 2008, 2013, 2018, 2023, 2028, 2033]);
  await evaluate(`document.getElementById("toggle-growth").click();
    document.querySelector('[data-peak="1987"]').click(); Viz.state.emit("year", 2023)`);
  await frames();
  assert.deepEqual(await evaluate(`[document.querySelectorAll('.cohort-bar').length,
    document.querySelectorAll('.age-entry path, .compare-entry').length,
    document.querySelector('#cohort-summary').textContent.includes('跨两组')]`), [4, 0, true]);
  await evaluate("document.getElementById('clear-cohort').click()");
  await frames();
  assert.equal(await evaluate("document.querySelectorAll('.cohort-trail, .cohort-bar, .cohort-birth-window').length"), 0);
  pass("出生率曲线联动四图、轨迹播放与暂停、跨组提示和老年人口增量分解");

  await clickCompareCurve("JPN");
  assert.equal(await evaluate("Viz.state.get().compareCountry"), "JPN");
  assert.equal(await evaluate("document.querySelector('#chart-pyramid .py-compare-line').dataset.country"), "JPN");
  assert.equal(await evaluate("document.querySelectorAll('#chart-trend .rate-projection-line').length"), 6);
  assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('.trend-legend button span'), item => item.textContent)`),
    ["出生率", "死亡率", "自然增长率"]);
  assert.equal(await evaluate(`document.querySelector('.compare-series-item[data-country="JPN"]').getAttribute('aria-pressed')`), "true");

  if (process.env.VIZ_SCREENSHOT_DIR) await screenshot("compare-desktop.png");
  await clickPyramidCurve("JPN");
  assert.equal(await evaluate(`(() => {
    const chart = document.querySelector('#chart-pyramid');
    const japan = chart.querySelector('.py-total-line[data-country="JPN"]');
    const china = chart.querySelector('.py-total-line[data-country="CHN"]');
    const fill = chart.querySelector('.py-fills path');
    return fill.dataset.country === 'JPN' && fill.getAttribute('d').startsWith(japan.getAttribute('d')) &&
      !japan.hasAttribute('stroke-dasharray') && china.hasAttribute('stroke-dasharray');
  })()`), true);
  await evaluate("Viz.state.emit('year', 2024)");
  await frames();
  assert.equal(await evaluate("document.querySelector('#chart-pyramid .py-fills path').dataset.country"), "JPN");
  await clickPyramidCurve("CHN");
  assert.equal(await evaluate("document.querySelector('#chart-pyramid .py-fills path').dataset.country"), "CHN");
  await clickPyramidCurve("JPN");
  await evaluate("Viz.state.emit('year', 2023)");
  await frames();
  assert.equal(await evaluate("Viz.state.get().compareCountry"), "JPN");
  pass("点击金字塔右侧曲线互换实线与年龄段填色，切换年份后继续高亮所选国家");

  await clickCompareCurve("KOR");
  assert.equal(await evaluate("Viz.state.get().compareCountry"), "KOR");
  assert.equal(await evaluate("document.querySelector('#chart-pyramid .py-fills path').dataset.country"), "CHN");
  assert.equal(await evaluate("Viz.state.get().year"), 2023);
  await clickCompareCurve("KOR");
  assert.equal(await evaluate("Viz.state.get().compareCountry"), null);
  await evaluate(`(() => {
    const hit = document.querySelector('#chart-compare .compare-interaction rect');
    const box = hit.getBoundingClientRect();
    hit.dispatchEvent(new MouseEvent('click', { clientX: box.left + box.width * .3, clientY: box.top + 12 }));
  })()`);
  await frames();
  assert.equal(await evaluate("Viz.state.get().year"), 1980);
  await clickCompareCurve("JPN");
  pass("在图上点击曲线选国、换国、取消，并联动其他图表");

  for (const [country, metric, year, label] of [
    ["CHN", "birth", 1963, "出生率"],
    ["JPN", "death", 2040, "死亡率"],
    ["CHN", "natural", 2045, "自然增长率"]
  ]) {
    await clickTrendCurve(country, metric, year);
    const selected = await evaluate(`(() => {
      const chart = document.querySelector('#chart-trend');
      return {
        lines: [...chart.querySelectorAll('.rate-history-line')].map(line => [line.dataset.country, line.dataset.metric]),
        tips: [...chart.querySelectorAll('.chart-tooltip:not([hidden]) .tip-key')].map(key => key.textContent),
        pressed: chart.querySelector('[data-trend-metric="${metric}"]').getAttribute('aria-pressed')
      };
    })()`);
    assert.deepEqual(selected.lines, [["CHN", metric], ["JPN", metric]]);
    assert.deepEqual(selected.tips, ["中国 · " + label, "日本 · " + label]);
    assert.equal(selected.pressed, "true");
    assert.equal(await evaluate("Viz.state.get().year"), 1980);
    await clickTrendCurve(country, metric, year);
    assert.equal(await evaluate("document.querySelectorAll('#chart-trend .rate-line').length"), 12);
    assert.equal(await evaluate("document.querySelectorAll('#chart-trend .chart-tooltip:not([hidden]) .tip-key').length"), 6);
  }
  pass("两国对比时点击三种指标曲线均可筛选两国数据，再次点击恢复全部指标");

  const tipStyles = [];
  for (const [chart, selector, event, leaveTarget = selector] of [
    ["pyramid", ".py-hit-row", "pointerenter", ".py-hit"],
    ["compare", ".compare-interaction rect", "pointermove"],
    ["trend", ".trend-brush .overlay", "pointermove", ".trend-brush"],
    ["age-structure", ".age-hit", "pointermove"]
  ]) {
    await evaluate(`(() => {
      const target = document.querySelector('#chart-${chart} ${selector}');
      const box = target.getBoundingClientRect();
      target.dispatchEvent(new PointerEvent('${event}', {
        bubbles: true, clientX: box.left + box.width * .75, clientY: box.top + box.height / 2
      }));
    })()`);
    if (chart === "pyramid") await frames();
    const tip = await evaluate(`(() => {
      const card = document.querySelector('#chart-${chart} .chart-tooltip:not([hidden])');
      if (!card) return null;
      const css = getComputedStyle(card);
      return { title: card.querySelector('strong').textContent, rows: card.querySelectorAll('.tip-row').length,
        text: card.textContent, style: [css.backgroundColor, css.borderRadius, css.fontSize] };
    })()`);
    assert.ok(tip && tip.rows > 0, `图表 ${chart} 的悬浮提示未显示`);
    tipStyles.push(tip.style);
    if (chart === "trend") {
      assert.match(tip.title, /联合国预测/);
      assert.doesNotMatch(tip.text, /总人口/);
    }
    await evaluate(`document.querySelector('#chart-${chart} ${leaveTarget}').dispatchEvent(new PointerEvent('pointerleave'))`);
    if (chart === "pyramid") await frames();
    assert.ok(await evaluate(`document.querySelector('#chart-${chart} .chart-tooltip').hidden`));
  }
  assert.ok(tipStyles.every(style => JSON.stringify(style) === JSON.stringify(tipStyles[0])));
  pass("四图悬浮提示采用统一样式，预测区显示联合国数据");

  await evaluate(`(() => {
    const area = document.querySelector('#chart-age-structure .age-hit');
    const box = area.getBoundingClientRect();
    area.dispatchEvent(new MouseEvent('click', { clientX: box.left + box.width * 0.75, clientY: box.top + box.height / 2 }));
  })()`);
  await frames();
  assert.equal(await evaluate("Viz.state.get().year"), 2025);
  assert.equal(await evaluate(`(() => {
    const bars = document.querySelectorAll('#chart-pyramid .py-bar-male');
    const { male } = Viz.data.pyramid(2025, 'CHN');
    return bars.length === male.length &&
      Array.from(bars).every((bar, index) => Number(bar.dataset.value) === male[index]);
  })()`), true);
  assert.equal(await evaluate("document.querySelector('#chart-pyramid .py-projection-badge text').textContent"), "预测");
  pass("点击面积图同步年份与金字塔");

  assert.deepEqual(await evaluate(`(() => {
    document.querySelector('#settings-button').click();
    const dialog = document.querySelector('#year-settings');
    const { year, start, end } = dialog.querySelector('form').elements;
    return [dialog.open, year.value, start.value, end.value];
  })()`), [true, "2025", "1950", "2050"]);

  assert.deepEqual(await evaluate(`(() => {
    const form = document.querySelector('#year-settings-form');
    const { year, start, end } = form.elements;
    const slider = document.querySelector('#settings-slider');
    const prev = document.querySelector('#settings-prev');
    const next = document.querySelector('#settings-next');
    slider.value = 1950;
    slider.dispatchEvent(new Event('input'));
    const atStart = prev.disabled;
    year.value = 2050;
    year.dispatchEvent(new Event('input'));
    const atEnd = next.disabled && slider.value === '2050';
    slider.value = 1966;
    slider.dispatchEvent(new Event('input'));
    next.click();
    const stepped = year.value;
    prev.click();
    start.value = 1970;
    start.dispatchEvent(new Event('input'));
    document.querySelector('#settings-full').click();
    return [atStart, atEnd, stepped, year.value, slider.value, start.value, end.value, Viz.state.get().year];
  })()`), [true, true, "1967", "1966", "1966", "1950", "2050", 2025]);
  await captureSettings("year-settings.png");
  await evaluate("document.querySelector('#settings-close').click()");
  assert.equal(await evaluate("Viz.state.get().year"), 2025);
  await evaluate("document.querySelector('#settings-button').click()");
  assert.deepEqual(await evaluate(`(() => {
    const form = document.querySelector('#year-settings-form');
    const year = form.elements.year;
    const restored = year.value;
    year.value = 2051;
    form.requestSubmit();
    return [restored, year.getAttribute('aria-invalid'), document.querySelector('#year-error').hidden,
      Viz.state.get().year];
  })()`), ["2025", "true", false, 2025]);
  await evaluate("document.querySelector('#settings-cancel').click()");
  await evaluate("document.querySelector('#settings-button').click()");
  pass("年份滑块、逐年调整、恢复全时段与取消操作保持同步");

  assert.deepEqual(await evaluate(`(() => {
    const form = document.querySelector('#year-settings-form');
    const { year, start, end } = form.elements;
    year.value = '2040';
    start.value = '2050';
    end.value = '2048';
    form.requestSubmit();
    return [document.querySelector('#year-settings').open, end.validity.customError, Viz.state.get().year];
  })()`), [true, true, 2025]);
  assert.equal(await evaluate("document.querySelector('#range-error').hidden"), false);
  await captureSettings("year-settings-error.png");

  await evaluate(`(() => {
    const form = document.querySelector('#year-settings-form');
    const { year, start, end } = form.elements;
    year.value = '2050';
    start.value = '2048';
    end.value = '2050';
    end.dispatchEvent(new Event('input', { bubbles: true }));
    form.requestSubmit();
  })()`);
  await frames();
  assert.equal(await evaluate("document.querySelector('#year-settings').open"), false);
  assert.equal(await evaluate("Viz.state.get().year"), 2050);
  assert.deepEqual(await evaluate("Viz.state.get().playbackRange"), [2048, 2050]);
  assert.equal(await evaluate("document.querySelector('#chart-age-structure .age-hit').getAttribute('aria-valuenow')"), "2050");
  await evaluate("Viz.state.emit('year', 2100)");
  assert.equal(await evaluate("Viz.state.get().year"), 2050);
  pass("年份设置可调整当前年份和播放区间，并校验起止顺序");

  await dragBrush();
  const brushState = await evaluate("Viz.state.get().brushRange");
  assert.ok(Array.isArray(brushState) && brushState.length === 2 &&
    brushState[1] > brushState[0] && brushState[0] > 2025 && brushState[1] <= 2050);
  assert.equal(await evaluate("!!document.querySelector('#chart-trend .trend-brush .selection')"), true);
  assert.deepEqual(await evaluate(`(() => {
    const button = document.querySelector('#play-button');
    button.click();
    const { year, playing } = Viz.state.get();
    button.click();
    Viz.state.emit('year', 2050);
    return [year, playing, Viz.state.get().playing];
  })()`), [brushState[0], true, false]);
  pass("预测年份可框选为播放区间");

  await clickTrendCurve("JPN", "death", 2040);
  assert.equal(await evaluate("document.querySelectorAll('#chart-trend .rate-line').length"), 4);
  assert.deepEqual(await evaluate("Viz.state.get().brushRange"), brushState);
  await clickTrendCurve("JPN", "death", 2040);
  assert.equal(await evaluate("document.querySelectorAll('#chart-trend .rate-line').length"), 12);
  assert.deepEqual(await evaluate("Viz.state.get().brushRange"), brushState);
  pass("有框选区间时切换指标保留选区");

  await evaluate("document.querySelector('#clear-brush').click()");
  await frames();
  assert.equal(await evaluate("Viz.state.get().brushRange"), null);
  pass("清除框选");

  await clickCompareCurve("CHN");
  assert.equal(await evaluate("Viz.state.get().compareCountry"), null);
  assert.equal(await evaluate("document.querySelectorAll('#chart-pyramid .py-compare-line').length"), 0);
  assert.equal(await evaluate("document.querySelectorAll('#chart-trend .rate-line').length"), 6);
  assert.equal(await evaluate("document.querySelectorAll('.py-cell').length"), 21 * 101);
  assert.ok(await evaluate("document.querySelectorAll('.rate-gaps path').length") > 0);
  pass("取消对比后恢复中国序列、热力图和差值色带");

  await evaluate(`(() => {
    window.playedYears = [];
    window.stopRecordingYears = Viz.state.subscribe((state, type) => {
      if (type === 'year') window.playedYears.push(state.year);
    });
    document.querySelector('#play-button').click();
  })()`);
  assert.equal(await evaluate("document.querySelector('#play-button').getAttribute('aria-pressed')"), "true");
  await sleep(350);
  const playResult = await evaluate(`(() => {
    const button = document.querySelector('#play-button');
    button.click();
    window.stopRecordingYears();
    return [window.playedYears.slice(0, 4), button.getAttribute('aria-pressed')];
  })()`);
  assert.deepEqual(playResult, [[2048, 2049, 2050, 2048], "false"]);
  pass("顶部播放图标按设置区间循环并暂停");

  await evaluate("Viz.state.emit('year', 2050)");
  await frames();
  for (const [width, height] of [[1920, 1080], [1440, 900], [1366, 768], [1280, 720], [1024, 640]]) {
    await rpc("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
    await frames();
    if (process.env.VIZ_SCREENSHOT_DIR && width === 1366) await screenshot("forecast-desktop.png");
    const desktop = await evaluate(`(() => {
      const page = document.documentElement;
      const panels = [...document.querySelectorAll('.dashboard .panel')];
      const pyramid = document.querySelector('#chart-pyramid');
      const compare = document.querySelector('#chart-compare');
      const labelYs = Array.from(compare.querySelectorAll('.country-end-label'), label => Number(label.getAttribute('y')))
        .sort((a, b) => a - b);
      return {
        fits: page.scrollHeight <= page.clientHeight + 1 && page.scrollWidth <= page.clientWidth + 1,
        panelsVisible: panels.every(panel => panel.getBoundingClientRect().bottom + window.scrollY <= page.clientHeight + 1),
        topRowAligned: pyramid.getBoundingClientRect().top === compare.getBoundingClientRect().top,
        aligned: pyramid.clientHeight === compare.clientHeight && pyramid.clientHeight > 250,
        labelsSpaced: labelYs.length === 5 && labelYs.slice(1).every((y, index) => y - labelYs[index] >= 11.5),
        rendered: Math.abs(pyramid.querySelector('svg').height.baseVal.value - pyramid.clientHeight) <= 1 &&
          Math.abs(compare.querySelector('svg').viewBox.baseVal.height - compare.clientHeight) <= 1
      };
    })()`);
    assert.deepEqual(desktop, {
      fits: true, panelsVisible: true, topRowAligned: true, aligned: true, labelsSpaced: true, rendered: true
    }, `${width}×${height} 的桌面窗口应完整显示四张图`);
  }
  pass("常见桌面窗口尺寸下四张图均可在一屏查看");

  await evaluate(`document.querySelector('[data-peak="1963"]').click();
    document.getElementById("toggle-growth").click(); Viz.state.emit("year", 2033)`);
  await frames();
  await sleep(220);
  if (process.env.VIZ_SCREENSHOT_DIR) await screenshot("growth-compact.png");
  assert.equal(await evaluate(`Array.from(document.querySelectorAll(".chart-heading, #chart-growth"))
    .every(el => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1)`), true);
  await evaluate("document.getElementById('clear-cohort').click(); Viz.state.emit('year', 1950)");
  await frames();
  assert.equal(await evaluate("document.querySelectorAll('.growth-period').length"), 2);
  if (process.env.VIZ_SCREENSHOT_DIR) await screenshot("growth-history.png");
  await evaluate("Viz.state.emit('year', 2050)");
  await frames();
  assert.equal(await evaluate("document.querySelector('#chart-growth .growth-period').textContent.includes('2040–2045')"), true);
  await evaluate(`document.querySelector('[data-peak="2016"]').click();
    document.getElementById('toggle-growth').click()`);
  await frames();
  assert.equal(await evaluate("document.querySelector('.cohort-trail text').textContent.includes('2081–2086')"), true);
  if (process.env.VIZ_SCREENSHOT_DIR) await screenshot("cohort-late.png");
  await clickCompareCurve("JPN");
  assert.equal(await evaluate("Viz.state.get().cohort"), null);
  await evaluate("document.getElementById('clear-comparison').click()");
  await frames();
  pass("小桌面下的增量分解、首末年份、2050 年后满 65 岁的群体与国家对比切换");

  if (!process.argv.includes("--desktop")) await checkMobile();

  const taskAUrl = pathToFileURL(path.join(rootDir, "dev", "dev-a.html")).href;
  for (const dataMode of ["", "?data=mock"]) {
    const url = taskAUrl + dataMode;
    await rpc("Page.navigate", { url });
    let ready = false;
    for (let attempt = 0; attempt < 80; attempt += 1) {
      ready = await evaluate(`location.href === ${JSON.stringify(url)} &&
        document.querySelectorAll('.py-bar').length === 42 && document.querySelectorAll('.age-layer').length === 3`);
      if (ready) break;
      await sleep(100);
    }
    assert.ok(ready, `A 自测页未显示两张图：${url}`);
  }
  pass("A 自测页在真实和模拟数据模式下均可运行");

  assert.deepEqual(runtimeErrors, [], "页面存在运行时错误：" + runtimeErrors.join("\n | "));
  pass("控制台无运行时错误");

  console.log(`[ok] ${passes.length} 组浏览器交互检查通过`);
  passes.forEach((name) => console.log("[ok] " + name));
}

async function checkMobile() {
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
    compareHeight: document.querySelector('#chart-compare').getBoundingClientRect().height,
    ageAboveTrend: document.querySelector('.panel-age').getBoundingClientRect().bottom <
      document.querySelector('.panel-trend').getBoundingClientRect().top
  })`);
  assert.ok(mobile.scrollWidth <= mobile.clientWidth + 1, "移动端出现横向溢出");
  assert.equal(Math.round(mobile.trendHeight), 320);
  assert.equal(Math.round(mobile.compareHeight), 560);
  assert.equal(mobile.ageAboveTrend, true);
  await screenshot("smoke-mobile.png");
  pass("390px 移动端无横向溢出");

  await rpc("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
  const settingsPoint = await evaluate(`(() => {
    const box = document.querySelector('#settings-button').getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  })()`);
  await rpc("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [settingsPoint] });
  await rpc("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await frames();
  assert.equal(await evaluate("document.querySelector('#year-settings').open"), true);
  assert.deepEqual(await evaluate(`(() => {
    const form = document.querySelector('#year-settings-form');
    const { year, start, end } = form.elements;
    const before = [year.valueAsNumber === Viz.state.get().year, start.valueAsNumber, end.valueAsNumber];
    year.value = '1950';
    document.querySelector('#settings-cancel').click();
    return [...before, document.querySelector('#year-settings').open, Viz.state.get().year !== 1950];
  })()`), [true, 2048, 2050, false, true]);
  pass("移动端可点按扳手打开设置，取消时保留已应用的年份");

  await evaluate("Viz.state.emit('country', 'JPN')");
  await frames();
  await clickTrendCurve("CHN", "birth", 1963, true);
  assert.equal(await evaluate("document.querySelector('[data-trend-metric=birth]').getAttribute('aria-pressed')"), "true");
  assert.equal(await evaluate("document.querySelectorAll('#chart-trend .chart-tooltip:not([hidden]) .tip-row').length"), 2);
  await clickTrendCurve("CHN", "birth", 1963, true);
  assert.equal(await evaluate("document.querySelectorAll('#chart-trend .rate-line').length"), 12);
  pass("触屏点按曲线可筛选指标，再点按恢复");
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
