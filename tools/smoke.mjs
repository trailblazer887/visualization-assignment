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
    const x = Math.max(0, box.left - 72);
    const y = Math.max(0, box.top - 54);
    return { x, y, width: Math.min(innerWidth, box.right + 72) - x,
      height: Math.min(innerHeight, box.bottom + 54) - y, scale: 1.5 };
  })()`);
  const shot = await rpc("Page.captureScreenshot", { format: "png", clip });
  writeFileSync(path.join(imagesDir, fileName), Buffer.from(shot.data, "base64"));
}

async function clickCountry(country) {
  await evaluate("document.querySelector('#chart-compare').scrollIntoView({behavior:'instant', block:'center'})");
  await sleep(200);
  const point = await evaluate(`(() => {
    const dot = document.querySelector('.country-point[data-country="${country}"] .country-dot');
    const rect = dot.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })()`);
  await rpc("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", buttons: 1, clickCount: 1 });
  await rpc("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", buttons: 0, clickCount: 1 });
  await frames();
}


async function ringPoint(country, year) {
  return evaluate(`(() => {
    const tick = document.querySelector('.vital-series[data-country="${country}"] [data-rate-year="${year}"] line');
    const bounds = tick.getBoundingClientRect();
    return { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
  })()`);
}

async function clickRate(country, year, touch = false) {
  await evaluate("document.querySelector('.vital-rates').scrollIntoView({behavior:'instant', block:'center'})");
  await frames();
  const point = await ringPoint(country, year);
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

async function dragAcrossRing() {
  await evaluate("document.querySelector('.vital-year-control').scrollIntoView({behavior:'instant', block:'center'})");
  await sleep(350);
  await frames();
  const start = await ringPoint("CHN", 2030);
  await rpc("Input.dispatchMouseEvent", { type: "mousePressed", ...start, button: "left", buttons: 1, clickCount: 1 });
  for (let year = 2031; year <= 2045; year++) {
    const point = await ringPoint("CHN", year);
    await rpc("Input.dispatchMouseEvent", { type: "mouseMoved", ...point, button: "left", buttons: 1 });
  }
  const end = await ringPoint("CHN", 2045);
  await rpc("Input.dispatchMouseEvent", { type: "mouseReleased", ...end, button: "left", buttons: 0, clickCount: 1 });
  await frames();
}

async function dragYearHandle(from, to, touch = false) {
  const { left, width, y, min, max } = await evaluate(`(() => {
    const track = document.querySelector('.interval-track');
    const box = track.getBoundingClientRect();
    const thumb = parseFloat(getComputedStyle(track).getPropertyValue('--thumb'));
    return { left: box.left + thumb / 2, width: box.width - thumb, y: box.top + box.height / 2,
      ...Viz.state.yearRange };
  })()`);
  const point = year => ({ x: left + width * (year - min) / (max - min), y });
  if (touch) {
    await rpc("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point(from)] });
    await rpc("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point((from + to) / 2)] });
    await rpc("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point(to)] });
    await rpc("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    await rpc("Input.dispatchMouseEvent", { type: "mousePressed", ...point(from), button: "left", buttons: 1, clickCount: 1 });
    await rpc("Input.dispatchMouseEvent", { type: "mouseMoved", ...point(to), button: "left", buttons: 1 });
    await rpc("Input.dispatchMouseEvent", { type: "mouseReleased", ...point(to), button: "left", buttons: 0, clickCount: 1 });
  }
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
    if (await evaluate("document.readyState === 'complete' && !!document.querySelector('.vital-rates')")) break;
    await sleep(100);
  }

  const initial = await evaluate(`(() => ({
    year: Viz.state.get().year,
    pyramidBars: document.querySelectorAll('#chart-pyramid .py-bar').length,
    heatCells: document.querySelectorAll('#chart-pyramid .py-cell').length,
    ageBands: document.querySelectorAll('#chart-pyramid .py-hit-band').length,
    countryLines: document.querySelectorAll('#chart-compare .compare-series-item').length,
    rateTicks: document.querySelectorAll('.vital-year').length,
    wheelControl: !!document.querySelector('.vital-year-control .overlay'),
    latest: Viz.data.latest(),
    china2022: (() => { const r = Viz.data.rates('CHN'); const i = r.yearsRates.indexOf(2022); return [r.birth[i], r.death[i], r.natural[i]]; })()
  }))()`);
  assert.equal(initial.year, 2023);
  assert.equal(initial.pyramidBars, 42);
  assert.equal(initial.heatCells, 21 * 101);
  assert.equal(initial.ageBands, 3);
  assert.equal(initial.countryLines, 5);
  assert.equal(initial.rateTicks, 91);
  assert.equal(initial.wheelControl, true);
  assert.deepEqual(initial.latest, {
    popYear: 2025,
    pop: 1406585000,
    birthYear: 2024,
    birth: 6.77,
    deathYear: 2024,
    death: 7.76
  });
  assert.deepEqual(initial.china2022, [6.77, 7.37, -0.6]);
  pass("两张图使用真实数据渲染，关键官方数值正确");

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
      settingsAtRight: Math.abs(toolbar.getBoundingClientRect().right - settings.getBoundingClientRect().right -
        parseFloat(getComputedStyle(toolbar).paddingRight)) < 1,
      agingStat: !!toolbar.querySelector('.aging-stat, #old-share'),
      oldControls: document.querySelectorAll('.dashboard .control-deck').length,
      settingsMax: document.querySelector('#year-settings input[name=year]').max,
      ageMax: document.querySelector('#year-range').max,
      ageEndLabel: document.querySelector('.py-heat-axis text:last-child').textContent
    };
  })()`), {
    title: "中国人口老龄化可视分析系统",
    groupName: "第7组",
    background: "rgb(0, 0, 0)",
    controlsInOrder: true,
    settingsAtRight: true,
    agingStat: false,
    oldControls: 0,
    settingsMax: "2050",
    ageMax: "2050",
    ageEndLabel: "2050"
  });
  pass("黑色顶栏省去年龄占比读数，设置位于最右端");

  assert.equal(await evaluate("document.querySelectorAll('.hero, .kpi-section, footer').length"), 0);
  assert.doesNotMatch(await evaluate("document.querySelector('#chart-pyramid svg').textContent"), /中国\s*·\s*2023 年/);
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('#chart-pyramid .py-column-label'), label => label.textContent)"),
    ["男", "万人", "女", "年龄", "各年龄组占全国人口比例"]);
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.visual-grid .chart-title'), title => title.textContent)"),
    ["中国人口生命周期演化", "五国人口结构演化轨迹"]);
  pass("首页仅保留两张复合图");

  assert.equal(await evaluate(`(() => {
    const white = 'rgb(255, 255, 255)';
    const panels = [...document.querySelectorAll('.visual-grid .panel')];
    const grid = document.querySelector('.visual-grid');
    return getComputedStyle(document.body).backgroundColor === 'rgb(243, 246, 247)' &&
      getComputedStyle(document.body, '::before').content === 'none' &&
      panels.every((panel, i) => {
        const css = getComputedStyle(panel);
        const heading = panel.querySelector('h2');
        return css.backgroundColor === white && css.borderRadius === '0px' &&
          css.borderLeftWidth === '1px' && css.borderRightWidth === '1px' &&
          heading.dataset.index === '0' + (i + 1) && parseFloat(getComputedStyle(heading).fontSize) >= 18;
      }) && parseFloat(getComputedStyle(grid).columnGap) >= 16;
  })()`), true);
  pass("浅灰蓝背景上的两张白色面板有直角边框和编号标题");

  assert.deepEqual(await evaluate(`(() => {
    const rows = [...document.querySelectorAll('.country-summary button')].map(el => el.children.length);
    const trajectories = [...document.querySelectorAll('.compare-series-item')].every(group => {
      const history = group.querySelector('.country-history-line');
      const projection = group.querySelector('.country-projection-line');
      const a = history.getPointAtLength(history.getTotalLength()), b = projection.getPointAtLength(0);
      return Math.hypot(a.x - b.x, a.y - b.y) < .01 && projection.hasAttribute('stroke-dasharray');
    });
    const gaps = [...document.querySelectorAll('.ring-gap')];
    return {
      rows, trajectories,
      guides: document.querySelectorAll('.adult-isoline, .equal-share').length,
      signs: new Set(gaps.map(path => path.getAttribute('fill'))).size,
      spans: gaps.every(path => path.getTotalLength() > 0 && path.__data__.rows.every(row =>
        path.classList.contains("increase") ? row.birth >= row.death : row.birth <= row.death)),
      summary: !!document.querySelector('.chart-summary')
    };
  })()`), {
    rows: [3, 3, 3, 3, 3], trajectories: true, guides: 4,
    signs: 2, spans: true, summary: false
  });
  assert.doesNotMatch(await evaluate("document.querySelector('.visual-grid').textContent"),
    /点击年龄组或年轮|点击国家进行对比|1950–2023 估算|2024–2050 预测|15–64 岁占比由左下至右上|世界银行|顺时针读年份|起预测|首次超/);
  assert.doesNotMatch(await evaluate("document.querySelector('.vital-svg').textContent"), /自然增加|自然减少|预测/);
  assert.doesNotMatch(await evaluate("document.querySelector('.country-summary').textContent"), /年 · (估算|预测)/);
  pass("布局精简后，轨迹衔接和年轮增减色带继续正常绘制");

  for (const year of [1950, 2050, 2023]) {
    await evaluate(`Viz.state.emit('year', ${year})`);
    await frames();
    const correct = await evaluate(`(() => {
      const year = Viz.state.get().year;
      const countries = [...document.querySelectorAll('.country-summary button')];
      return countries.length === 5 && countries.every(button => {
          const data = Viz.data.ageStructure(button.dataset.country);
          const index = data.years.indexOf(year);
          const counts = [data.age0to14[index], data.age15to64[index], data.age65plus[index]];
          const total = counts.reduce((a,b) => a+b, 0);
          const band = button.querySelector('.country-band');
          const parts = [...band.children];
          const width = band.getBoundingClientRect().width;
          return width > 0 && parts.length === 3 && parts.every((part,i) =>
            Math.abs(part.getBoundingClientRect().width - width * counts[i] / total) < .1) &&
            button.querySelector('.old-fraction').textContent === (counts[2] * 100 / total).toFixed(1) + '%';
        });
    })()`);
    assert.ok(correct, year + ' 年的五国色带应与各年龄段人数一致');
  }
  pass("五国年龄结构色带与老年占比随年份更新");

  await evaluate(`(() => {
    const hit = document.querySelector('.py-heat-hit');
    const p = hit.getBoundingClientRect();
    hit.dispatchEvent(new MouseEvent('click', {clientX: p.left + p.width * .5, clientY: p.top + 2}));
  })()`);
  await frames();
  assert.deepEqual(await evaluate(`[Viz.state.get().year, document.querySelector('#year-range').value,
    document.querySelector('#control-year').textContent, document.querySelector('#year-range').getAttribute('aria-valuetext')]`),
    [2000, "2000", "2000", "2000 年，历史估算"]);
  await evaluate(`(() => {
    const range = document.querySelector('#year-range');
    range.value = 2023;
    range.dispatchEvent(new Event('input'));
  })()`);
  await frames();
  assert.equal(await evaluate("Viz.state.get().year"), 2023);
  pass("热力图与顶部年份滑块联动");

  await evaluate("document.querySelector('.country-summary [data-country=USA] .country-band').click()");
  await frames();
  assert.equal(await evaluate("document.querySelector('.country-summary [aria-pressed=true]').dataset.country"), "USA");
  assert.deepEqual(await evaluate(`[Viz.state.get().compareCountry, document.querySelectorAll('.py-cell').length,
    document.querySelectorAll('.py-compare-line').length, document.querySelector('#clear-comparison').hidden]`),
    ["USA", 21 * 101, 2, false]);
  await evaluate("document.querySelector('#clear-comparison').click()");
  await frames();
  assert.equal(await evaluate("document.querySelectorAll('.py-compare-line').length"), 0);
  pass("点击国家按钮叠加两国人口占比轮廓，保留热力图");

  assert.equal(await evaluate("document.querySelectorAll('.panel-note, .compare-legend, .metric-switch, .population-toggle, .trend-annotations').length"), 0);
  assert.match(await evaluate("document.querySelector('#chart-compare .axis-label').textContent"), /65 岁及以上占比/);
  assert.equal(await evaluate("getComputedStyle(document.querySelector('#chart-compare .axis-label')).fontSize"),
    await evaluate("getComputedStyle(document.querySelector('.py-column-label')).fontSize"));
  assert.equal(await evaluate(`(() => {
    const first = document.querySelector('.panel-pyramid').getBoundingClientRect();
    const second = document.querySelector('.panel-compare').getBoundingClientRect();
    return first.top === second.top && first.bottom === second.bottom &&
      Math.abs(first.width / (first.width + second.width) - .56) < .001;
  })()`), true);
  pass("桌面两图并排且宽度比为 56:44");
  assert.deepEqual(await evaluate(`(() => {
    const ticks = [...document.querySelectorAll('.vital-year')];
    const history = document.querySelector('.ring-history .birth-line');
    const projected = document.querySelector('.ring-projection .birth-line');
    const a = history.getPointAtLength(history.getTotalLength()), b = projected.getPointAtLength(0);
    const angles = ticks.map(tick => tick.transform.baseVal[0].angle);
    return {
      ordered: angles.every((angle, i) => angle > 0 && angle < 360 && (!i || angle > angles[i-1])),
      dates: ticks.every((tick, i) => +tick.dataset.rateYear === 1960+i &&
        tick.classList.contains('projected') === (1960+i >= 2025)),
      linked: Math.hypot(a.x-b.x,a.y-b.y) < .01 && !!projected.getAttribute('stroke-dasharray'),
      lines: document.querySelectorAll('.ring-line').length,
      center: [document.querySelector('.ring-date').textContent, document.querySelector('.ring-value').textContent]
    };
  })()`), {ordered: true, dates: true, linked: true, lines: 4, center: ["2023","−1.48‰"]});
  pass("91 个年轮刻度顺时针排列，圆心显示年度增长率，2025 年起为虚线预测");
  await evaluate("Viz.state.emit('year', 1959)");
  await frames();
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.vital-number'), el => el.textContent)"), ["—", "—", "—"]);
  await evaluate("Viz.state.emit('year', 2023)");
  await frames();
  pass("1950–1959 年缺失的出生和死亡数据未当作零值");

  await sleep(200);
  await screenshot("smoke-desktop.png");
  pass("桌面整页截图");

  const trackingMarks = "document.querySelectorAll('#clear-cohort, .py-cohort, .py-bar.is-cohort, .vital-cohort').length";
  await clickRate("CHN", 1983);
  assert.deepEqual(await evaluate(`[
    Viz.state.get().year,
    document.querySelector('#control-year').textContent,
    document.querySelector('.ring-date').textContent,
    ${trackingMarks}
  ]`), [1983, "1983", "1983", 0]);
  if (process.env.VIZ_SCREENSHOT_DIR) await screenshot("ring-1983.png");
  await evaluate("document.querySelector('.ring-annotation').dispatchEvent(new MouseEvent('click', { bubbles: true }))");
  await frames();
  assert.equal(await evaluate("Viz.state.get().year"), 1963);
  assert.equal(await evaluate(trackingMarks), 0);
  pass("点击年轮或年轮标注只切换年份，热力图无世代轨迹");

  await evaluate("Viz.state.emit('year', 1977)");
  await frames();
  assert.deepEqual(await evaluate(`(() => {
    const tooltip = document.querySelector('#chart-pyramid .chart-tooltip');
    return [...document.querySelectorAll('.py-hit-band')].map(band => {
      band.dispatchEvent(new PointerEvent('pointerenter'));
      const content = [...tooltip.querySelectorAll('strong, .tip-key, .tip-value')].map(el => el.textContent);
      band.dispatchEvent(new FocusEvent('blur'));
      return content;
    });
  })()`), [
    ["1977 年 · 0–14 岁", "中国占比", "39.8%"],
    ["1977 年 · 15–64 岁", "中国占比", "56.1%"],
    ["1977 年 · 65 岁及以上", "中国占比", "4.1%"]
  ]);
  await evaluate(`(() => {
    const band = document.querySelector('.py-hit-band');
    band.dispatchEvent(new MouseEvent('click'));
    band.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  })()`);
  assert.equal(await evaluate("Viz.state.get().year"), 1977);
  pass("金字塔分段悬停时只显示所在大年龄段占比，点击和回车不会开始追踪");

  await evaluate(`(() => {
    const area = document.querySelector('.py-heat-hit');
    const box = area.getBoundingClientRect();
    const point = { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 };
    area.dispatchEvent(new PointerEvent('pointermove', point));
  })()`);
  assert.deepEqual(await evaluate(`(() => {
    const tooltip = document.querySelector('#chart-pyramid .chart-tooltip');
    return [tooltip.hidden, tooltip.querySelector('strong').textContent,
      [...tooltip.querySelectorAll('.tip-key')].map(el => el.textContent)];
  })()`), [false, "2000 年 · 50–54 岁", ["中国人口", "全国占比"]]);
  await evaluate(`(() => {
    const area = document.querySelector('.py-heat-hit');
    const box = area.getBoundingClientRect();
    area.dispatchEvent(new MouseEvent('click', { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 }));
  })()`);
  await frames();
  assert.equal(await evaluate("Viz.state.get().year"), 2000);
  pass("热力图提示显示对应的小年龄组，点击只切换年份");

  await clickCountry("JPN");
  assert.equal(await evaluate("Viz.state.get().compareCountry"), "JPN");
  assert.equal(await evaluate("document.querySelector('.py-compare-line').dataset.country"), "JPN");
  assert.equal(await evaluate("document.querySelectorAll('.vital-year').length"), 182);
  if (process.env.VIZ_SCREENSHOT_DIR) await screenshot("compare-desktop.png");
  await clickCountry("KOR");
  assert.equal(await evaluate("Viz.state.get().compareCountry"), "KOR");
  await clickCountry("KOR");
  assert.equal(await evaluate("Viz.state.get().compareCountry"), null);
  await evaluate("Viz.state.emit('year', 1980)");
  await frames();
  await clickCountry("JPN");
  assert.equal(await evaluate("Viz.state.get().year"), 1980);
  pass("点击轨迹圆点选国、换国、取消，金字塔与年轮同步响应");

  await clickRate("JPN", 2022);
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.vital-number'), el=>el.textContent)"),
    ["6.77‰", "7.37‰", "−0.60‰", "6.30‰", "12.90‰", "−6.60‰"]);
  await evaluate("document.querySelector('.vital-year-control').dispatchEvent(new KeyboardEvent('keydown', {key:'End'}))");
  await frames();
  assert.equal(await evaluate("Viz.state.get().year"), 2050);
  pass("两国按千分率列出出生、死亡和自然增长，键盘可选到预测年份");

  const tipStyles = [];
  for (const [chart, selector, event, leaveTarget = selector] of [
    ["pyramid", ".py-hit-band", "pointerenter", ".py-hit"],
    ["compare", ".country-point", "pointermove"],
    ["pyramid", ".vital-year-control .overlay", "pointermove", ".vital-year-control"]
  ]) {
    await evaluate(`(() => {
      const target = document.querySelector('#chart-${chart} ${selector}');
      const box = target.getBoundingClientRect();
      target.dispatchEvent(new PointerEvent('${event}', {
        bubbles: true, clientX: box.left + box.width * .06, clientY: box.top + box.height * .34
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
    if (selector.includes("vital")) {
      assert.equal(tip.rows, 6);
      assert.match(tip.title, /联合国预测/);
      assert.doesNotMatch(tip.text, /总人口/);
    }
    await evaluate(`document.querySelector('#chart-${chart} ${leaveTarget}').dispatchEvent(new PointerEvent('pointerleave'))`);
    if (chart === "pyramid") await frames();
    assert.ok(await evaluate(`document.querySelector('#chart-${chart} .chart-tooltip').hidden`));
  }
  assert.equal(tipStyles[0][1], "0px");
  assert.ok(tipStyles.every(style => JSON.stringify(style) === JSON.stringify(tipStyles[0])));
  pass("两图悬浮提示采用统一样式，预测区显示联合国数据");

  await evaluate(`(() => {
    const area = document.querySelector('.py-heat-hit');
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
  assert.equal(await evaluate("document.querySelector('#year-range').getAttribute('aria-valuetext')"), "2025 年，预测");
  pass("点击热力图同步年份、预测标识与金字塔");

  assert.deepEqual(await evaluate(`(() => {
    document.querySelector('#settings-button').click();
    const dialog = document.querySelector('#year-settings');
    const { year, start, end } = dialog.querySelector('form').elements;
    return [dialog.matches(':popover-open'), year.value, start.value, end.value];
  })()`), [true, "2025", "1950", "2050"]);

  await sleep(180);
  assert.equal(await evaluate(`(() => {
    const popup = document.querySelector('#year-settings');
    const trigger = document.querySelector('#settings-button').getBoundingClientRect();
    const toolbar = document.querySelector('.system-bar').getBoundingClientRect();
    const box = popup.getBoundingClientRect();
    return Math.abs(box.right - trigger.right) < 1 &&
      Math.abs(box.top - toolbar.bottom - 6) < 1 &&
      getComputedStyle(popup, '::backdrop').backgroundColor === 'rgba(0, 0, 0, 0)';
  })()`), true);
  if (process.env.VIZ_SCREENSHOT_DIR) await screenshot("settings-popover-desktop.png");
  await dragYearHandle(1950, 1980);
  await dragYearHandle(2050, 2035);
  assert.equal(await evaluate(`(() => {
    const black = 'rgb(0, 0, 0)';
    const style = selector => getComputedStyle(document.querySelector(selector));
    const corners = document.querySelectorAll('.settings-trigger, .country-band, .country-summary button, ' +
      '#year-settings, #year-settings button, .year-stepper, .settings-year-range label, .speed-options, .speed-options span');
    return style('#play-button').borderRadius === '50%' &&
      [...corners].every(el => getComputedStyle(el).borderRadius === '0px') &&
      style('#settings-full').color === black && style('.settings-heading svg').color === black &&
      style('.settings-apply').backgroundColor === black &&
      style('.speed-options input:checked + span').backgroundColor === black &&
      getComputedStyle(document.querySelector('.interval-track'), '::after').backgroundImage.includes(black);
  })()`), true);
  pass("播放键为圆形，设置面板和按钮保留直角，历史滑轨及选中项为黑色");
  assert.deepEqual(await evaluate(`(() => {
    const { start, end, speed } = document.querySelector('#year-settings-form').elements;
    document.querySelector('input[name="speed"][value="1.5"]').click();
    const state = Viz.state.get();
    return [start.value, end.value, speed.value, state.playbackRange, state.playbackSpeed];
  })()`), ["1980", "2035", "1.5", null, 1]);
  await captureSettings("settings-interval.png");
  const outside = await evaluate(`(() => {
    const box = document.querySelector('#pyramid-heading').getBoundingClientRect();
    return { x: box.left + 4, y: box.top + 4 };
  })()`);
  await rpc("Input.dispatchMouseEvent", { type: "mousePressed", ...outside, button: "left", buttons: 1, clickCount: 1 });
  await rpc("Input.dispatchMouseEvent", { type: "mouseReleased", ...outside, button: "left", buttons: 0, clickCount: 1 });
  assert.equal(await evaluate("document.querySelector('#year-settings').matches(':popover-open')"), false);
  await evaluate("document.querySelector('#settings-button').click()");
  assert.deepEqual(await evaluate(`(() => {
    const { start, end, speed } = document.querySelector('#year-settings-form').elements;
    return [start.value, end.value, speed.value];
  })()`), ["1950", "2050", "1"]);
  pass("双滑块同步起止年份，点外部放弃尚未应用的区间和倍速");
  await rpc("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await rpc("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  assert.equal(await evaluate("document.querySelector('#year-settings').matches(':popover-open')"), false);
  await evaluate("document.querySelector('#settings-button').click()");
  pass("设置面板从顶栏右下展开，点击外部或按 Esc 可收起");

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
    return [document.querySelector('#year-settings').matches(':popover-open'), end.validity.customError, Viz.state.get().year];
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
  assert.equal(await evaluate("document.querySelector('#year-settings').matches(':popover-open')"), false);
  assert.equal(await evaluate("Viz.state.get().year"), 2050);
  assert.deepEqual(await evaluate("Viz.state.get().playbackRange"), [2048, 2050]);
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.interval-track input'), input => input.valueAsNumber)"), [2048, 2050]);
  assert.equal(await evaluate("document.querySelector('.ring-date').textContent"), "2050");
  await evaluate("Viz.state.emit('year', 2100)");
  assert.equal(await evaluate("Viz.state.get().year"), 2050);
  pass("年份设置可调整当前年份和播放区间，并校验起止顺序");

  const beforeDrag = await evaluate("Viz.state.get()");
  await dragAcrossRing();
  assert.deepEqual(await evaluate("Viz.state.get()"), beforeDrag);
  assert.equal(await evaluate("document.querySelector('.vital-svg .selection, #clear-brush')"), null);
  pass("拖动年轮不会选中年份、绘制区间或调整播放范围");

  await clickRate("JPN", 2040);
  assert.equal(await evaluate("Viz.state.get().year"), 2040);
  assert.deepEqual(await evaluate("Viz.state.get().playbackRange"), [2048, 2050]);
  await evaluate("Viz.state.emit('year',2050)");
  await frames();
  pass("点选年轮切换年份并沿用设置中的播放范围");

  await clickCountry("CHN");
  assert.equal(await evaluate("Viz.state.get().compareCountry"), null);
  assert.equal(await evaluate("document.querySelectorAll('#chart-pyramid .py-compare-line').length"), 0);
  assert.equal(await evaluate("document.querySelectorAll('.vital-year').length"), 91);
  assert.equal(await evaluate("document.querySelectorAll('.py-cell').length"), 21 * 101);
  assert.equal(await evaluate("document.querySelector('.vital-series').dataset.country"), "CHN");
  pass("取消对比后恢复中国年轮");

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

  const intervals = await evaluate(`(() => {
    const play = document.querySelector('#play-button');
    const form = document.querySelector('#year-settings-form');
    const nativeInterval = window.setInterval;
    const delays = [];
    for (const rate of [0.5, 1.5, 2, 1]) {
      document.querySelector('#settings-button').click();
      form.querySelector('input[name="speed"][value="' + rate + '"]').click();
      form.requestSubmit();
      window.setInterval = (fn, ms, ...args) => {
        delays.push([Viz.state.get().playbackSpeed, ms]);
        return nativeInterval(fn, ms, ...args);
      };
      try {
        play.click();
        play.click();
      } finally {
        window.setInterval = nativeInterval;
      }
    }
    return delays;
  })()`);
  assert.deepEqual(intervals, [[0.5, 160], [1.5, 80 / 1.5], [2, 40], [1, 80]]);
  pass("四档倍速按选定比例调整逐年播放的间隔");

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
      const box = selector => document.querySelector(selector).getBoundingClientRect();
      const wheel = box('.vital-svg'), bands = box('.country-summary');
      const labels = Array.from(compare.querySelectorAll('.country-end-label'), label => label.getBoundingClientRect());
      return {
        fits: page.scrollHeight <= page.clientHeight + 1 && page.scrollWidth <= page.clientWidth + 1,
        panelsVisible: panels.every(panel => panel.getBoundingClientRect().bottom + window.scrollY <= page.clientHeight + 1),
        topRowAligned: pyramid.getBoundingClientRect().top === compare.getBoundingClientRect().top,
        aligned: pyramid.clientHeight === compare.clientHeight && pyramid.clientHeight > 250,
        labelsSpaced: labels.length === 5 && labels.every((a, i) => labels.slice(i + 1).every(b =>
          a.left >= b.right || b.left >= a.right || a.top >= b.bottom || b.top >= a.bottom)),
        rendered: Math.abs(wheel.top - bands.top) < 1 && Math.abs(wheel.height / pyramid.clientHeight - .38) < .002 &&
          Math.abs(box('.py-svg').bottom - wheel.top) < 1 &&
          Math.abs(box('.compare-svg').bottom - bands.top) < 1 &&
          [...document.querySelectorAll('.evolution-chart svg')].every(svg =>
            Math.abs(svg.viewBox.baseVal.height - svg.getBoundingClientRect().height) <= 1)
      };
    })()`);
    assert.deepEqual(desktop, {
      fits: true, panelsVisible: true, topRowAligned: true, aligned: true, labelsSpaced: true, rendered: true
    }, `${width}×${height} 的桌面窗口应完整显示两张图`);
  }
  pass("常见桌面窗口尺寸下两张图均可在一屏查看");

  await rpc("Emulation.setDeviceMetricsOverride", { width: 768, height: 640, deviceScaleFactor: 1, mobile: false });
  await frames();
  assert.equal(await evaluate(`(() => {
    const top = selector => document.querySelector(selector).getBoundingClientRect().top;
    return Math.abs(top('.vital-svg') - top('.country-summary')) < 1 &&
      [...document.querySelectorAll('.chart-heading')].every(el => el.scrollWidth <= el.clientWidth + 1);
  })()`), true);
  pass("平板窄屏时两栏分区仍对齐");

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
    assert.deepEqual(await evaluate(`(() => {
      const toggle = document.querySelector('#toggle-growth');
      const ages = document.querySelector('#chart-age-structure');
      const growth = document.querySelector('#chart-growth');
      toggle.click();
      const expanded = ages.hidden && !growth.hidden && toggle.getAttribute('aria-pressed') === 'true';
      const bars = growth.querySelectorAll('.growth-bar').length;
      toggle.click();
      return [expanded, bars, !ages.hidden && growth.hidden];
    })()`), [true, 6, true]);
  }
  pass("A 自测页可在真实和模拟数据模式下切换至老年人口增量分解");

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
    lifecycleHeight: document.querySelector('#chart-pyramid').getBoundingClientRect().height,
    compareHeight: document.querySelector('#chart-compare').getBoundingClientRect().height,
    lifecycleAboveCompare: document.querySelector('.panel-pyramid').getBoundingClientRect().bottom <=
      document.querySelector('.panel-compare').getBoundingClientRect().top
  })`);
  assert.ok(mobile.scrollWidth <= mobile.clientWidth + 1, "移动端出现横向溢出");
  assert.equal(Math.round(mobile.lifecycleHeight), 680);
  assert.equal(Math.round(mobile.compareHeight), 620);
  assert.equal(mobile.lifecycleAboveCompare, true);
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
  assert.equal(await evaluate("document.querySelector('#year-settings').matches(':popover-open')"), true);
  assert.deepEqual(await evaluate(`(() => {
    const form = document.querySelector('#year-settings-form');
    const { year, start, end } = form.elements;
    const before = [year.valueAsNumber === Viz.state.get().year, start.valueAsNumber, end.valueAsNumber];
    year.value = '1950';
    document.querySelector('#settings-cancel').click();
    return [...before, document.querySelector('#year-settings').matches(':popover-open'), Viz.state.get().year !== 1950];
  })()`), [true, 2048, 2050, false, true]);
  pass("移动端可点按设置键打开浮层，取消时保留已应用的年份");

  await evaluate("Viz.state.emit('country', 'JPN')");
  await frames();
  await clickRate("CHN", 1963, true);
  assert.equal(await evaluate("Viz.state.get().year"), 1963);
  assert.equal(await evaluate("document.querySelectorAll('.py-cohort, .vital-cohort').length"), 0);
  assert.equal(await evaluate("document.querySelectorAll('.vital-year').length"), 182);
  pass("触屏点按年轮只切换年份");

  await rpc("Emulation.setDeviceMetricsOverride", { width: 320, height: 720, deviceScaleFactor: 1, mobile: true });
  await frames();
  assert.equal(await evaluate(`(() => {
    const box = selector => document.querySelector(selector).getBoundingClientRect();
    const axis = box('.compare-svg .chart-axis .axis-label:last-child');
    return axis.right <= 320 && document.documentElement.scrollWidth <= 320 &&
      [...document.querySelectorAll('.country-summary button, .country-columns, .chart-heading')].every(el =>
        el.scrollWidth <= el.clientWidth + 1);
  })()`), true);
  pass("320px 手机双国对比时，横轴文字、标题和五国色带不溢出");

  await evaluate("window.scrollTo({top:0,behavior:'instant'}); document.querySelector('#settings-button').click()");
  await sleep(180);
  assert.equal(await evaluate(`(() => {
    const popup = document.querySelector('#year-settings');
    const trigger = document.querySelector('#settings-button').getBoundingClientRect();
    const box = popup.getBoundingClientRect();
    return popup.matches(':popover-open') && box.top > trigger.bottom && box.left >= 0 &&
      Math.abs(box.right - trigger.right) < 1 && popup.scrollWidth <= popup.clientWidth;
  })()`), true);
  pass("320px 手机上的设置浮层贴右展开且内容没有横向溢出");
  await dragYearHandle(2048, 1980, true);
  await dragYearHandle(2050, 2035, true);
  assert.deepEqual(await evaluate(`(() => {
    const { start, end } = document.querySelector('#year-settings-form').elements;
    return [start.value, end.value];
  })()`), ["1980", "2035"]);
  pass("手机上可用触屏分别拖动相邻的播放区间滑块");
  if (process.env.VIZ_SCREENSHOT_DIR) await screenshot("settings-popover-mobile.png");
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
