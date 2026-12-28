(function (window, d3) {
  'use strict';

  const Viz = window.Viz = window.Viz || {};
  Viz.charts = Viz.charts || {};
  const { ages: bands, move } = Viz.chartTheme;
  const ink = '#193a40';
  const heatColors = ['#f1f6f5', '#bfdfd8', '#6cb7aa', '#20847f', '#044c56'];
  const count = d3.format(',');
  const share = d3.format('.2%');
  let ctx, svg, tooltip, state, layout, vitalRates;
  let ages, years, forecast, cells, limit;

  function init(host, context) {
    ctx = context;
    state = layout = null;
    const meta = ctx.data.meta();
    ages = meta.ageGroups;
    forecast = meta.projectionFrom;
    years = d3.range(ctx.yearRange.min, ctx.yearRange.max + 1);
    cells = [];
    for (const year of years) {
      const { male, female } = ctx.data.pyramid(year, 'CHN');
      const total = ctx.data.total(year, 'CHN');
      ages.forEach((_, i) => {
        const value = male[i] + female[i];
        cells.push({ year, i, value, share: value / total });
      });
    }
    limit = Math.ceil(d3.max(cells, d => d.share) * 100) / 100;

    host.replaceChildren();
    const root = d3.select(host).append('div').attr('class', 'evolution-chart py-root');
    svg = root.append('svg').attr('class', 'py-svg').attr('role', 'group')
      .attr('fill', '#50666e').attr('font-family', 'inherit');
    tooltip = Viz.createChartTooltip(host);
    const wheel = root.append('svg').attr('class', 'vital-svg')
      .attr('fill', '#50666e').attr('role', 'group');
    vitalRates = Viz.createVitalRates(ctx, wheel, tooltip, year => {
      tooltip.hide();
      ctx.emit('year', year);
    });
  }

  function build(width, height) {
    const small = width < 500;
    const top = 30, bottom = height - 32;
    const left = small ? 45 : 60;
    const right = width - 15;
    const step = (bottom - top) / ages.length;
    const middle = i => bottom - (i + .5) * step;
    svg.selectAll('*').remove();
    svg.attr('viewBox', '0 0 ' + width + ' ' + height);
    const dx = (right - left) / years.length;
    const x = year => left + (year - years[0] + .5) * dx;
    layout = { width, height, x };
    const gradient = svg.append('defs').append('linearGradient').attr('id', 'py-heat-scale');
    gradient.selectAll('stop').data(heatColors).join('stop')
      .attr('offset', (_, i) => i / (heatColors.length - 1)).attr('stop-color', d => d);
    const caption = svg.append('g').attr('class', 'py-column-labels');
    caption.selectAll('text').data([
      [left / 2, '年龄'],
      [left, right - left < 170 ? '占比' : right - left < 280 ? '年龄组占比' : '各年龄组占全国人口比例']
    ]).join('text').attr('class', 'py-column-label').attr('x', d => d[0]).attr('y', 17)
      .attr('text-anchor', (_, i) => i === 0 ? 'middle' : 'start').text(d => d[1]);
    const keyWidth = Math.min(88, (right - left) * .19);
    const keyRight = right - 36;
    caption.append('rect').attr('x', keyRight - keyWidth).attr('y', 8).attr('width', keyWidth)
      .attr('height', 9).attr('fill', 'url(#py-heat-scale)');
    caption.append('text').attr('x', keyRight - keyWidth - 4).attr('y', 17).attr('text-anchor', 'end').text('0%');
    caption.append('text').attr('x', right).attr('y', 17).attr('text-anchor', 'end').text(d3.format('.0%')(limit));

    svg.append('g').attr('class', 'py-labels').selectAll('text').data(ages).join('text')
      .attr('x', left / 2).attr('y', (_, i) => middle(i)).attr('dy', '.34em')
      .attr('text-anchor', 'middle').attr('font-size', Math.min(step * .96, small ? 11 : 14))
      .attr('fill', (_, i) => i >= 13 ? '#a54a21' : ink)
      .attr('font-weight', (_, i) => i === 3 || i === 13 ? 700 : 400).text(d => d.replace('-', '–'));

    // 静态格网仅在尺寸变化时重建，拖动年份时只移动标记。
    const heat = svg.append('g').attr('class', 'py-heat');
    const ramp = d3.scaleLinear(heatColors.map((_, i) => i * limit / (heatColors.length - 1)), heatColors);
    heat.append('g').attr('shape-rendering', 'crispEdges').selectAll('rect').data(cells).join('rect')
      .attr('class', 'py-cell').attr('x', d => x(d.year) - dx / 2).attr('width', dx)
      .attr('y', d => middle(d.i) - step / 2 + .5).attr('height', step - 1).attr('fill', d => ramp(d.share));
    const split = x(forecast) - dx / 2;
    heat.append('line').attr('class', 'projection-divider')
      .attr('x1', split).attr('x2', split).attr('y1', top).attr('y2', bottom);
    const tickStep = dx * 10 >= 34 ? 10 : dx * 15 >= 34 ? 15 : 30;
    heat.append('g').attr('class', 'py-heat-axis').selectAll('text')
      .data(d3.range(years[0], years.at(-1) + 1, tickStep))
      .join('text').attr('x', x).attr('y', bottom + 20).attr('text-anchor', 'middle')
      .text(t => t);
    svg.append('g').selectAll('line').data([3, 13]).join('line')
      .attr('x1', 0).attr('x2', right).attr('y1', i => bottom - step * i).attr('y2', i => bottom - step * i)
      .attr('stroke', i => bands[i === 3 ? 0 : 2].color).attr('stroke-opacity', .85).attr('stroke-width', 1.2);
    const cursor = heat.append('g').attr('class', 'py-heat-year');
    for (const [stroke, size] of [['white', 3.5], [ink, 1.5]]) {
      cursor.append('line').attr('y1', top).attr('y2', bottom).attr('stroke', stroke).attr('stroke-width', size);
    }
    cursor.append('path').attr('d', 'M-5,24h10l-5,7Z').attr('fill', ink);
    const guide = svg.append('rect').attr('pointer-events', 'none')
      .attr('visibility', 'hidden').attr('fill', ink).attr('opacity', .11);
    function hide() {
      guide.attr('visibility', 'hidden');
      tooltip.hide();
    }
    function cellAt(event) {
      const [px, py] = d3.pointer(event, svg.node());
      const index = Math.max(0, Math.min(years.length - 1, Math.floor((px - left) / dx)));
      const i = Math.max(0, Math.min(ages.length - 1, Math.floor((bottom - py) / step)));
      return cells[index * ages.length + i];
    }
    svg.append('rect').attr('class', 'py-heat-hit').attr('x', left).attr('y', top)
      .attr('width', right - left).attr('height', bottom - top).attr('fill', 'transparent')
      .style('cursor', 'crosshair')
      .on('pointermove', event => {
        const { year, i, value, share: fraction } = cellAt(event);
        guide.attr('visibility', 'visible').attr('x', left).attr('width', right - left)
          .attr('y', middle(i) - step / 2).attr('height', step);
        tooltip.show(year + ' 年 · ' + ages[i].replace('-', '–') + ' 岁' + (year >= forecast ? ' · 预测' : ''), [
          { label: '中国人口', value: count(value) + ' 人' },
          { label: '全国占比', value: share(fraction) }
        ], x(year), middle(i));
      })
      .on('pointerleave', hide)
      .on('click', event => {
        const { year } = cellAt(event);
        hide();
        ctx.emit('year', year);
      });
  }

  function render(next) {
    const box = svg.node().getBoundingClientRect();
    const resized = !layout || layout.width !== box.width || layout.height !== box.height;
    const animate = !resized && state && next.year !== state.year &&
      Math.abs(next.year - state.year) < 10 && next.compareCountry === state.compareCountry;
    state = next;
    if (!box.width || !box.height) return;
    if (resized) {
      tooltip.hide();
      build(box.width, box.height);
    }
    const { x } = layout;
    const { year } = state;
    svg.attr('aria-label', year + ' 年中国各年龄组占全国人口比例热力图');
    move(svg.select('.py-heat-year'), state, animate).attr('transform', 'translate(' + x(year) + ',0)');
    vitalRates.render(state, animate);
  }

  function resize() {
    if (state) render(state);
  }

  Viz.charts.pyramid = { init, render, resize };
})(window, window.d3);
