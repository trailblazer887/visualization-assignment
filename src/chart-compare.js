(function (window, d3) {
  'use strict';

  const Viz = window.Viz = window.Viz || {};
  Viz.charts = Viz.charts || {};
  const { countries: colors, ages: bands, move } = Viz.chartTheme;
  const share = d3.format('.2%');
  const pct = d3.format('.1%');
  const count = d3.format(',');
  const keys = bands.map(band => band.key);
  let ctx, host, svg, tooltip, buttons, state, series, forecast;
  let width, height, x, y, left, right, top, bottom, fontSize;
  let paths, points, marker, hovering;

  function buildSeries(country) {
    const data = ctx.data.ageStructure(country.code);
    const rows = [];
    for (const [index, year] of data.years.entries()) {
      if (ctx.yearRange && (year < ctx.yearRange.min || year > ctx.yearRange.max)) continue;
      const counts = keys.map(k => data[k][index]);
      const total = d3.sum(counts);
      const fractions = counts.map(n => n / total);
      rows.push({ year, counts, fractions, young: fractions[0], old: fractions[2] });
    }
    return { ...country, rows, byYear: new Map(rows.map(row => [row.year, row])) };
  }

  function init(hostEl, context) {
    host = hostEl;
    ctx = context;
    state = hovering = null;
    const meta = ctx.data.meta();
    forecast = meta.projectionFrom;
    series = meta.countries.map(buildSeries);
    host.replaceChildren();
    const root = d3.select(host).append('div').attr('class', 'evolution-chart');
    svg = root.append('svg').attr('class', 'compare-svg').attr('role', 'img')
      .attr('aria-label', '五国人口结构轨迹，横轴为少儿占比，纵轴为老年占比。可用下方国家按钮选择对比国。')
      .attr('fill', '#50666e');
    tooltip = Viz.createChartTooltip(host);
    const summary = root.append('section').attr('class', 'country-summary').attr('aria-label', '五国年龄结构对比');
    summary.append('h3').attr('class', 'country-heading').text('五国年龄结构对比');
    const columns = summary.append('div').attr('class', 'country-columns');
    columns.append('span').text('国家');
    columns.append('div').attr('class', 'band-legend').selectAll('span').data(bands).join('span')
      .attr('class', 'summary-key').style('--key', d => d.color)
      .text((d, i) => i === 2 ? '≥65 岁' : d.label);
    columns.append('span').text('老年占比');
    buttons = summary.selectAll('button').data(series).join('button')
      .attr('type', 'button').attr('data-country', d => d.code).style('--key', d => colors[d.code])
      .on('click', (_, d) => selectCountry(d))
      .on('pointerenter focus', (_, d) => show(d, d.byYear.get(state.year)))
      .on('pointerleave blur', hide);
    buttons.append('span').attr('class', 'summary-key').text(d => d.name);
    buttons.append('span').attr('class', 'country-band').attr('aria-hidden', 'true')
      .selectAll('span').data(() => bands).join('span').style('background-color', d => d.color);
    buttons.append('span').attr('class', 'old-fraction');
  }

  function updateSummary() {
    const year = state.year;
    buttons.attr('aria-pressed', d => d.code === state.compareCountry).each(function (country) {
      const { fractions } = country.byYear.get(year);
      const button = d3.select(this);
      button.selectAll('.country-band span').style('width', (_, i) => (100 * fractions[i]) + '%');
      button.select('.old-fraction').text(pct(fractions[2]));
      const action = country.code === 'CHN' || country.code === state.compareCountry ? '取消对比' : '选择对比';
      const values = bands.map((band, i) => band.label + ' ' + share(fractions[i])).join('，');
      button.attr('aria-label', country.name + '，' + action + '。' + year + ' 年，' + values);
    });
  }

  function selectCountry(country) {
    hide();
    ctx.emit('country', country.code === 'CHN' || country.code === state.compareCountry ? null : country.code);
  }

  function show(country, row) {
    if (!row) return;
    if (hovering !== country) {
      hovering = country;
      highlight();
    }
    const px = x(row.young), py = y(row.old);
    marker.attr('visibility', 'visible').attr('cx', px).attr('cy', py).attr('stroke', colors[country.code]);
    const rows = bands.map((band, index) => ({
      label: band.label, color: band.color,
      value: count(row.counts[index]) + ' 人（' + share(row.fractions[index]) + '）'
    }));
    tooltip.show(country.name + ' · ' + row.year + ' 年' + (row.year >= forecast ? ' · 预测' : ' · 估算'), rows, px, py);
  }

  function hide() {
    hovering = null;
    marker.attr('visibility', 'hidden');
    tooltip.hide();
    highlight();
  }

  function highlight() {
    const active = hovering?.code || state.compareCountry;
    const focused = d => d.code === active || d.code === 'CHN';
    buttons.classed('is-highlighted', d => d === hovering);
    paths.attr('opacity', d => focused(d) ? 1 : active ? .2 : .72)
      .selectAll('.country-line').attr('stroke-width', d => focused(d) ? 2.8 : 1.8);
    points.attr('opacity', d => active && !focused(d) ? .57 : 1);
    points.select('.country-halo').attr('opacity', d => focused(d) ? .18 : .08);
    points.select('.country-dot').attr('r', d => focused(d) ? 6 : 4.8);
  }

  function drawAxes() {
    const compact = width < 460;
    left = compact ? 34 : 40;
    right = width - 13;
    top = 32;
    bottom = height - 44;
    fontSize = parseFloat(getComputedStyle(svg.node()).fontSize);
    x = d3.scaleLinear([0, .45], [left, right]);
    y = d3.scaleLinear([0, .42], [bottom, top]);
    const ticks = [0, .1, .2, .3, .4];
    const axis = svg.append('g').attr('class', 'chart-axis');
    axis.append('path').attr('fill', '#fcf6ee')
      .attr('d', 'M' + left + ',' + bottom + 'L' + x(.42) + ',' + top + 'H' + left + 'Z');
    const grid = axis.append('g').attr('class', 'chart-grid');
    grid.selectAll('.vertical').data(ticks).join('line')
      .attr('x1', x).attr('x2', x).attr('y1', top).attr('y2', bottom);
    grid.selectAll('.horizontal').data(ticks).join('line')
      .attr('x1', left).attr('x2', right).attr('y1', y).attr('y2', y);
    axis.append('g').selectAll('text').data(ticks.slice(1)).join('text')
      .attr('x', left - 7).attr('y', y).attr('text-anchor', 'end').attr('dy', '.34em').text(d3.format('.0%'));
    axis.append('g').selectAll('text').data(ticks).join('text')
      .attr('x', x).attr('y', bottom + 17).attr('text-anchor', 'middle').text(d3.format('.0%'));
    axis.append('text').attr('class', 'axis-label').attr('x', 0).attr('y', 17).text('↑ 65 岁及以上占比');
    axis.append('text').attr('class', 'axis-label').attr('x', right).attr('y', height - 6)
      .attr('text-anchor', 'end').text('0–14 岁占比 →');
    // 两轴取值均为全国人口占比，x + y 恒定的斜线对应相同的 15–64 岁占比。
    const guides = svg.append('g').attr('class', 'structure-guides');
    for (const sum of [.3, .4, .5]) {
      const a = Math.max(0, sum - .42), b = Math.min(sum, .45);
      guides.append('line').attr('class', 'adult-isoline')
        .attr('x1', x(a)).attr('y1', y(sum - a)).attr('x2', x(b)).attr('y2', y(sum - b))
        .attr('stroke', '#94afab').attr('stroke-width', 1).attr('stroke-dasharray', '2 4');
    }
    guides.append('line').attr('class', 'equal-share')
      .attr('x1', left).attr('y1', bottom).attr('x2', x(.42)).attr('y2', top)
      .attr('stroke', '#b57e43').attr('stroke-width', 1.4);
    const angle = Math.atan2(top - bottom, x(.42) - left) * 180 / Math.PI;
    guides.append('text').attr('text-anchor', 'middle').attr('fill', '#965a21')
      .attr('transform', 'translate(' + x(.332) + ',' + y(.332) + ') rotate(' + angle + ')')
      .attr('y', -6).attr('font-size', compact ? 11 : fontSize)
      .text(compact ? '老年 = 少儿' : '老年占比 = 少儿占比');
  }

  function drawPlot() {
    svg.selectAll('*').remove();
    svg.attr('viewBox', '0 0 ' + width + ' ' + height);
    drawAxes();
    const line = d3.line().x(d => x(d.young)).y(d => y(d.old));
    paths = svg.append('g').selectAll('g').data(series).join('g').attr('class', 'compare-series-item')
      .attr('data-country', d => d.code).attr('stroke', d => colors[d.code]);
    paths.append('path').attr('class', 'country-line country-history-line')
      .attr('d', d => line(d.rows.filter(row => row.year < forecast)));
    paths.append('path').attr('class', 'country-line country-projection-line')
      .attr('d', d => line(d.rows.filter(row => row.year >= forecast - 1))).attr('stroke-dasharray', '5 4');
    paths.append('circle').attr('r', 2.6).attr('fill', 'white').attr('stroke-width', 1.4)
      .attr('cx', d => x(d.rows[0].young)).attr('cy', d => y(d.rows[0].old));
    paths.append('path').attr('class', 'trajectory-end').attr('d', 'M0,0L-9,-4L-7,0L-9,4Z')
      .attr('fill', d => colors[d.code]).attr('stroke', 'none').attr('transform', d => {
        const a = d.rows.at(-2), b = d.rows.at(-1);
        const angle = Math.atan2(y(b.old) - y(a.old), x(b.young) - x(a.young)) * 180 / Math.PI;
        return 'translate(' + x(b.young) + ',' + y(b.old) + ') rotate(' + angle + ')';
      });
    paths.filter(d => d.code === 'CHN').raise();
    // 轨迹重叠时先按屏幕距离选择最近的年点，下方按钮始终可独立选国。
    const all = series.flatMap(country => country.rows.map(row => ({ country, row, x: x(row.young), y: y(row.old) })));
    const nearest = event => {
      const [px, py] = d3.pointer(event, svg.node());
      return d3.least(all, d => (d.x - px) ** 2 + (d.y - py) ** 2);
    };
    svg.append('g').selectAll('path').data(series).join('path')
      .attr('class', 'country-target').attr('d', d => line(d.rows)).attr('fill', 'none')
      .attr('stroke', 'transparent').attr('stroke-width', 14)
      .on('pointermove', event => {
        const { country, row } = nearest(event);
        show(country, row);
      }).on('pointerleave', hide).on('click', event => selectCountry(nearest(event).country));
    points = svg.append('g').selectAll('g').data(series).join('g').attr('class', 'country-point')
      .attr('data-country', d => d.code).attr('fill', d => colors[d.code])
      .on('pointerenter pointermove', (_, d) => show(d, d.byYear.get(state.year)))
      .on('pointerleave', hide).on('click', (_, d) => selectCountry(d));
    points.append('line').attr('class', 'label-leader').attr('stroke', d => colors[d.code])
      .attr('stroke-opacity', .75).attr('pointer-events', 'none');
    points.append('circle').attr('class', 'country-halo').attr('r', 11);
    points.append('circle').attr('class', 'country-dot').attr('stroke', 'white').attr('stroke-width', 1.8);
    points.append('text').attr('class', 'country-end-label').attr('text-anchor', 'middle')
      .attr('dy', '.34em').text(d => d.name);
    marker = svg.append('circle').attr('visibility', 'hidden').attr('r', 7.8).attr('stroke-width', 2)
      .attr('pointer-events', 'none').attr('fill', 'none');
  }

  // 优先将国名紧贴圆点。早期年份里多个国家几乎重合，逐圈向外找空位并补引线。
  function positionPoints(animate) {
    const locations = series.map(d => {
      const row = d.byYear.get(state.year);
      return { px: x(row.young), py: y(row.old) };
    });
    const labels = [];
    const w = fontSize + 3, h = Math.ceil(fontSize * .75) + 1;
    const candidates = [[w + 8, 0], [-w - 8, 0], [0, -h - 9], [0, h + 9],
      [w + 3, -h - 6], [-w - 3, -h - 6], [w + 3, h + 6], [-w - 3, h + 6]];
    for (let radius = 30; radius <= 105; radius += 10) {
      for (let angle = 0; angle < 2 * Math.PI - .01; angle += Math.PI / 8) {
        candidates.push([radius * Math.cos(angle), radius * Math.sin(angle)]);
      }
    }
    points.each(function (_, i) {
      const { px, py } = locations[i];
      const [dx, dy] = candidates.find(([offsetX, offsetY]) => {
        const cx = px + offsetX, cy = py + offsetY;
        if (cx - w < left || cx + w > right || cy - h < top || cy + h > bottom) return false;
        const overlaps = (p, rx, ry) => Math.abs(cx - p.px) < rx && Math.abs(cy - p.py) < ry;
        return !locations.some(p => overlaps(p, w + 7, h + 7)) &&
          !labels.some(p => overlaps(p, w * 2, h * 2));
      }) || candidates[0];
      labels.push({ px: px + dx, py: py + dy });
      const group = d3.select(this);
      group.select('.label-leader').attr('x2', dx).attr('y2', dy)
        .attr('visibility', Math.hypot(dx, dy) >= 29 ? 'visible' : 'hidden');
      group.select('text').attr('x', dx).attr('y', dy);
      move(group, state, animate).attr('transform', 'translate(' + px + ',' + py + ')');
    });
  }

  function render(next) {
    const box = svg.node().getBoundingClientRect();
    if (!box.width || !box.height) return;
    const resized = !state || width !== box.width || height !== box.height;
    const animate = !resized && state.year !== next.year && Math.abs(state.year - next.year) < 10;
    state = next;
    width = box.width;
    height = box.height;
    if (resized) drawPlot();
    hide();
    updateSummary();
    positionPoints(animate);
  }

  function resize() {
    if (state) render(state);
  }

  Viz.charts.compare = { init, render, resize };
})(window, window.d3);
