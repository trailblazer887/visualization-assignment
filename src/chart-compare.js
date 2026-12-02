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

  const COLORS = {
    CHN: "#c95543",
    JPN: "#2166ac",
    KOR: "#705cb3",
    USA: "#cf9340",
    IND: "#397f6b"
  };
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

  function init(host, ctx) {
    hostEl = host;
    ctxRef = ctx;
    lastState = null;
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
    if (lastState && state.year === lastState.year && state.compareCountry === lastState.compareCountry &&
        width === lastWidth && height === lastHeight) return;
    lastState = state;
    lastWidth = width;
    lastHeight = height;

    const narrow = width < 430;
    const margin = {
      top: 24,
      right: narrow ? 35 : 44,
      bottom: narrow ? 31 : 37,
      left: narrow ? 39 : 47
    };
    const innerWidth = Math.max(120, width - margin.left - margin.right);
    const innerHeight = Math.max(130, height - margin.top - margin.bottom);
    const allSeries = COUNTRIES.map(function (country) {
      const values = ctxRef.data.compare(country.code, 65);
      return {
        code: country.code,
        name: country.name,
        data: values.years.map(function (year, index) {
          return { year: year, value: values.values[index] };
        })
      };
    });

    const maxValue = d3.max(allSeries, function (series) {
      return d3.max(series.data, function (point) { return point.value; });
    }) || 0.4;
    const yMax = Math.min(0.55, Math.max(0.18, Math.ceil(maxValue * 11) / 10));
    const x = d3.scaleLinear().domain([FIRST_YEAR, LAST_YEAR]).range([0, innerWidth]).clamp(true);
    const y = d3.scaleLinear().domain([0, yMax]).nice().range([innerHeight, 0]);
    const tickYears = narrow ? [1950, 1990, 2030, 2050] : [1950, 1970, 1990, 2010, 2030, 2050];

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
      .attr("x", x(2024))
      .attr("y", 0)
      .attr("width", Math.max(0, x(2050) - x(2024)))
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
      .attr("dy", "2.1em")
      .attr("text-anchor", "middle")
      .text(function (year) { return year; });

    root.append("text")
      .attr("class", "axis-label")
      .attr("x", 0)
      .attr("y", -1)
      .text(METRIC_LABEL);

    root.append("line")
      .attr("class", "projection-divider")
      .attr("x1", x(2024))
      .attr("x2", x(2024))
      .attr("y1", 0)
      .attr("y2", innerHeight);

    root.append("text")
      .attr("class", "projection-label")
      .attr("x", x(2024) + 5)
      .attr("y", 9)
      .text("预测");

    const line = d3.line()
      .x(function (point) { return x(point.year); })
      .y(function (point) { return y(point.value); });

    const selectedCode = state.compareCountry;
    const seriesGroup = root.append("g").attr("class", "compare-series");
    const endpoints = allSeries.map(series => ({ code: series.code, y: y(series.data.at(-1).value) }))
      .sort((a, b) => a.y - b.y);
    const labelGap = 12;
    let nextLabelY = 6;
    const labelYs = new Map(endpoints.map((point, index) => {
      const ceiling = innerHeight - 6 - (endpoints.length - 1 - index) * labelGap;
      const labelY = Math.min(ceiling, Math.max(point.y, nextLabelY));
      nextLabelY = labelY + labelGap;
      return [point.code, labelY];
    }));

    allSeries.forEach(function (series) {
      const isChina = series.code === "CHN";
      const isSelected = series.code === selectedCode;
      const active = isChina || isSelected;
      const opacity = active ? 1 : selectedCode ? 0.18 : 0.46;
      const widthScale = active ? (isChina ? 2.8 : 2.6) : 1.45;
      const historical = series.data.filter(function (point) { return point.year <= 2023; });
      const projected = series.data.filter(function (point) { return point.year >= 2023; });

      const group = seriesGroup.append("g")
        .attr("data-country", series.code)
        .attr("class", "compare-series-item")
        .attr("role", "button")
        .attr("tabindex", 0)
        .attr("aria-label", series.code === "CHN" ? "中国，取消对比" : "对比" + series.name)
        .attr("aria-pressed", String(isSelected))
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
      if (Math.abs(labelY - endY) > 1) {
        group.append("line")
          .attr("x1", endX + 2).attr("y1", endY)
          .attr("x2", endX + 4).attr("y2", labelY)
          .attr("stroke", COLORS[series.code]).attr("opacity", opacity)
          .attr("pointer-events", "none");
      }
      group.append("text")
        .attr("class", "country-end-label")
        .classed("is-active", active)
        .attr("x", endX + 5)
        .attr("y", labelY + 3)
        .text(series.name);
    });

    const yearGroup = root.append("g").attr("class", "compare-year-focus");
    if (state.year >= FIRST_YEAR && state.year <= LAST_YEAR) {
      yearGroup.append("line")
        .attr("class", "chart-year-line")
        .attr("x1", x(state.year))
        .attr("x2", x(state.year))
        .attr("y1", 0)
        .attr("y2", innerHeight);
    }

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
