(function () {
  "use strict";

  window.Viz = window.Viz || {};
  window.Viz.charts = window.Viz.charts || {};

  const { countries: countryColors, move } = window.Viz.chartTheme;
  const METRICS = [
    { key: "birth", label: "出生率", color: "#356fa3" },
    { key: "death", label: "死亡率", color: "#c95543" },
    { key: "natural", label: "自然增长率", color: "#183b40" }
  ];
  const PROJECTION_END_YEAR = 2050;

  let hostEl, plotEl, tooltip, ctxRef, lastState;
  let lastWidth = 0;
  let lastHeight = 0;
  let selectedMetric = null;
  let renderedMetric = null;
  let applyingBrush = false;
  let suppressClickUntil = 0;
  let positionYear;

  function init(host, ctx) {
    hostEl = host;
    ctxRef = ctx;
    lastState = null;
    selectedMetric = null;
    suppressClickUntil = 0;
    host.innerHTML = '<div class="trend-shell"><div class="trend-legend"></div><div class="trend-plot"></div></div>';
    const legend = host.querySelector(".trend-legend");
    legend.innerHTML = METRICS.map(metric =>
      `<button type="button" data-trend-metric="${metric.key}"><i class="legend-stroke" style="background:${metric.color}" aria-hidden="true"></i><span>${metric.label}</span></button>`
    ).join("");
    legend.insertAdjacentHTML("beforeend", '<span class="trend-countries"></span>');
    legend.querySelectorAll("button").forEach(button => {
      button.addEventListener("click", () => toggleMetric(button.dataset.trendMetric));
    });
    plotEl = host.querySelector(".trend-plot");
    tooltip = window.Viz.createChartTooltip(host);
  }

  function toggleMetric(key, pointer) {
    selectedMetric = selectedMetric === key ? null : key;
    render(lastState, pointer);
  }

  function buildSeries(code, name) {
    const rates = ctxRef.data.rates(code);
    const historical = rates.yearsRates.map((year, index) => ({
      year, birth: rates.birth[index], death: rates.death[index], natural: rates.natural[index]
    }));
    const lastYear = ctxRef.yearRange?.max ?? PROJECTION_END_YEAR;
    const projected = ctxRef.data.rateProjection(code).filter(row => row.year <= lastYear);
    return {
      code, name, historical, projected,
      byYear: new Map([...historical, ...projected].map(row => [row.year, row]))
    };
  }

  // 在相邻年度之间按直线插值求交点，使两种填色恰好在曲线相交处交接。
  function drawRateGap(root, points, x, y) {
    const runs = [];
    let run;
    for (const point of points) {
      if (!Number.isFinite(point.birth) || !Number.isFinite(point.death)) {
        run = null;
        continue;
      }
      const delta = point.birth - point.death;
      const previous = run?.rows.at(-1);
      if (!previous || point.year !== previous.year + 1) {
        run = { positive: delta >= 0, rows: [point] };
        runs.push(run);
        continue;
      }
      if ((delta >= 0) !== run.positive) {
        const before = previous.birth - previous.death;
        const t = before / (before - delta);
        const rate = previous.birth + t * (point.birth - previous.birth);
        const crossing = { year: previous.year + t, birth: rate, death: rate };
        run.rows.push(crossing);
        run = { positive: !run.positive, rows: [crossing] };
        runs.push(run);
      }
      run.rows.push(point);
    }
    const area = d3.area().x(d => x(d.year)).y0(d => y(d.death)).y1(d => y(d.birth));
    root.append("g").attr("class", "rate-gaps").selectAll("path").data(runs).join("path")
      .attr("class", d => d.positive ? "gap-positive" : "gap-negative")
      .attr("fill", d => d.positive ? METRICS[0].color : METRICS[1].color)
      .attr("fill-opacity", d => d.positive ? .17 : .25).attr("d", d => area(d.rows));
  }

  function render(state, pointer) {
    if (!plotEl) return;
    if (!state.compareCountry) selectedMetric = null;
    const rect = plotEl.getBoundingClientRect();
    if (lastState && state.cohort === lastState.cohort && state.compareCountry === lastState.compareCountry &&
        state.brushRange === lastState.brushRange && renderedMetric === selectedMetric &&
        rect.width === lastWidth && rect.height === lastHeight) {
      if (lastState.year !== state.year) positionYear(state, true);
      lastState = state;
      return;
    }

    lastState = state;
    lastWidth = rect.width;
    lastHeight = rect.height;
    renderedMetric = selectedMetric;

    const china = buildSeries("CHN", "中国");
    const compareCountry = ctxRef.data.meta().countries.find(country => country.code === state.compareCountry);
    const allSeries = compareCountry ? [china, buildSeries(compareCountry.code, compareCountry.name)] : [china];
    const visibleMetrics = selectedMetric ? METRICS.filter(metric => metric.key === selectedMetric) : METRICS;
    hostEl.querySelectorAll("[data-trend-metric]").forEach(button => {
      button.disabled = !compareCountry;
      button.setAttribute("aria-pressed", String(button.dataset.trendMetric === selectedMetric));
    });
    const lineColor = (series, metric) => selectedMetric ? countryColors[series.code] : metric.color;
    const countryLegend = hostEl.querySelector(".trend-countries");
    countryLegend.replaceChildren();
    if (compareCountry) {
      for (const series of allSeries) {
        const name = document.createElement("span");
        name.textContent = series.name;
        name.style.color = selectedMetric ? countryColors[series.code] : "#435458";
        countryLegend.append(name);
      }
    }
    const firstYear = china.historical[0].year;
    const forecastFrom = china.projected[0]?.year;
    const lastYear = china.projected.at(-1)?.year ?? china.historical.at(-1).year;

    const width = Math.max(260, rect.width || hostEl.clientWidth || 720);
    const height = Math.max(150, rect.height || 284);
    const narrow = width < 620;
    const margin = { top: 14, right: 20, bottom: 34, left: narrow ? 40 : 48 };
    const innerWidth = width - margin.left - margin.right;
    const innerHeight = height - margin.top - margin.bottom;
    const values = allSeries.flatMap(series => Array.from(series.byYear.values(), row =>
      METRICS.map(metric => row[metric.key])
    )).flat().filter(Number.isFinite);
    const yMin = Math.min(0, Math.floor((d3.min(values) ?? 0) / 10) * 10);
    const yMax = Math.max(10, Math.ceil((d3.max(values) ?? 40) / 10) * 10);
    const x = d3.scaleLinear().domain([firstYear, lastYear]).range([0, innerWidth]).clamp(true);
    const y = d3.scaleLinear().domain([yMin, yMax]).range([innerHeight, 0]);
    const percent = d3.format(".3~%");
    const formatRate = value => percent(value / 1000);

    tooltip.hide();
    d3.select(plotEl).selectAll("svg").remove();
    const svg = d3.select(plotEl).append("svg")
      .attr("class", "chart-svg trend-svg")
      .attr("viewBox", `0 0 ${width} ${height}`)
      .attr("role", "img")
      .attr("aria-labelledby", "trend-chart-title trend-chart-desc");
    svg.append("title").attr("id", "trend-chart-title").text("出生率、死亡率与自然增长率");
    svg.append("desc").attr("id", "trend-chart-desc").text(
      "单位为百分比。历史数据来自世界银行。" +
      (forecastFrom === undefined ? "" : `${forecastFrom}–${lastYear} 年采用联合国 WPP 2024 中方案。`) +
      "拖动可框选播放区间。" +
      (compareCountry ? "点击曲线或图例可单独比较该指标，再次点击可恢复。" : "")
    );

    const root = svg.append("g").attr("transform", `translate(${margin.left},${margin.top})`);
    if (forecastFrom !== undefined) {
      root.append("rect").attr("class", "projection-band")
        .attr("x", x(forecastFrom)).attr("width", innerWidth - x(forecastFrom)).attr("height", innerHeight);
      root.append("line").attr("class", "projection-divider")
        .attr("x1", x(forecastFrom)).attr("x2", x(forecastFrom)).attr("y2", innerHeight);
    }

    const yTicks = y.ticks(narrow ? 5 : 7);
    root.append("g").attr("class", "chart-grid").selectAll("line")
      .data(yTicks).join("line").attr("x2", innerWidth).attr("y1", y).attr("y2", y);
    root.append("g").attr("class", "chart-axis").selectAll("text")
      .data(yTicks).join("text").attr("class", "chart-tick")
      .attr("x", -8).attr("y", y).attr("dy", "0.32em").attr("text-anchor", "end")
      .text(formatRate);
    root.append("line").attr("class", "chart-baseline")
      .attr("x2", innerWidth).attr("y1", y(0)).attr("y2", y(0));

    const tickYears = narrow
      ? [firstYear, 2000, forecastFrom, lastYear]
      : [firstYear, 1980, 2000, forecastFrom, lastYear];
    root.append("g").attr("class", "chart-axis").selectAll("text")
      .data(tickYears.filter(year => year >= firstYear && year <= lastYear))
      .join("text").attr("class", "chart-tick")
      .classed("trend-forecast-tick", year => year === forecastFrom)
      .attr("x", x).attr("y", innerHeight + 19).attr("text-anchor", "middle")
      .text(year => year);

    if (!compareCountry) drawRateGap(root, Array.from(china.byYear.values()), x, y);
    if (state.cohort) {
      const { start, baseYear } = state.cohort;
      root.append("rect").attr("class", "cohort-birth-window")
        .attr("x", x(start)).attr("width", x(baseYear) - x(start))
        .attr("height", innerHeight).attr("fill", "#edb12e").attr("opacity", 0.16);
      const segment = [...china.byYear.values()].filter(d => d.year >= start && d.year <= baseYear);
      root.append("path").attr("fill", "none").attr("stroke", "#ffc454").attr("stroke-width", 7)
        .attr("d", d3.line().x(d => x(d.year)).y(d => y(d.birth))(segment));
    }
    const rateGroup = root.append("g").attr("class", "rate-series");
    for (const series of allSeries) {
      const isChina = series.code === "CHN";
      const lastHistorical = series.historical.at(-1);
      const projectionPoints = series.projected[0]?.year === lastHistorical.year + 1
        ? [lastHistorical, ...series.projected]
        : series.projected;
      for (const metric of visibleMetrics) {
        const line = d3.line()
          .defined(point => Number.isFinite(point[metric.key]))
          .x(point => x(point.year)).y(point => y(point[metric.key]));
        const segments = [
          { rows: series.historical, className: "rate-history-line", dash: isChina ? null : "2 3" },
          { rows: projectionPoints, className: "rate-projection-line", dash: isChina ? "7 5" : "7 4 2 4" }
        ];
        for (const segment of segments) {
          if (!segment.rows.length) continue;
          rateGroup.append("path").datum(segment.rows)
            .attr("class", "rate-line " + segment.className)
            .attr("data-country", series.code).attr("data-metric", metric.key)
            .attr("d", line).attr("fill", "none").attr("stroke", lineColor(series, metric))
            .attr("stroke-width", isChina ? 2.2 : 1.7).attr("stroke-dasharray", segment.dash)
            .attr("stroke-opacity", isChina ? 0.96 : 0.7)
            .attr("stroke-linecap", "round").attr("stroke-linejoin", "round");
        }
      }
    }

    if (!compareCountry) {
      const peaks = Array.from(document.querySelectorAll("[data-peak]"), item => Number(item.dataset.peak));
      if (state.cohort && !peaks.includes(state.cohort.start)) peaks.push(state.cohort.start);
      rateGroup.selectAll(".birth-peak").data(peaks.filter(year => china.byYear.has(year)))
        .join("circle").attr("class", "birth-peak")
        .attr("cx", x).attr("cy", year => y(china.byYear.get(year).birth))
        .attr("r", year => year === state.cohort?.start ? 5 : 3.5)
        .attr("stroke", METRICS[0].color).attr("stroke-width", 2)
        .attr("fill", year => year === state.cohort?.start ? "#ffc454" : "white");
    }
    const marker = root.append("line").attr("class", "chart-year-line").attr("y2", innerHeight);
    positionYear = (next, animate) => {
      marker.attr("visibility", next.year < firstYear || next.year > lastYear ? "hidden" : "visible");
      move(marker, next, animate).attr("x1", x(next.year)).attr("x2", x(next.year));
    };
    positionYear(state, false);
    const hoverLayer = root.append("g").attr("class", "trend-hover").attr("pointer-events", "none");
    const hoverLine = hoverLayer.append("line")
      .attr("stroke", "rgba(23,40,44,.25)").attr("y2", innerHeight).attr("visibility", "hidden");
    const hoverDots = hoverLayer.append("g");

    let gestureStart;
    const brush = d3.brushX()
      .extent([[0, 0], [innerWidth, innerHeight]])
      .on("start", function (event) {
        if (!applyingBrush) gestureStart = d3.pointer(sourcePointer(event), root.node());
      })
      .on("end", function (event) {
        if (applyingBrush) return;
        const input = sourcePointer(event);
        const point = d3.pointer(input, root.node());
        const clicked = gestureStart && event.sourceEvent.type !== "touchcancel" &&
          Math.hypot(point[0] - gestureStart[0], point[1] - gestureStart[1]) <= 4;
        gestureStart = null;
        const metric = clicked && metricAt(point);
        if (metric) {
          // 触屏切换会重绘画布，阻止浏览器补发的鼠标事件再次切换。
          if (event.sourceEvent.type === "touchend") event.sourceEvent.preventDefault();
          suppressClickUntil = Date.now() + 180;
          selectCurve(metric, point, input);
          return;
        }
        const years = event.selection?.map(pixel => Math.round(x.invert(pixel)));
        if (!years || years[0] === years[1]) {
          if (lastState.brushRange) ctxRef.emit("brush", null);
          return;
        }
        suppressClickUntil = Date.now() + 180;
        ctxRef.emit("brush", years);
      });

    const brushGroup = root.append("g").attr("class", "brush trend-brush").call(brush);
    if (state.brushRange) {
      applyingBrush = true;
      brushGroup.call(brush.move, state.brushRange.map(x));
      applyingBrush = false;
    }

    brushGroup.select(".overlay").style("cursor", "crosshair");
    brushGroup
      .on("pointermove", function (event) {
        if (event.target.matches(".overlay, .selection")) {
          const cursor = event.target.matches(".overlay") ? "crosshair" : "move";
          event.target.style.cursor = metricAt(d3.pointer(event, root.node())) ? "pointer" : cursor;
        }
        showHover(event);
      })
      .on("pointerleave", function () {
        hoverLine.attr("visibility", "hidden");
        hoverDots.selectAll("circle").remove();
        tooltip.hide();
      })
      .on("click", function (event) {
        if (Date.now() < suppressClickUntil) return;
        const point = d3.pointer(event, root.node());
        const metric = metricAt(point);
        if (metric) selectCurve(metric, point, event);
        else ctxRef.emit("year", Math.round(x.invert(point[0])));
      });

    if (pointer) showHover(pointer);

    function showHover(event) {
      const year = Math.round(x.invert(d3.pointer(event, root.node())[0]));
      hoverLine.attr("x1", x(year)).attr("x2", x(year)).attr("visibility", "visible");
      const rows = allSeries.flatMap(series => visibleMetrics.map(metric => ({
        label: series.name + " · " + metric.label,
        color: lineColor(series, metric),
        rate: series.byYear.get(year)?.[metric.key]
      })));
      hoverDots.selectAll("circle").data(rows.filter(row => Number.isFinite(row.rate))).join("circle")
        .attr("cx", x(year)).attr("cy", row => y(row.rate)).attr("r", 3)
        .attr("fill", row => row.color).attr("stroke", "#fbfaf6").attr("stroke-width", 1.4);
      const [left, top] = d3.pointer(event, hostEl);
      const source = forecastFrom !== undefined && year >= forecastFrom ? "联合国预测" : "世界银行";
      tooltip.show(year + " 年 · " + source, rows.map(row => ({
        label: row.label, color: row.color, value: Number.isFinite(row.rate) ? formatRate(row.rate) : null
      })), left, top);
    }

    function selectCurve(metric, point, input) {
      if (compareCountry) return toggleMetric(metric, input);
      tooltip.hide();
      window.Viz.controls.trackBirth(Math.round(x.invert(point[0])));
    }

    function metricAt([pointerX, pointerY]) {
      if (!compareCountry && (!window.Viz.controls?.trackBirth ||
          Math.round(x.invert(pointerX)) > china.historical.at(-1).year)) return null;
      const radius = 8;
      const start = Math.floor(x.invert(pointerX - radius));
      const end = Math.ceil(x.invert(pointerX + radius));
      let closest = null;
      let minDistance = radius;
      for (const series of allSeries) {
        for (let year = start; year < end; year++) {
          const from = series.byYear.get(year);
          const to = series.byYear.get(year + 1);
          for (const { key } of visibleMetrics) {
            if (!Number.isFinite(from?.[key]) || !Number.isFinite(to?.[key])) continue;
            const distance = distanceToSegment(pointerX, pointerY, x(year), y(from[key]), x(year + 1), y(to[key]));
            if (distance < minDistance) {
              minDistance = distance;
              closest = key;
            }
          }
        }
      }
      return compareCountry || closest === "birth" ? closest : null;
    }
  }

  function sourcePointer(event) {
    return event.sourceEvent.changedTouches?.[0] ?? event.sourceEvent;
  }

  function distanceToSegment(x, y, startX, startY, endX, endY) {
    const dx = endX - startX;
    const dy = endY - startY;
    const position = ((x - startX) * dx + (y - startY) * dy) / (dx * dx + dy * dy);
    const t = Math.max(0, Math.min(1, position));
    return Math.hypot(x - startX - t * dx, y - startY - t * dy);
  }

  function resize() {
    if (lastState) render(lastState);
  }

  window.Viz.charts.trend = { init, render, resize };
})();
