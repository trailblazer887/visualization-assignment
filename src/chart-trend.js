(function () {
  "use strict";

  window.Viz = window.Viz || {};
  window.Viz.charts = window.Viz.charts || {};

  const METRICS = [
    { key: "birth", label: "出生率", color: "#2166ac" },
    { key: "death", label: "死亡率", color: "#c95543" },
    { key: "natural", label: "自然增长率", color: "#157f76" }
  ];

  let hostEl = null;
  let plotEl = null;
  let tooltipEl = null;
  let ctxRef = null;
  let lastState = null;
  let lastWidth = 0;
  let showPopulation = false;
  let applyingBrush = false;
  let suppressClickUntil = 0;

  function init(host, ctx) {
    hostEl = host;
    ctxRef = ctx;
    host.innerHTML = [
      '<div class="trend-shell">',
      '  <div class="trend-toolbar">',
      '    <button class="population-toggle" type="button" aria-pressed="false" aria-label="显示或隐藏中国总人口副轴">',
      '      <i aria-hidden="true"></i><span>总人口副轴</span>',
      "    </button>",
      "  </div>",
      '  <div class="trend-legend" id="trend-legend"></div>',
      '  <div class="trend-plot"></div>',
      "</div>"
    ].join("");
    plotEl = host.querySelector(".trend-plot");
    tooltipEl = document.createElement("div");
    tooltipEl.className = "chart-tooltip";
    tooltipEl.hidden = true;
    host.appendChild(tooltipEl);

    host.querySelector(".population-toggle").addEventListener("click", function () {
      showPopulation = !showPopulation;
      this.setAttribute("aria-pressed", String(showPopulation));
      if (lastState) render(lastState);
    });
  }

  function buildSeries(rates, code, name) {
    return {
      code: code,
      name: name,
      birth: rates.yearsRates.map(function (year, index) {
        return { year: year, value: rates.birth[index] };
      }),
      death: rates.yearsRates.map(function (year, index) {
        return { year: year, value: rates.death[index] };
      }),
      natural: rates.yearsRates.map(function (year, index) {
        return { year: year, value: rates.natural[index] };
      })
    };
  }

  function render(state) {
    if (!plotEl) return;
    lastState = state;
    const rect = plotEl.getBoundingClientRect();
    const width = Math.max(260, rect.width || hostEl.clientWidth || 720);
    const height = Math.max(210, rect.height || 284);
    lastWidth = width;
    const narrow = width < 620;
    const margin = {
      top: 14,
      right: showPopulation ? (narrow ? 50 : 62) : 22,
      bottom: narrow ? 30 : 34,
      left: narrow ? 39 : 45
    };
    const innerWidth = Math.max(130, width - margin.left - margin.right);
    const innerHeight = Math.max(110, height - margin.top - margin.bottom);
    const endYear = showPopulation ? 2025 : 2024;

    const chinaRates = ctxRef.data.rates("CHN");
    const compareCode = state.compareCountry;
    const compareRates = compareCode ? ctxRef.data.rates(compareCode) : null;
    const chinaSeries = buildSeries(chinaRates, "CHN", "中国");
    const compareSeries = compareRates
      ? buildSeries(compareRates, compareCode, countryName(compareCode))
      : null;
    const allSeries = compareSeries ? [chinaSeries, compareSeries] : [chinaSeries];

    const finiteValues = [];
    allSeries.forEach(function (series) {
      METRICS.forEach(function (metric) {
        series[metric.key].forEach(function (point) {
          if (Number.isFinite(point.value)) finiteValues.push(point.value);
        });
      });
    });
    const dataMin = d3.min(finiteValues) || 0;
    const dataMax = d3.max(finiteValues) || 40;
    const yMin = Math.min(0, Math.floor(dataMin / 10) * 10);
    const yMax = Math.max(10, Math.ceil((dataMax + 1) / 10) * 10);
    const x = d3.scaleLinear().domain([1960, endYear]).range([0, innerWidth]);
    const y = d3.scaleLinear().domain([yMin, yMax]).range([innerHeight, 0]);
    const yPop = d3.scaleLinear()
      .domain([0, d3.max(chinaRates.pop) || 1])
      .range([innerHeight, 0])
      .nice();

    d3.select(plotEl).selectAll("svg").remove();
    const svg = d3.select(plotEl)
      .append("svg")
      .attr("class", "chart-svg trend-svg")
      .attr("viewBox", "0 0 " + width + " " + height)
      .attr("role", "img")
      .attr("aria-labelledby", "trend-chart-title trend-chart-desc");
    svg.append("title").attr("id", "trend-chart-title").text("中国出生率、死亡率与自然增长率趋势");
    svg.append("desc").attr("id", "trend-chart-desc").text(
      "1960 至 2024 年出生率和死亡率，以千分率表示。自然增长率为出生率减死亡率，可为负值。拖动可框选播放区间。"
    );

    const root = svg.append("g").attr("transform", "translate(" + margin.left + "," + margin.top + ")");

    const yTicks = y.ticks(narrow ? 4 : 5);
    root.append("g")
      .attr("class", "chart-grid")
      .selectAll("line")
      .data(yTicks)
      .join("line")
      .attr("x1", 0)
      .attr("x2", innerWidth)
      .attr("y1", y)
      .attr("y2", y);

    root.append("g")
      .attr("class", "chart-axis")
      .selectAll("text")
      .data(yTicks)
      .join("text")
      .attr("class", "chart-tick")
      .attr("x", -8)
      .attr("y", function (value) { return y(value); })
      .attr("dy", "0.32em")
      .attr("text-anchor", "end")
      .text(function (value) { return value + "‰"; });

    root.append("line")
      .attr("class", "chart-baseline")
      .attr("x1", 0)
      .attr("x2", innerWidth)
      .attr("y1", y(0))
      .attr("y2", y(0));

    const xTicks = narrow ? [1960, 1980, 2000, endYear] : [1960, 1970, 1980, 1990, 2000, 2010, endYear];
    root.append("g")
      .attr("class", "chart-axis")
      .selectAll("text")
      .data(xTicks)
      .join("text")
      .attr("class", "chart-tick")
      .attr("x", function (year) { return x(year); })
      .attr("y", innerHeight + 20)
      .attr("text-anchor", "middle")
      .text(function (year) { return year; });

    root.append("text")
      .attr("class", "axis-label")
      .attr("x", 0)
      .attr("y", -3)
      .text("千分率");

    if (showPopulation) {
      root.append("text")
        .attr("class", "axis-label")
        .attr("x", innerWidth + 8)
        .attr("y", -3)
        .text("中国总人口");
      const popTicks = yPop.ticks(narrow ? 3 : 4);
      root.append("g")
        .attr("class", "chart-axis")
        .selectAll("text")
        .data(popTicks)
        .join("text")
        .attr("class", "chart-tick")
        .attr("x", innerWidth + 8)
        .attr("y", function (value) { return yPop(value); })
        .attr("dy", "0.32em")
        .text(function (value) { return (value / 100000000).toFixed(1) + "亿"; });
    }

    const line = d3.line()
      .defined(function (point) { return Number.isFinite(point.value); })
      .x(function (point) { return x(point.year); })
      .y(function (point) { return y(point.value); });

    const rateGroup = root.append("g").attr("class", "rate-series");
    allSeries.forEach(function (series) {
      const isChina = series.code === "CHN";
      METRICS.forEach(function (metric) {
        rateGroup.append("path")
          .datum(series[metric.key])
          .attr("class", "rate-line")
          .attr("data-country", series.code)
          .attr("data-metric", metric.key)
          .attr("d", line)
          .attr("fill", "none")
          .attr("stroke", metric.color)
          .attr("stroke-width", isChina ? 2.2 : 1.8)
          .attr("stroke-dasharray", isChina ? null : "5 4")
          .attr("stroke-opacity", isChina ? 0.96 : 0.8)
          .attr("stroke-linecap", "round")
          .attr("stroke-linejoin", "round");
      });
    });

    let populationPath = null;
    if (showPopulation) {
      const popLine = d3.line()
        .x(function (point) { return x(point.year); })
        .y(function (point) { return yPop(point.value); });
      const popData = chinaRates.yearsPop.map(function (year, index) {
        return { year: year, value: chinaRates.pop[index] };
      });
      populationPath = root.append("path")
        .datum(popData)
        .attr("class", "population-line")
        .attr("d", popLine)
        .attr("fill", "none")
        .attr("stroke", "rgba(23,40,44,.48)")
        .attr("stroke-width", 1.3)
        .attr("stroke-dasharray", "1 4")
        .attr("stroke-linecap", "round");
    }

    drawAnnotations(root, x, y, chinaRates, state, narrow);

    const hoverLayer = root.append("g").attr("class", "trend-hover").attr("pointer-events", "none");
    const hoverLine = hoverLayer.append("line")
      .attr("stroke", "rgba(23,40,44,.25)")
      .attr("stroke-width", 1)
      .attr("visibility", "hidden");
    const hoverDots = hoverLayer.append("g").attr("visibility", "hidden");

    const brush = d3.brushX()
      .extent([[0, 0], [innerWidth, innerHeight]])
      .on("brush end", function (event) {
        if (event.type !== "end" || applyingBrush) return;
        if (!event.selection) {
          if (lastState && lastState.brushRange) ctxRef.emit("brush", null);
          return;
        }
        const first = Math.round(x.invert(event.selection[0]));
        const second = Math.round(x.invert(event.selection[1]));
        const start = Math.max(1960, Math.min(2024, Math.min(first, second)));
        const end = Math.max(1960, Math.min(2024, Math.max(first, second)));
        if (end - start < 1) {
          if (lastState && lastState.brushRange) ctxRef.emit("brush", null);
          return;
        }
        suppressClickUntil = Date.now() + 180;
        ctxRef.emit("brush", [start, end]);
      });

    const brushGroup = root.append("g")
      .attr("class", "brush trend-brush")
      .call(brush);

    if (state.brushRange && state.brushRange.length === 2) {
      applyingBrush = true;
      brushGroup.call(brush.move, [x(state.brushRange[0]), x(state.brushRange[1])]);
      applyingBrush = false;
    }

    const overlay = brushGroup.select(".overlay");
    overlay
      .style("cursor", "crosshair")
      .on("pointermove", function (event) {
        const pointer = d3.pointer(event, root.node());
        const year = Math.max(1960, Math.min(2024, Math.round(x.invert(pointer[0]))));
        updateHover(event, year, x, y, hoverLine, hoverDots, allSeries, chinaRates, innerHeight);
      })
      .on("pointerleave", function () {
        hoverLine.attr("visibility", "hidden");
        hoverDots.attr("visibility", "hidden");
        tooltipEl.hidden = true;
      })
      .on("click", function (event) {
        if (Date.now() < suppressClickUntil) return;
        const pointer = d3.pointer(event, root.node());
        const year = Math.max(1960, Math.min(2024, Math.round(x.invert(pointer[0]))));
        ctxRef.emit("year", year);
      });

    if (state.year >= 1960 && state.year <= endYear) {
      root.append("line")
        .attr("class", "chart-year-line")
        .attr("x1", x(state.year))
        .attr("x2", x(state.year))
        .attr("y1", 0)
        .attr("y2", innerHeight)
        .attr("pointer-events", "none");
    }

    if (showPopulation && populationPath) {
      populationPath.raise();
    }

    updateLegend(state, compareSeries);
    hostEl.querySelector(".population-toggle").setAttribute("aria-pressed", String(showPopulation));
  }

  function updateHover(event, year, x, y, hoverLine, hoverDots, allSeries, chinaRates, innerHeight) {
    hoverLine
      .attr("x1", x(year))
      .attr("x2", x(year))
      .attr("y1", 0)
      .attr("y2", innerHeight)
      .attr("visibility", "visible");
    hoverDots.selectAll("*").remove();
    hoverDots.attr("visibility", "visible");

    allSeries.forEach(function (series) {
      METRICS.forEach(function (metric) {
        const index = series[metric.key].findIndex(function (point) { return point.year === year; });
        const value = index >= 0 ? series[metric.key][index].value : null;
        if (!Number.isFinite(value)) return;
        hoverDots.append("circle")
          .attr("cx", x(year))
          .attr("cy", y(value))
          .attr("r", 3)
          .attr("fill", metric.color)
          .attr("stroke", "#fbfaf6")
          .attr("stroke-width", 1.4);
      });
    });

    const hostRect = hostEl.getBoundingClientRect();
    const left = event.clientX - hostRect.left;
    const top = event.clientY - hostRect.top;
    const blocks = allSeries.map(function (series) {
      const values = METRICS.map(function (metric) {
        const index = series[metric.key].findIndex(function (point) { return point.year === year; });
        return {
          metric: metric,
          value: index >= 0 ? series[metric.key][index].value : null
        };
      });
      return '<div class="tip-divider"></div><strong>' + series.name + "</strong>" + values.map(function (item) {
        return '<div class="tip-row"><span class="tip-key"><i class="series-dot" style="display:inline-block;background:' +
          item.metric.color + ';margin-right:6px"></i>' + item.metric.label +
          '</span><span class="tip-value' + (item.value === null ? " tip-missing" : "") + '">' +
          (item.value === null ? "—" : item.value.toFixed(2) + "‰") +
          "</span></div>";
      }).join("");
    }).join("");

    const popIndex = chinaRates.yearsPop.indexOf(year);
    const popBlock = popIndex >= 0
      ? '<div class="tip-divider"></div><div class="tip-row"><span class="tip-key">中国总人口</span><span class="tip-value">' +
        (chinaRates.pop[popIndex] / 100000000).toFixed(2) + " 亿</span></div>"
      : "";

    tooltipEl.innerHTML = "<strong>" + year + " 年 · 人口率</strong>" + blocks + popBlock;
    tooltipEl.hidden = false;
    const tooltipWidth = tooltipEl.offsetWidth || 210;
    const preferLeft = left + tooltipWidth + 24 > hostRect.width;
    tooltipEl.style.left = (preferLeft ? Math.max(8, left - tooltipWidth - 18) : left) + "px";
    tooltipEl.style.top = Math.max(70, Math.min(hostRect.height - 50, top)) + "px";
    tooltipEl.style.transform = preferLeft ? "translate(0, -50%)" : "translate(12px, -50%)";
  }

  function drawAnnotations(root, x, y, chinaRates, state, narrow) {
    const pointValue = function (metric, year) {
      const index = chinaRates.yearsRates.indexOf(year);
      return index < 0 ? null : chinaRates[metric][index];
    };
    const notes = [
      { year: 1963, metric: "birth", label: "1963 · 生育高峰", dx: 4, dy: -13, anchor: "start", priority: 2 },
      { year: 1987, metric: "birth", label: "1987 · 峰值", dx: -3, dy: -13, anchor: "end", priority: 1 },
      { year: 2016, metric: "birth", label: "2016 · 二孩政策", dx: -3, dy: 20, anchor: "end", priority: 1 },
      { year: 2022, metric: "natural", label: "2022 · 自然增长转负", dx: -4, dy: 18, anchor: "end", priority: 3 },
      { year: 2024, metric: "birth", label: "2024 · 龙年回升", dx: -4, dy: -24, anchor: "end", priority: 3 }
    ];

    const group = root.append("g").attr("class", "trend-annotations");
    notes.forEach(function (note) {
      if (narrow && note.priority === 1) return;
      const value = pointValue(note.metric, note.year);
      if (!Number.isFinite(value)) return;
      const cx = x(note.year);
      const cy = y(value);
      group.append("circle")
        .attr("cx", cx)
        .attr("cy", cy)
        .attr("r", 2.7)
        .attr("fill", "#fbfaf6")
        .attr("stroke", note.metric === "birth" ? "#2166ac" : note.metric === "death" ? "#c95543" : "#157f76")
        .attr("stroke-width", 1.4);
      group.append("text")
        .attr("class", "annotation-label")
        .attr("x", cx + note.dx)
        .attr("y", cy + note.dy)
        .attr("text-anchor", note.anchor)
        .attr("paint-order", "stroke")
        .attr("stroke", "rgba(251,250,246,.95)")
        .attr("stroke-width", 3)
        .attr("fill", note.metric === "natural" ? "#7d3e34" : "#435458")
        .text(note.label);
    });

    const crossingBirth = pointValue("birth", 2022);
    const crossingDeath = pointValue("death", 2022);
    if (Number.isFinite(crossingBirth) && Number.isFinite(crossingDeath)) {
      const crossingX = x(2022);
      group.append("line")
        .attr("class", "annotation-leader")
        .attr("x1", crossingX + 3)
        .attr("x2", crossingX + 26)
        .attr("y1", (y(crossingBirth) + y(crossingDeath)) / 2)
        .attr("y2", y(Math.min(crossingBirth, crossingDeath)) + 7);
    }

    if (state.brushRange) {
      const start = state.brushRange[0];
      const end = state.brushRange[1];
      group.append("text")
        .attr("class", "annotation-note")
        .attr("x", x(start))
        .attr("y", 7)
        .text("播放区间 " + start + "—" + end);
    }
  }

  function updateLegend(state, compareSeries) {
    const legend = hostEl.querySelector("#trend-legend");
    if (!legend) return;
    const metricItems = METRICS.map(function (metric) {
      return '<span><i class="legend-stroke" style="background:' + metric.color + '"></i>' + metric.label + "</span>";
    }).join("");
    const styleItems = compareSeries
      ? '<span><i class="legend-stroke" style="background:currentColor"></i>实线 · 中国</span>' +
        '<span style="color:#435458"><i class="legend-stroke is-dashed" style="color:#435458"></i>虚线 · ' + compareSeries.name + "</span>"
      : '<span><i class="legend-stroke" style="background:currentColor"></i>中国</span>';
    legend.innerHTML = metricItems + styleItems;
  }

  function countryName(code) {
    return { JPN: "日本", KOR: "韩国", USA: "美国", IND: "印度" }[code] || code;
  }

  function resize() {
    if (!plotEl || !lastState) return;
    const nextWidth = plotEl.getBoundingClientRect().width;
    if (nextWidth !== lastWidth) render(lastState);
  }

  window.Viz.charts.trend = {
    init: init,
    render: render,
    resize: resize
  };
})();
