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

  let hostEl = null;
  let plotEl = null;
  let tooltipEl = null;
  let ctxRef = null;
  let lastState = null;
  let lastWidth = 0;

  function init(host, ctx) {
    hostEl = host;
    ctxRef = ctx;
    host.innerHTML = [
      '<div class="compare-shell">',
      '  <div class="compare-toolbar">',
      '    <div class="metric-switch" role="group" aria-label="选择年龄指标">',
      '      <button type="button" data-metric="65+" aria-pressed="true">65 岁及以上</button>',
      '      <button type="button" data-metric="0-14" aria-pressed="false">0–14 岁</button>',
      "    </div>",
      '    <div class="compare-legend" id="compare-country-legend" aria-label="国家选择"></div>',
      "  </div>",
      '  <div class="compare-plot"></div>',
      "</div>"
    ].join("");
    plotEl = host.querySelector(".compare-plot");

    const legend = host.querySelector("#compare-country-legend");
    COUNTRIES.forEach(function (country) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "country-key";
      button.setAttribute("data-country-key", country.code);
      button.setAttribute("aria-label", "选择" + country.name + "作为对比国");
      button.innerHTML = '<span class="key-line" style="background:' + COLORS[country.code] + '"></span><span>' + country.name + "</span>";
      button.addEventListener("click", function () {
        selectCountry(country.code);
      });
      legend.appendChild(button);
    });

    host.querySelectorAll("[data-metric]").forEach(function (button) {
      button.addEventListener("click", function () {
        ctxRef.emit("compareMetric", button.getAttribute("data-metric"));
      });
    });

    tooltipEl = document.createElement("div");
    tooltipEl.className = "chart-tooltip";
    tooltipEl.hidden = true;
    host.appendChild(tooltipEl);
  }

  function selectCountry(code) {
    const current = lastState ? lastState.compareCountry : null;
    const next = code === "CHN" || code === current ? null : code;
    ctxRef.emit("country", next);
  }

  function metricConfig(metric) {
    return metric === "0-14"
      ? { minAge: 0, maxAge: 14, label: "0–14 岁" }
      : { minAge: 65, maxAge: Infinity, label: "65 岁及以上" };
  }

  function render(state) {
    if (!plotEl) return;
    lastState = state;
    const rect = plotEl.getBoundingClientRect();
    const width = Math.max(250, rect.width || hostEl.clientWidth || 480);
    const height = Math.max(250, rect.height || 430);
    lastWidth = width;

    const narrow = width < 430;
    const margin = {
      top: 12,
      right: narrow ? 35 : 44,
      bottom: narrow ? 31 : 37,
      left: narrow ? 39 : 47
    };
    const innerWidth = Math.max(120, width - margin.left - margin.right);
    const innerHeight = Math.max(130, height - margin.top - margin.bottom);
    const config = metricConfig(state.compareMetric);
    const allSeries = COUNTRIES.map(function (country) {
      const values = ctxRef.data.compare(country.code, config.minAge, config.maxAge);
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
    const x = d3.scaleLinear().domain([1950, 2050]).range([0, innerWidth]);
    const y = d3.scaleLinear().domain([0, yMax]).nice().range([innerHeight, 0]);
    const tickYears = narrow ? [1950, 1990, 2030, 2050] : [1950, 1970, 1990, 2010, 2030, 2050];

    d3.select(hostEl).selectAll("svg").remove();
    const svg = d3.select(plotEl)
      .append("svg")
      .attr("class", "chart-svg")
      .attr("viewBox", "0 0 " + width + " " + height)
      .attr("role", "img")
      .attr("aria-labelledby", "compare-title compare-desc");

    svg.append("title").attr("id", "compare-title").text("中国与四国" + config.label + "人口占比趋势");
    svg.append("desc").attr("id", "compare-desc").text(
      "展示中国、日本、韩国、美国和印度 1950 至 2050 年的" + config.label + "人口占总人口比例。2024 年起为预测。"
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
      .text(config.label + "占比");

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

    allSeries.forEach(function (series) {
      const isChina = series.code === "CHN";
      const isSelected = series.code === selectedCode;
      const active = isChina || isSelected;
      const opacity = active ? 1 : selectedCode ? 0.18 : isChina ? 0.92 : 0.46;
      const widthScale = active ? (isChina ? 2.8 : 2.6) : 1.45;
      const historical = series.data.filter(function (point) { return point.year <= 2023; });
      const projected = series.data.filter(function (point) { return point.year >= 2024; });

      const group = seriesGroup.append("g")
        .attr("data-country", series.code)
        .attr("class", "compare-series-item")
        .attr("aria-label", series.name + config.label + "占比");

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

      group.append("path")
        .datum(series.data)
        .attr("class", "country-line-hit")
        .attr("d", line)
        .on("click", function (event) {
          event.stopPropagation();
          selectCountry(series.code);
        });

      const last = series.data[series.data.length - 1];
      if (active || !selectedCode) {
        group.append("circle")
          .attr("class", "country-end-dot")
          .attr("cx", x(last.year))
          .attr("cy", y(last.value))
          .attr("r", active ? 3.2 : 2.2)
          .attr("fill", COLORS[series.code])
          .attr("opacity", opacity);
        group.append("text")
          .attr("class", "country-end-label")
          .attr("x", x(last.year) + 5)
          .attr("y", y(last.value) + 3)
          .attr("fill", COLORS[series.code])
          .attr("opacity", opacity)
          .text(series.name);
      }
    });

    const yearGroup = root.append("g").attr("class", "compare-year-focus");
    if (state.year >= 1950 && state.year <= 2050) {
      yearGroup.append("line")
        .attr("class", "chart-year-line")
        .attr("x1", x(state.year))
        .attr("x2", x(state.year))
        .attr("y1", 0)
        .attr("y2", innerHeight);
    }

    const interaction = root.append("g").attr("class", "compare-interaction");
    const hoverLine = interaction.append("line")
      .attr("stroke", "rgba(23,40,44,.22)")
      .attr("stroke-width", 1)
      .attr("visibility", "hidden");
    const hoverDots = interaction.append("g").attr("visibility", "hidden");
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
        const year = Math.max(1950, Math.min(2050, Math.round(x.invert(pointer[0]))));
        const index = year - 1950;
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
        showTooltip(event, year, rows, config.label);
      })
      .on("pointerleave", function () {
        hoverLine.attr("visibility", "hidden");
        hoverDots.attr("visibility", "hidden");
        tooltipEl.hidden = true;
      })
      .on("click", function (event) {
        const pointer = d3.pointer(event, root.node());
        const year = Math.max(1950, Math.min(2050, Math.round(x.invert(pointer[0]))));
        ctxRef.emit("year", year);
      });

    updateToolbar(state);
  }

  function showTooltip(event, year, rows, metricLabel) {
    const hostRect = hostEl.getBoundingClientRect();
    const left = event.clientX - hostRect.left;
    const top = event.clientY - hostRect.top;
    tooltipEl.innerHTML = [
      "<strong>" + year + " 年 · " + metricLabel + "</strong>",
      rows.map(function (row) {
        return '<div class="tip-row"><span class="tip-key"><i class="series-dot" style="display:inline-block;background:' +
          COLORS[row.code] + ';margin-right:6px"></i>' + row.name +
          '</span><span class="tip-value">' +
          (row.value === null ? "—" : (row.value * 100).toFixed(1) + "%") +
          "</span></div>";
      }).join("")
    ].join("");
    tooltipEl.hidden = false;
    const tooltipWidth = tooltipEl.offsetWidth || 190;
    const preferLeft = left + tooltipWidth + 24 > hostRect.width;
    tooltipEl.style.left = (preferLeft ? Math.max(8, left - tooltipWidth - 18) : left) + "px";
    tooltipEl.style.top = Math.max(100, Math.min(hostRect.height - 70, top)) + "px";
    tooltipEl.style.transform = preferLeft ? "translate(0, -50%)" : "translate(12px, -50%)";
  }

  function updateToolbar(state) {
    hostEl.querySelectorAll("[data-metric]").forEach(function (button) {
      button.setAttribute("aria-pressed", String(button.getAttribute("data-metric") === state.compareMetric));
    });
    hostEl.querySelectorAll("[data-country-key]").forEach(function (button) {
      button.setAttribute("aria-pressed", String(button.getAttribute("data-country-key") === state.compareCountry));
    });
  }

  function resize() {
    if (!plotEl || !lastState) return;
    const nextWidth = plotEl.getBoundingClientRect().width;
    if (nextWidth !== lastWidth) render(lastState);
  }

  window.Viz.charts.compare = {
    init: init,
    render: render,
    resize: resize
  };
})();
