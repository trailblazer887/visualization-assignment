(function (window, d3) {
  "use strict";

  const Viz = window.Viz;
  const colors = [Viz.chartTheme.ages[2].color, "#84999f", "#963e35"];
  const labels = ["新进入", "原有变动", "净增"];
  let host, ctx, svg, tooltip, lastState, lastLayout;

  function init(element, context) {
    host = element;
    ctx = context;
    svg = d3.select(host).append("svg").attr("role", "group")
      .attr("aria-label", "中国 65 岁及以上人口变化分解，单位为万人");
    tooltip = Viz.createChartTooltip(host);
  }

  function signed(value) {
    return (value < 0 ? "−" : value > 0 ? "+" : "") + Math.round(Math.abs(value) / 10000);
  }

  function details(period, i) {
    const number = v => Math.round(v).toLocaleString("zh-CN") + " 人";
    const row = (label, value) => ({ label, value: number(value) });
    if (i === 0) return [row("期末 65–69 岁", period.entrants)];
    if (i === 1) return [
      row("期初 65 岁及以上", period.initial),
      row("期末 70 岁及以上", period.remaining),
      row("变动（含死亡、迁移等）", period.existingChange)
    ];
    return [
      row("期初 65 岁及以上", period.initial),
      row("期末 65 岁及以上", period.final),
      row("净变化", period.net)
    ];
  }

  function render(state) {
    lastState = state;
    if (host.hidden) {
      tooltip.hide();
      return;
    }
    const { cohort, year } = state;
    const { max } = ctx.yearRange;
    // Keep the two intervals immediately before and during entry visible during playback.
    const linked = cohort && cohort.enterEnd <= max;
    const start = linked ? cohort.enterStart - 5 : Math.min(year, max - 10);
    const width = host.clientWidth;
    const height = host.clientHeight;
    const layout = [start, width, height, !!linked].join(",");
    if (!width || !height || layout === lastLayout) return;
    lastLayout = layout;
    tooltip.hide();
    svg.attr("width", width).attr("height", height).selectAll("*").remove();

    const periods = [start, start + 5].map(ctx.data.ageingChange);
    svg.attr("aria-description", linked ? "对比所选群体满 65 岁的五年和此前五年" :
      "从 " + start + " 年起比较两个五年区间，最晚截至 " + max + " 年");
    const extent = d3.extent([0, ...periods.flatMap(d => [d.entrants, d.net])]);
    const font = Math.max(11, Math.min(14, Math.floor(width / 32)));
    const footer = Math.round(Math.min(39, height * .14));
    const chartBottom = height - footer;
    const top = height < 240 ? 50 : 60;
    const bottom = chartBottom - (extent[0] < 0 ? 50 : 34);
    const y = d3.scaleLinear().domain(extent).range([bottom, top]);
    const half = width / 2;
    const gutter = Math.max(6, width * .025);
    const slot = (half - 2 * gutter) / 3;
    const barWidth = slot * .66;
    svg.attr("font-size", font).attr("fill", "#395359").attr("text-anchor", "middle");
    const [before, after] = periods.map(d => d.net);
    const ratio = before > 0 && after > 0 ? after / before : null;
    const summary = svg.append("g").attr("class", "growth-summary");
    summary.append("rect").attr("x", 0).attr("y", chartBottom).attr("width", width)
      .attr("height", footer - 4).attr("rx", 4).attr("fill", "#faf4ef");
    const text = summary.append("text").attr("x", half).attr("y", chartBottom + (footer - 4) / 2)
      .attr("dy", ".35em").attr("fill", "#684136");
    text.append("tspan").text(ratio ? "后五年净增量约为前五年的 " : "后五年与前五年的净变化之差为 ");
    text.append("tspan").attr("fill", colors[2]).attr("font-weight", 700).attr("font-size", font + 2)
      .text(ratio ? ratio.toFixed(2) + " 倍" : signed(after - before) + " 万人");
    svg.append("line").attr("x1", half).attr("x2", half)
      .attr("y1", 6).attr("y2", chartBottom - 10).attr("stroke", "#dde5e5");
    svg.append("line").attr("x1", 1).attr("x2", width - 1)
      .attr("y1", y(0)).attr("y2", y(0)).attr("stroke", "#a9baba");

    periods.forEach((p, index) => {
      const title = p.start + "–" + p.end + (ctx.data.isProjection(p.end) ? " 预测" : "");
      const panel = svg.append("g").attr("class", "growth-period")
        .attr("transform", `translate(${index * half},0)`);
      panel.append("text").attr("x", half / 2).attr("y", 18)
        .attr("font-size", font + 1).attr("font-weight", 650).text(title);
      if (linked && index === 1) {
        panel.append("line").attr("x1", half * .23).attr("x2", half * .77)
          .attr("y1", 25).attr("y2", 25).attr("stroke", "#ecb441").attr("stroke-width", 2);
      }
      const values = [p.entrants, p.existingChange, p.net];
      const stops = [[0, p.entrants], [p.entrants, p.net], [0, p.net]];
      stops.forEach(([a, b], i) => {
        const x = gutter + slot * (i + .5);
        const label = i === 2 && b < 0 ? "净减" : labels[i];
        const high = Math.min(y(a), y(b));
        const low = Math.max(y(a), y(b));
        const rows = details(p, i);
        const bar = panel.append("g").attr("class", "growth-bar").attr("tabindex", 0)
          .attr("role", "img").attr("aria-label", title + " " + label + " " +
            rows.map(row => row.label + row.value).join("，"))
          .on("pointermove", event => tooltip.show(title + " · " + label, rows, ...d3.pointer(event, host)))
          .on("focus", () => tooltip.show(title + " · " + label, rows, index * half + x, high))
          .on("pointerleave blur", tooltip.hide);
        if (i < 2) {
          bar.append("line").attr("x1", x + barWidth / 2).attr("x2", x + slot - barWidth / 2)
            .attr("y1", y(b)).attr("y2", y(b)).attr("stroke", "#94a7a8").attr("stroke-dasharray", "3 2");
        }
        bar.append("rect").attr("x", x - barWidth / 2).attr("y", high)
          .attr("width", barWidth).attr("height", Math.max(1, low - high)).attr("fill", colors[i]);
        bar.append("text").attr("x", x).attr("y", i === 2 && b < 0 ? low + 16 : high - 7)
          .attr("font-weight", 650).attr("fill", i === 1 ? "#516970" : colors[i])
          .attr("class", "growth-value").text(signed(values[i]));
        bar.append("text").attr("x", x).attr("y", chartBottom - 12).text(label);
      });
    });
  }

  Viz.charts.growth = { init, render, resize() { if (lastState) render(lastState); } };
})(window, window.d3);
