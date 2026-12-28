import assert from "node:assert/strict";
import { evaluate, frames, rpc, runInBrowser, saveScreenshot, sleep } from "./browser.mjs";

const passes = [];

function pass(name) {
  passes.push(name);
}

async function screenshot(fileName) {
  await evaluate("window.scrollTo({ top: 0, behavior: 'instant' })");
  await frames();
  const { cssContentSize: size } = await rpc("Page.getLayoutMetrics");
  await saveScreenshot(fileName, { x: 0, y: 0, width: size.width, height: size.height, scale: 1 });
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
  await saveScreenshot(fileName, clip, false);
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

async function clickRate(country, year) {
  await evaluate("document.querySelector('.vital-rates').scrollIntoView({behavior:'instant', block:'center'})");
  await frames();
  const point = await ringPoint(country, year);
  await rpc("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
  await rpc("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", buttons: 1, clickCount: 1 });
  await rpc("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", buttons: 0, clickCount: 1 });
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

async function dragYearHandle(from, to) {
  const { left, width, y, min, max } = await evaluate(`(() => {
    const track = document.querySelector('.interval-track');
    const box = track.getBoundingClientRect();
    const thumb = parseFloat(getComputedStyle(track).getPropertyValue('--thumb'));
    return { left: box.left + thumb / 2, width: box.width - thumb, y: box.top + box.height / 2,
      ...Viz.state.yearRange };
  })()`);
  const point = year => ({ x: left + width * (year - min) / (max - min), y });
  await rpc("Input.dispatchMouseEvent", { type: "mousePressed", ...point(from), button: "left", buttons: 1, clickCount: 1 });
  await rpc("Input.dispatchMouseEvent", { type: "mouseMoved", ...point(to), button: "left", buttons: 1 });
  await rpc("Input.dispatchMouseEvent", { type: "mouseReleased", ...point(to), button: "left", buttons: 0, clickCount: 1 });
  await frames();
}

await runInBrowser(async (runtimeErrors) => {
  const initial = await evaluate(`(() => ({
    year: Viz.state.get().year,
    heatCells: document.querySelectorAll('#chart-pyramid .py-cell').length,
    ageBands: document.querySelectorAll('#chart-pyramid .py-hit-band').length,
    countryLines: document.querySelectorAll('#chart-compare .compare-series-item').length,
    rateTicks: document.querySelectorAll('.vital-year').length,
    wheelControl: !!document.querySelector('.vital-year-control .overlay'),
    latest: Viz.data.latest(),
    china2022: (() => { const r = Viz.data.rates('CHN'); const i = r.yearsRates.indexOf(2022); return [r.birth[i], r.death[i], r.natural[i]]; })()
  }))()`);
  assert.equal(initial.year, 2023);
  assert.equal(initial.heatCells, 21 * 91);
  assert.equal(initial.ageBands, 0);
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
      settingsMin: document.querySelector('#year-settings input[name=year]').min,
      ageMin: document.querySelector('#year-range').min,
      heatYears: Array.from(document.querySelectorAll('.py-heat-axis text'), tick => Number(tick.textContent)),
      ringStartLabel: document.querySelector('.vital-tick').textContent,
      settingsMax: document.querySelector('#year-settings input[name=year]').max,
      ageMax: document.querySelector('#year-range').max
    };
  })()`), {
    title: "中国人口老龄化可视分析系统",
    groupName: "第7组",
    background: "rgb(0, 0, 0)",
    controlsInOrder: true,
    settingsAtRight: true,
    agingStat: false,
    oldControls: 0,
    settingsMin: "1960",
    ageMin: "1960",
    heatYears: [1960, 1970, 1980, 1990, 2000, 2010, 2020, 2030, 2040, 2050],
    ringStartLabel: "1960",
    settingsMax: "2050",
    ageMax: "2050"
  });
  pass("黑色顶栏省去年龄占比读数，设置位于最右端");

  assert.equal(await evaluate("document.querySelectorAll('.hero, .kpi-section, footer').length"), 0);
  assert.doesNotMatch(await evaluate("document.querySelector('#chart-pyramid svg').textContent"), /中国\s*·\s*2023 年/);
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('#chart-pyramid .py-column-label'), label => label.textContent)"),
    ["年龄", "各年龄组占全国人口比例"]);
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.visual-grid .chart-title'), title => title.textContent)"),
    ["中国人口生命周期演化", "五国人口结构演化轨迹"]);
  assert.equal(await evaluate("document.querySelectorAll('.py-bar, .py-bars, .py-contours, .py-axes, .country-summary, .country-band').length"), 0);
  pass("首页移除人口金字塔与五国色带，保留热力图、年轮与五国轨迹");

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
    const trajectories = [...document.querySelectorAll('.compare-series-item')].every(group => {
      const history = group.querySelector('.country-history-line');
      const projection = group.querySelector('.country-projection-line');
      const a = history.getPointAtLength(history.getTotalLength()), b = projection.getPointAtLength(0);
      return Math.hypot(a.x - b.x, a.y - b.y) < .01 && projection.hasAttribute('stroke-dasharray');
    });
    const gaps = [...document.querySelectorAll('.ring-gap')];
    return {
      trajectories,
      guides: document.querySelectorAll('.adult-isoline, .equal-share').length,
      signs: new Set(gaps.map(path => path.getAttribute('fill'))).size,
      spans: gaps.every(path => path.getTotalLength() > 0 && path.__data__.rows.every(row =>
        path.classList.contains("increase") ? row.birth >= row.death : row.birth <= row.death)),
      summary: !!document.querySelector('.chart-summary')
    };
  })()`), {
    trajectories: true, guides: 4,
    signs: 2, spans: true, summary: false
  });
  assert.doesNotMatch(await evaluate("document.querySelector('.visual-grid').textContent"),
    /点击年龄组或年轮|点击国家进行对比|1960–2023 估算|2024–2050 预测|15–64 岁占比由左下至右上|世界银行|顺时针读年份|起预测|首次超/);
  assert.doesNotMatch(await evaluate("document.querySelector('.vital-svg').textContent"), /自然增加|自然减少|预测/);
  pass("布局精简后，轨迹衔接和年轮增减色带继续正常绘制");

  for (const year of [1960, 2050, 2023]) {
    await evaluate(`Viz.state.emit('year', ${year})`);
    await frames();
    const correct = await evaluate(`(() => {
      const year = Viz.state.get().year;
      const points = [...document.querySelectorAll('.country-point')];
      return points.length === 5 && points.every(point => {
        const data = Viz.data.ageStructure(point.dataset.country);
        const index = data.years.indexOf(year);
        const counts = [data.age0to14[index], data.age15to64[index], data.age65plus[index]];
        const total = counts.reduce((a, b) => a + b, 0);
        const label = point.getAttribute('aria-label');
        return counts.every(n => label.includes((100 * n / total).toFixed(2) + '%'));
      });
    })()`);
    assert.ok(correct, year + ' 年的五国轨迹点应与各年龄段人数一致');
  }
  pass("五国轨迹点的三组年龄占比随年份更新");

  await evaluate(`(() => {
    const hit = document.querySelector('.py-heat-hit');
    const p = hit.getBoundingClientRect();
    hit.dispatchEvent(new MouseEvent('click', {clientX: p.left + p.width * .5, clientY: p.top + 2}));
  })()`);
  await frames();
  assert.deepEqual(await evaluate(`[Viz.state.get().year, document.querySelector('#year-range').value,
    document.querySelector('#control-year').textContent, document.querySelector('#year-range').getAttribute('aria-valuetext')]`),
    [2005, "2005", "2005", "2005 年，历史估算"]);
  await evaluate(`(() => {
    const range = document.querySelector('#year-range');
    range.value = 2023;
    range.dispatchEvent(new Event('input'));
  })()`);
  await frames();
  assert.equal(await evaluate("Viz.state.get().year"), 2023);
  pass("热力图与顶部年份滑块联动");

  await evaluate(`(() => {
    const point = document.querySelector('.country-point[data-country=USA]');
    point.focus();
    point.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  })()`);
  await frames();
  assert.deepEqual(await evaluate(`[Viz.state.get().compareCountry, document.querySelectorAll('.py-cell').length,
    document.querySelector('.country-point[aria-pressed=true]').dataset.country,
    document.querySelectorAll('.vital-series').length, document.querySelector('#clear-comparison').hidden]`),
    ["USA", 21 * 91, "USA", 2, false]);
  await evaluate("document.querySelector('#clear-comparison').click(); document.activeElement.blur()");
  await frames();
  assert.equal(await evaluate("document.querySelectorAll('.vital-series').length"), 1);
  pass("键盘选择轨迹点后显示双年轮，保留热力图，取消后恢复");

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
  await evaluate(`(() => {
    const area = document.querySelector('.py-heat-hit');
    const first = document.querySelector('.py-cell').getBoundingClientRect();
    area.dispatchEvent(new MouseEvent('click', {
      clientX: first.left + first.width / 2, clientY: first.top + first.height / 2
    }));
  })()`);
  await frames();
  assert.deepEqual(await evaluate(`[
    Viz.state.get().year, document.querySelector('#year-range').value,
    document.querySelector('.py-cell').__data__.year, document.querySelector('.ring-date').textContent,
    [...document.querySelectorAll('.compare-series-item')].map(item => item.__data__.rows[0].year)
  ]`), [1960, "1960", 1960, "1960", [1960, 1960, 1960, 1960, 1960]]);
  if (process.env.VIZ_SCREENSHOT_DIR) await screenshot("start-1960.png");
  await evaluate("Viz.state.emit('year', 1959)");
  assert.equal(await evaluate("Viz.state.get().year"), 1960);
  await evaluate("Viz.state.emit('year', 2023)");
  await frames();
  pass("点击热力图首列选中 1960 年，年轮、五国轨迹和年份控件同步");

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
  })()`), [false, "2005 年 · 50–54 岁", ["中国人口", "全国占比"]]);
  await evaluate(`(() => {
    const area = document.querySelector('.py-heat-hit');
    const box = area.getBoundingClientRect();
    area.dispatchEvent(new MouseEvent('click', { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 }));
  })()`);
  await frames();
  assert.equal(await evaluate("Viz.state.get().year"), 2005);
  pass("热力图提示显示对应的小年龄组，点击只切换年份");

  await clickCountry("JPN");
  assert.equal(await evaluate("Viz.state.get().compareCountry"), "JPN");
  assert.equal(await evaluate("document.querySelector('.country-point[aria-pressed=true]').dataset.country"), "JPN");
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
  pass("点击轨迹圆点选国、换国、取消，年轮同步响应");

  await clickRate("JPN", 2022);
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.vital-number'), el=>el.textContent)"),
    ["6.77‰", "7.37‰", "−0.60‰", "6.30‰", "12.90‰", "−6.60‰"]);
  await evaluate("document.querySelector('.vital-year-control').dispatchEvent(new KeyboardEvent('keydown', {key:'End'}))");
  await frames();
  assert.equal(await evaluate("Viz.state.get().year"), 2050);
  pass("两国按千分率列出出生、死亡和自然增长，键盘可选到预测年份");

  const tipStyles = [];
  for (const [chart, selector, event, leaveTarget = selector] of [
    ["pyramid", ".py-heat-hit", "pointermove"],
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
    const { min, max } = Viz.state.yearRange;
    const fraction = (2025 - min + .5) / (max - min + 1);
    area.dispatchEvent(new MouseEvent('click', { clientX: box.left + box.width * fraction, clientY: box.top + box.height / 2 }));
  })()`);
  await frames();
  assert.equal(await evaluate("Viz.state.get().year"), 2025);
  assert.equal(await evaluate("document.querySelector('.ring-date').textContent"), "2025");
  assert.equal(await evaluate("document.querySelector('#year-range').getAttribute('aria-valuetext')"), "2025 年，预测");
  pass("点击热力图同步年份、预测标识与年轮");

  assert.deepEqual(await evaluate(`(() => {
    document.querySelector('#settings-button').click();
    const dialog = document.querySelector('#year-settings');
    const { year, start, end } = dialog.querySelector('form').elements;
    return [dialog.matches(':popover-open'), year.value, start.value, end.value];
  })()`), [true, "2025", "1960", "2050"]);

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
  await dragYearHandle(1960, 1980);
  await dragYearHandle(2050, 2035);
  assert.equal(await evaluate(`(() => {
    const black = 'rgb(0, 0, 0)';
    const style = selector => getComputedStyle(document.querySelector(selector));
    const corners = document.querySelectorAll('.settings-trigger, ' +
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
  })()`), ["1960", "2050", "1"]);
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
    slider.value = 1960;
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
  })()`), [true, true, "1967", "1966", "1966", "1960", "2050", 2025]);
  await captureSettings("year-settings.png");
  await evaluate("document.querySelector('#settings-close').click()");
  assert.equal(await evaluate("Viz.state.get().year"), 2025);
  await evaluate("document.querySelector('#settings-button').click()");
  assert.deepEqual(await evaluate(`(() => {
    const form = document.querySelector('#year-settings-form');
    const year = form.elements.year;
    const restored = year.value;
    const rejected = [1959, 2051].map(value => {
      year.value = value;
      form.requestSubmit();
      return year.getAttribute('aria-invalid') === 'true' && !document.querySelector('#year-error').hidden;
    });
    return [restored, rejected, Viz.state.get().year];
  })()`), ["2025", [true, true], 2025]);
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
  assert.equal(await evaluate("document.querySelectorAll('.py-cell').length"), 21 * 91);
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
  for (const [width, height] of [[1920, 1080], [1707, 1067], [1440, 900], [1366, 768], [1280, 720], [1024, 640]]) {
    const deviceScaleFactor = width === 1707 ? 1.5 : 1;
    await rpc("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor, mobile: false });
    await frames();
    if (process.env.VIZ_SCREENSHOT_DIR && width === 1366) await screenshot("forecast-desktop.png");
    const desktop = await evaluate(`(() => {
      const page = document.documentElement;
      const panels = [...document.querySelectorAll('.dashboard .panel')];
      const pyramid = document.querySelector('#chart-pyramid');
      const compare = document.querySelector('#chart-compare');
      const box = selector => document.querySelector(selector).getBoundingClientRect();
      const wheel = box('.vital-svg'), heat = box('.py-heat-hit'), plot = box('.compare-svg');
      const labels = Array.from(compare.querySelectorAll('.country-end-label'), label => label.getBoundingClientRect());
      return {
        fits: page.scrollHeight <= page.clientHeight + 1 && page.scrollWidth <= page.clientWidth + 1,
        panelsVisible: panels.every(panel => panel.getBoundingClientRect().bottom + window.scrollY <= page.clientHeight + 1),
        topRowAligned: pyramid.getBoundingClientRect().top === compare.getBoundingClientRect().top,
        aligned: pyramid.clientHeight === compare.clientHeight && pyramid.clientHeight > 250,
        labelsSpaced: labels.length === 5 && labels.every((a, i) => labels.slice(i + 1).every(b =>
          a.left >= b.right || b.left >= a.right || a.top >= b.bottom || b.top >= a.bottom)),
        rendered: heat.width > pyramid.clientWidth * .8 && Math.abs(wheel.height / pyramid.clientHeight - .38) < .002 &&
          Math.abs(box('.py-svg').bottom - wheel.top) < 1 &&
          Math.abs(plot.top - box('.py-svg').top) < 1 && Math.abs(plot.bottom - wheel.bottom) < 1 &&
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
    const box = selector => document.querySelector(selector).getBoundingClientRect();
    return Math.abs(box('.vital-svg').bottom - box('.compare-svg').bottom) < 1 &&
      box('.py-heat-hit').width > box('.py-svg').width * .8 &&
      [...document.querySelectorAll('.chart-heading')].every(el => el.scrollWidth <= el.clientWidth + 1);
  })()`), true);
  pass("较窄的桌面窗口下两栏分区仍对齐");
  assert.ok(await evaluate(`(() => {
    const ticks = [...document.querySelectorAll('.py-heat-axis text')];
    const boxes = ticks.map(tick => tick.getBoundingClientRect());
    const center = box => box.left + box.width / 2;
    const gap = center(boxes[1]) - center(boxes[0]);
    return ticks.length === 10 && ticks.every((tick, i) =>
      Number(tick.textContent) === 1960 + 10 * i &&
      Math.abs(center(boxes[i]) - center(boxes[0]) - gap * i) < 1 &&
      (!i || boxes[i - 1].right < boxes[i].left));
  })()`));
  pass("热力图横轴每十年等距标注，窄窗口下年份不重叠");

  assert.deepEqual(runtimeErrors, [], "页面存在运行时错误：" + runtimeErrors.join("\n | "));
  pass("控制台无运行时错误");

  console.log(`[ok] ${passes.length} 组浏览器交互检查通过`);
  passes.forEach((name) => console.log("[ok] " + name));
});
