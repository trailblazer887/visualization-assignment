(function () {
  "use strict";

  window.Viz = window.Viz || {};
  window.Viz.charts = window.Viz.charts || {};

  const COUNTRIES = [
    { code: "CHN", name: "中国" },
    { code: "JPN", name: "日本" },
    { code: "KOR", name: "韩国" },
    { code: "USA", name: "美国" },
    { code: "IND", name: "印度" }
  ];

  const { countries: COLORS, move } = window.Viz.chartTheme;
  const FIRST_YEAR = 1950;
  const LAST_YEAR = 2050;
  const METRIC_LABEL = "65 岁及以上占比";

  let hostEl = null;
  let plotEl = null;
  let tooltipEl = null;
  let ctxRef = null;
  let lastState = null;
  let lastWidth = 0;
  let lastHeight = 0;
  let positionYear;
  let allSeries;

  function init(host, ctx) {
    hostEl = host;
    ctxRef = ctx;
    lastState = null;
    allSeries = COUNTRIES.map(country => {
      const { years, values } = ctx.data.compare(country.code, 65);
      return { ...country, data: years.map((year, i) => ({ year, value: values[i] })) };
    });
    host.innerHTML = '<div class="compare-plot"></div>';
    plotEl = host.querySelector(".compare-plot");
    tooltipEl = window.Viz.createChartTooltip(host);
  }

  function selectCountry(code) {
    const current = lastState ? lastState.compareCountry : null;
    const next = code === "CHN" || code === current ? null : code;
    ctxRef.emit("country", next);
  }

  function render(state) {
    if (!plotEl) return;
    const rect = plotEl.getBoundingClientRect();
    const width = Math.max(250, rect.width || hostEl.clientWidth || 480);
    const height = Math.max(200, rect.height || 430);
    if (lastState && state.cohort === lastState.cohort && state.compareCountry === lastState.compareCountry &&
        width === lastWidth && height === lastHeight) {
      if (state.year !== lastState.year) positionYear(state, true);
      lastState = state;
      return;
    }
    lastState = state;
    lastWidth = width;
    lastHeight = height;

    const narrow = width < 500;
    const margin = {
      top: 34,
      right: Math.max(130, Math.min(215, Math.round(width * .295))),
      bottom: 34,
      left: narrow ? 37 : 42
    };
    const innerWidth = Math.max(100, width - margin.left - margin.right);
    const innerHeight = Math.max(130, height - margin.top - margin.bottom);
    const forecast = ctxRef.data.meta().projectionFrom;
    const maxValue = d3.max(allSeries, function (series) {
      return d3.max(series.data, function (point) { return point.value; });
    }) || 0.4;
    const yMax = Math.min(0.55, Math.max(0.18, Math.ceil(maxValue * 11) / 10));
    const x = d3.scaleLinear().domain([FIRST_YEAR, LAST_YEAR]).range([0, innerWidth]).clamp(true);
    const y = d3.scaleLinear().domain([0, yMax]).nice().range([innerHeight, 0]);
    const tickYears = narrow ? [1950, 1975, 2000, 2025, 2050] : [1950, 1970, 1990, 2010, 2030, 2050];

    const activeElement = document.activeElement;
    const focusedCountry = plotEl.contains(activeElement) ? activeElement.getAttribute("data-country") : null;
    tooltipEl.hide();
    d3.select(plotEl).selectAll("svg").remove();
    const svg = d3.select(plotEl)
      .append("svg")
      .attr("class", "chart-svg")
      .attr("viewBox", "0 0 " + width + " " + height)
      .attr("role", "group")
      .attr("aria-labelledby", "compare-title compare-desc");

    svg.append("title").attr("id", "compare-title").text("五国" + METRIC_LABEL + "趋势");
    svg.append("desc").attr("id", "compare-desc").text(
      "2024 年起为预测。点击曲线或使用键盘选择对比国，再选一次可取消。"
    );

    const root = svg.append("g").attr("transform", "translate(" + margin.left + "," + margin.top + ")");

    root.append("rect")
      .attr("class", "projection-band")
      .attr("x", x(forecast))
      .attr("y", 0)
      .attr("width", Math.max(0, x(LAST_YEAR) - x(forecast)))
      .attr("height", innerHeight);

    const yTicks = y.ticks(narrow ? 4 : 5);
    const yGrid = root.append("g").attr("class", "chart-grid");
    yGrid.selectAll("line")
      .data(yTicks)
      .join("line")
      .attr("x1", 0)
      .attr("x2", innerWidth)
      .attr("y1", y)
      .attr("y2", y);

    root.append("g")
      .attr("class", "chart-axis")
      .selectAll("g")
      .data(yTicks)
      .join("g")
      .attr("transform", function (value) { return "translate(0," + y(value) + ")"; })
      .call(function (selection) {
        selection.append("text")
          .attr("class", "chart-tick")
          .attr("x", -8)
          .attr("dy", "0.32em")
          .attr("text-anchor", "end")
          .text(function (value) { return Math.round(value * 100) + "%"; });
      });

    root.append("g")
      .attr("class", "chart-axis")
      .attr("transform", "translate(0," + innerHeight + ")")
      .selectAll("text")
      .data(tickYears)
      .join("text")
      .attr("class", "chart-tick")
      .attr("x", function (year) { return x(year); })
      .attr("y", 20)
      .attr("text-anchor", "middle")
      .text(function (year) { return year; });

    root.append("text")
      .attr("class", "axis-label")
      .attr("x", 0)
      .attr("y", -15)
      .text(METRIC_LABEL);

    root.append("line")
      .attr("class", "projection-divider")
      .attr("x1", x(forecast))
      .attr("x2", x(forecast))
      .attr("y1", 0)
      .attr("y2", innerHeight);

    const line = d3.line()
      .x(function (point) { return x(point.year); })
      .y(function (point) { return y(point.value); });

    const selectedCode = state.compareCountry;
    if (state.cohort && state.cohort.enterStart < LAST_YEAR) {
      const { enterStart, enterEnd } = state.cohort;
      const segment = allSeries.find(s => s.code === "CHN").data
        .filter(point => point.year >= enterStart && point.year <= enterEnd);
      const entry = root.append("g").attr("class", "compare-entry").attr("pointer-events", "none");
      entry.append("rect").attr("x", x(enterStart)).attr("width", x(enterEnd) - x(enterStart))
        .attr("height", innerHeight).attr("fill", "#edb12e").attr("opacity", 0.14);
      entry.append("path").attr("d", line(segment)).attr("fill", "none").attr("stroke", "#ffc454")
        .attr("stroke-linecap", "round").attr("stroke-width", 8);
    }
    const seriesGroup = root.append("g").attr("class", "compare-series");
    const endpoints = allSeries.map(series => ({ code: series.code, y: y(series.data.at(-1).value) }))
      .sort((a, b) => a.y - b.y);
    // 韩国与日本的终值很接近，向两侧错开条形，并用引线保留实际终点。
    const labelGap = Math.min(34, innerHeight / 8);
    const labelYs = new Map(endpoints.map(({ code, y }) => [code, y]));
    for (let i = 1; i < endpoints.length; i++) {
      const prev = endpoints[i - 1], cur = endpoints[i];
      const missing = labelYs.get(prev.code) + labelGap - cur.y;
      if (missing > 0) {
        const lift = Math.min(missing / 2, labelYs.get(prev.code) -
          (i === 1 ? 10 : labelYs.get(endpoints[i - 2].code) + labelGap));
        labelYs.set(prev.code, labelYs.get(prev.code) - lift);
        labelYs.set(cur.code, cur.y + missing - lift);
      }
    }

    allSeries.forEach(function (series) {
      const isChina = series.code === "CHN";
      const isSelected = series.code === selectedCode;
      const active = isChina || isSelected;
      const opacity = active ? 1 : selectedCode ? 0.21 : 0.72;
      const widthScale = active ? (isChina ? 3 : 2.65) : 1.7;
      const historical = series.data.filter(function (point) { return point.year < forecast; });
      const projected = series.data.filter(function (point) { return point.year >= forecast - 1; });

      const group = seriesGroup.append("g")
        .attr("data-country", series.code)
        .attr("class", "compare-series-item")
        .attr("role", "button")
        .attr("tabindex", 0)
        .attr("aria-label", series.code === "CHN" ? "中国，取消对比" : "对比" + series.name)
        .attr("aria-pressed", String(isSelected))
        .on("click", () => selectCountry(series.code))
        .on("keydown", function (event) {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          selectCountry(series.code);
        });

      group.append("path")
        .datum(historical)
        .attr("class", "country-line")
        .attr("d", line)
        .attr("stroke", COLORS[series.code])
        .attr("stroke-width", widthScale)
        .attr("opacity", opacity);

      group.append("path")
        .datum(projected)
        .attr("class", "country-line country-projection-line")
        .attr("d", line)
        .attr("stroke", COLORS[series.code])
        .attr("stroke-width", widthScale)
        .attr("stroke-dasharray", "5 4")
        .attr("opacity", opacity);

      const last = series.data[series.data.length - 1];
      const endX = x(last.year);
      const endY = y(last.value);
      const labelY = labelYs.get(series.code);
      group.append("circle")
        .attr("class", "country-end-dot")
        .attr("cx", endX)
        .attr("cy", endY)
        .attr("r", active ? 3.2 : 2.2)
        .attr("fill", COLORS[series.code])
        .attr("opacity", opacity);
      group.append("line")
        .attr("x1", endX + 2).attr("y1", endY).attr("x2", endX + 16).attr("y2", labelY)
        .attr("stroke", COLORS[series.code]).attr("opacity", opacity * .75);
      const rank = group.append("g").attr("class", "country-rank");
      const barStart = narrow ? 48 : 54;
      const barWidth = margin.right - barStart - (narrow ? 43 : 51);
      rank.append("rect").attr("x", endX + 4).attr("y", labelY - labelGap / 2)
        .attr("width", margin.right - 4).attr("height", labelGap).attr("fill", "transparent");
      rank.append("text")
        .attr("class", "country-end-label").classed("is-active", active)
        .attr("x", endX + 19).attr("y", labelY).attr("dy", ".35em").text(series.name);
      rank.append("rect").attr("class", "country-rank-bar")
        .attr("x", endX + barStart).attr("y", labelY - 5)
        .attr("width", barWidth * last.value / y.domain()[1]).attr("height", 10)
        .attr("fill", COLORS[series.code]).attr("opacity", opacity);
      rank.append("text").attr("class", "country-rate").classed("is-active", active)
        .attr("x", endX + margin.right - 1).attr("y", labelY).attr("dy", ".35em")
        .attr("text-anchor", "end").text(d3.format(".1%")(last.value));
    });

    const yearGroup = root.append("g").attr("class", "compare-year-focus").attr("pointer-events", "none");
    const marker = yearGroup.append("line").attr("class", "chart-year-line").attr("y2", innerHeight);
    const dots = yearGroup.selectAll("circle").data(allSeries).join("circle")
      .attr("r", d => d.code === "CHN" || d.code === selectedCode ? 4.5 : 3)
      .attr("opacity", d => !selectedCode || d.code === selectedCode || d.code === "CHN" ? 1 : .25)
      .attr("fill", d => COLORS[d.code]).attr("stroke", "white").attr("stroke-width", 1.3);
    positionYear = (next, animate) => {
      const px = x(next.year);
      move(marker, next, animate).attr("x1", px).attr("x2", px);
      move(dots, next, animate).attr("cx", px).attr("cy", d => y(d.data[next.year - FIRST_YEAR].value));
    };
    positionYear(state, false);

    const interaction = root.append("g").attr("class", "compare-interaction");
    const hoverLine = interaction.append("line").attr("pointer-events", "none")
      .attr("stroke", "rgba(23,40,44,.22)")
      .attr("stroke-width", 1)
      .attr("visibility", "hidden");
    const hoverDots = interaction.append("g").attr("pointer-events", "none").attr("visibility", "hidden");
    const hitArea = interaction.append("rect")
      .attr("x", 0)
      .attr("y", 0)
      .attr("width", innerWidth)
      .attr("height", innerHeight)
      .attr("fill", "transparent")
      .style("cursor", "crosshair");

    hitArea
      .on("pointermove", function (event) {
        const pointer = d3.pointer(event, root.node());
        const exactYear = x.invert(pointer[0]);
        const year = Math.round(exactYear);
        const index = year - FIRST_YEAR;
        hitArea.style("cursor", curveAt(exactYear, pointer[1]) ? "pointer" : "crosshair");
        hoverLine
          .attr("x1", x(year))
          .attr("x2", x(year))
          .attr("y1", 0)
          .attr("y2", innerHeight)
          .attr("visibility", "visible");
        hoverDots.selectAll("*").remove();
        hoverDots.attr("visibility", "visible");
        const rows = allSeries.map(function (series) {
          return {
            code: series.code,
            name: series.name,
            value: series.data[index] ? series.data[index].value : null
          };
        }).sort(function (a, b) {
          return (b.value || -1) - (a.value || -1);
        });
        rows.forEach(function (row) {
          if (row.value === null) return;
          hoverDots.append("circle")
            .attr("cx", x(year))
            .attr("cy", y(row.value))
            .attr("r", 3.4)
            .attr("fill", COLORS[row.code])
            .attr("stroke", "#fbfaf6")
            .attr("stroke-width", 1.5);
        });
        const [left, top] = d3.pointer(event, hostEl);
        const tooltipRows = rows.map(function (row) {
          return {
            label: row.name, color: COLORS[row.code],
            value: Number.isFinite(row.value) ? (row.value * 100).toFixed(1) + "%" : null
          };
        });
        const forecast = ctxRef.data.isProjection(year) ? " · 预测" : "";
        tooltipEl.show(year + " 年 · " + METRIC_LABEL + forecast, tooltipRows, left, top);
      })
      .on("pointerleave", function () {
        hoverLine.attr("visibility", "hidden");
        hoverDots.attr("visibility", "hidden");
        tooltipEl.hide();
      })
      .on("click", function (event) {
        const pointer = d3.pointer(event, root.node());
        const exactYear = x.invert(pointer[0]);
        const code = curveAt(exactYear, pointer[1]);
        if (code) selectCountry(code);
        else ctxRef.emit("year", Math.round(exactYear));
      });

    if (focusedCountry) {
      seriesGroup.select('[data-country="' + focusedCountry + '"]').node()?.focus({ preventScroll: true });
    }

    function curveAt(year, pointerY) {
      const before = Math.floor(year) - FIRST_YEAR;
      const after = Math.ceil(year) - FIRST_YEAR;
      const fraction = year % 1;
      let nearest = null;
      let minDistance = 10;
      for (const series of allSeries) {
        const start = series.data[before].value;
        const end = series.data[after].value;
        if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
        const distance = Math.abs(y(start + (end - start) * fraction) - pointerY);
        if (distance < minDistance) {
          nearest = series.code;
          minDistance = distance;
        }
      }
      return nearest;
    }
  }

  function resize() {
    if (lastState) render(lastState);
  }

  window.Viz.charts.compare = {
    init: init,
    render: render,
    resize: resize
  };
})();
