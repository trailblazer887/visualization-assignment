(function (window, d3) {
  'use strict';

  const Viz = window.Viz = window.Viz || {};
  Viz.charts = Viz.charts || {};
  const { ages: bands, countries: colors, move } = Viz.chartTheme;
  const ink = '#193a40';
  const heatColors = ['#f1f6f5', '#bfdfd8', '#6cb7aa', '#20847f', '#044c56'];
  const count = d3.format(',');
  const pct = d3.format('.1%');
  const share = d3.format('.2%');
  const color = index => bands.find(band => index <= band.max).color;
  const ageBands = bands.map((band, i) => ({ ...band, min: i ? bands[i - 1].max + 1 : 0 }));
  let ctx, host, svg, tooltip, state, layout;
  let ages, countries, years, forecast, cells, limit, maxCount, maxShare;
  let activeBand, vitalRates;

  function init(hostEl, context) {
    host = hostEl;
    ctx = context;
    state = layout = activeBand = null;
    const meta = ctx.data.meta();
    ages = meta.ageGroups;
    countries = meta.countries;
    forecast = meta.projectionFrom;
    const first = ctx.yearRange?.min ?? meta.years[0];
    const last = ctx.yearRange?.max ?? meta.years[1];
    years = d3.range(first, last + 1);
    maxCount = maxShare = 0;
    cells = [];
    for (const year of years) {
      for (const { code } of countries) {
        const { male, female } = ctx.data.pyramid(year, code);
        const total = ctx.data.total(year, code);
        const peak = Math.max(...male, ...female);
        maxShare = Math.max(maxShare, peak / total);
        if (code !== 'CHN') continue;
        maxCount = Math.max(maxCount, peak);
        ages.forEach((age, i) => {
          const value = male[i] + female[i];
          cells.push({ year, i, value, share: value / total });
        });
      }
    }
    limit = Math.ceil(d3.max(cells, d => d.share) * 100) / 100;
    maxCount = d3.scaleLinear([0, maxCount], [0, 1]).nice(4).domain()[1];
    maxShare = Math.ceil(maxShare * 100) / 100;

    host.replaceChildren();
    const root = d3.select(host).append('div').attr('class', 'evolution-chart py-root');
    svg = root.append('svg').attr('class', 'py-svg').attr('role', 'group')
      .attr('fill', '#50666e').attr('font-family', 'inherit');
    tooltip = Viz.createChartTooltip(host);
    const wheel = Viz.createVitalRates && root.append('svg').attr('class', 'vital-svg')
      .attr('fill', '#50666e').attr('role', 'group');
    vitalRates = Viz.createVitalRates?.(ctx, wheel, tooltip, year => {
      Viz.controls?.pause();
      tooltip.hide();
      ctx.emit('year', year);
    });
  }

  function build(width, height) {
    const small = width < 500;
    const top = 30, bottom = height - 32;
    const start = small ? 10 : 21;
    const gap = small ? 45 : 60;
    const right = width - 15;
    const end = start + Math.round((right - start - gap) * .4);
    const zero = (start + end) / 2;
    const left = end + gap;
    const step = (bottom - top) / ages.length;
    const middle = i => bottom - (i + .5) * step;
    const dx = (right - left) / years.length;
    const x = year => left + (year - years[0] + .5) * dx;
    layout = { width, height, start, end, zero, step, middle, x };
    svg.selectAll('*').remove();
    svg.attr('viewBox', '0 0 ' + width + ' ' + height);
    const gradient = svg.append('defs').append('linearGradient').attr('id', 'py-heat-scale');
    gradient.selectAll('stop').data(heatColors).join('stop')
      .attr('offset', (_, i) => i / (heatColors.length - 1)).attr('stop-color', d => d);
    const caption = svg.append('g').attr('class', 'py-column-labels');
    caption.selectAll('text').data([
      [(start + zero) / 2 - (small ? 5 : 0), '男'], [zero, '万人'],
      [(zero + end) / 2 + (small ? 5 : 0), '女'], [(end + left) / 2, '年龄'],
      [left, right - left < 170 ? '占比' : right - left < 280 ? '年龄组占比' : '各年龄组占全国人口比例']
    ]).join('text').attr('class', 'py-column-label').attr('x', d => d[0]).attr('y', 17)
      .attr('text-anchor', (_, i) => i === 4 ? 'start' : 'middle').text(d => d[1]);
    const keyWidth = Math.min(88, (right - left) * .19);
    const keyRight = right - 36;
    caption.append('rect').attr('x', keyRight - keyWidth).attr('y', 8).attr('width', keyWidth)
      .attr('height', 9).attr('fill', 'url(#py-heat-scale)');
    caption.append('text').attr('x', keyRight - keyWidth - 4).attr('y', 17).attr('text-anchor', 'end').text('0%');
    caption.append('text').attr('x', right).attr('y', 17).attr('text-anchor', 'end').text(d3.format('.0%')(limit));

    const ticks = end - start > 188 ? [-1, -.5, 0, .5, 1] : [-1, 0, 1];
    const axisX = t => zero + t * (end - zero);
    svg.append('g').selectAll('line').data(ticks).join('line').attr('class', 'py-grid')
      .attr('x1', axisX).attr('x2', axisX).attr('y1', top).attr('y2', bottom);
    svg.append('g').attr('class', 'py-axes').selectAll('text').data(ticks).join('text')
      .attr('x', axisX).attr('y', bottom + 20)
      .attr('text-anchor', t => small && t === -1 ? 'start' : 'middle');
    svg.append('g').attr('class', 'py-bars');
    svg.append('g').attr('class', 'py-contours');
    svg.append('g').attr('class', 'py-labels').selectAll('text').data(ages).join('text')
      .attr('x', (end + left) / 2).attr('y', (_, i) => middle(i)).attr('dy', '.34em')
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
    const times = [years[0], 1975, 2000, forecast, years.at(-1)];
    heat.append('g').attr('class', 'py-heat-axis').selectAll('text')
      .data(times.filter((year, i) => !small || i !== 1 && (i !== 2 || right - left >= 180)))
      .join('text').attr('x', x).attr('y', bottom + 20).attr('text-anchor', 'middle')
      .attr('fill', t => t === forecast ? '#8e5a30' : '#50666e')
      .text(t => t);
    svg.append('g').selectAll('line').data([3, 13]).join('line')
      .attr('x1', 0).attr('x2', right).attr('y1', i => bottom - step * i).attr('y2', i => bottom - step * i)
      .attr('stroke', i => color(i === 3 ? 0 : i)).attr('stroke-opacity', .85).attr('stroke-width', 1.2);
    const cursor = heat.append('g').attr('class', 'py-heat-year');
    for (const [stroke, size] of [['white', 3.5], [ink, 1.5]]) {
      cursor.append('line').attr('y1', top).attr('y2', bottom).attr('stroke', stroke).attr('stroke-width', size);
    }
    cursor.append('path').attr('d', 'M-5,24h10l-5,7Z').attr('fill', ink);
    const guide = svg.append('rect').attr('pointer-events', 'none')
      .attr('visibility', 'hidden').attr('fill', ink).attr('opacity', .11);
    function hide() {
      guide.attr('visibility', 'hidden');
      activeBand = null;
      tooltip.hide();
    }
    const hit = svg.append('g').attr('class', 'py-hit').on('pointerleave', hide);
    hit.selectAll('rect').data(ageBands).join('rect').attr('class', 'py-hit-band')
      .attr('x', 0).attr('width', left).attr('y', band => bottom - (band.max + 1) * step)
      .attr('height', band => (band.max - band.min + 1) * step)
      .attr('fill', 'transparent').attr('tabindex', 0)
      .attr('role', 'img').style('cursor', 'help')
      .on('pointerenter focus', (_, band) => {
        activeBand = band;
        guide.attr('visibility', 'visible').attr('x', 0).attr('width', left)
          .attr('y', bottom - (band.max + 1) * step).attr('height', (band.max - band.min + 1) * step);
        showBand(band);
      })
      .on('blur', hide);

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
        activeBand = null;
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
        Viz.controls?.pause();
        if (state.year !== year) ctx.emit('year', year);
      });
  }

  function bandReadings(band) {
    return ['CHN', state.compareCountry].filter(Boolean).map(code => {
      const name = countries.find(c => c.code === code).name;
      const { male, female } = ctx.data.pyramid(state.year, code);
      const total = ctx.data.total(state.year, code);
      const population = d3.sum(d3.range(band.min, band.max + 1), i => male[i] + female[i]);
      return { label: name + '占比', value: pct(population / total), color: state.compareCountry ? colors[code] : band.color };
    });
  }

  function showBand(band) {
    const { year } = state;
    tooltip.show(year + ' 年 · ' + band.label + (year >= forecast ? ' · 预测' : ''),
      bandReadings(band), layout.end, layout.middle((band.min + band.max) / 2));
  }

  function render(next) {
    const box = svg.node().getBoundingClientRect();
    const resized = !layout || layout.width !== box.width || layout.height !== box.height;
    const animate = !resized && state && next.year !== state.year &&
      Math.abs(next.year - state.year) < 10 && next.compareCountry === state.compareCountry;
    state = next;
    if (!box.width || !box.height) return;
    if (resized) {
      activeBand = null;
      tooltip.hide();
      build(box.width, box.height);
    }
    const { start, zero, middle, step, x } = layout;
    const { year, compareCountry } = state;
    const comparison = countries.find(d => d.code === compareCountry);
    const china = ctx.data.pyramid(year, 'CHN');
    const total = ctx.data.total(year, 'CHN');
    const maximum = comparison ? maxShare : maxCount;
    const half = zero - start - 1;
    const length = d3.scaleLinear([0, maximum], [0, half]);
    svg.attr('aria-label', year + ' 年中国男女人口金字塔与历年年龄组占比' +
      (comparison ? '，轮廓为' + comparison.name + '占比' : ''));
    svg.selectAll('.py-column-label').filter((_, i) => i === 1).text(comparison ? '占比' : '万人');
    svg.selectAll('.py-axes text').text(t => {
      const value = Math.abs(t) * maximum;
      return comparison ? d3.format('.1~%')(value) : count(value / 10000);
    });
    const sexes = ['male', 'female'];
    for (const sex of sexes) {
      const male = sex === 'male';
      const size = value => length(comparison ? value / total : value);
      const marks = svg.select('.py-bars').selectAll('.py-bar-' + sex).data(china[sex]).join('rect')
        .attr('class', 'py-bar py-bar-' + sex).attr('data-value', d => d).attr('data-age', (_, i) => ages[i])
        .attr('y', (_, i) => middle(i) - step * .425).attr('height', step * .85)
        .attr('fill', (_, i) => color(i)).attr('opacity', comparison ? .75 : 1);
      move(marks, state, animate).attr('x', d => male ? zero - 1 - size(d) : zero + 1).attr('width', size);
    }
    const contours = svg.select('.py-contours').selectAll('path').data(comparison ? sexes : []).join('path')
      .attr('class', 'py-compare-line').attr('data-country', compareCountry)
      .attr('stroke', colors[compareCountry]).attr('fill', 'none').attr('stroke-width', 2.2);
    if (comparison) {
      const other = ctx.data.pyramid(year, compareCountry);
      const otherTotal = ctx.data.total(year, compareCountry);
      move(contours, state, animate).attr('d', sex => d3.line().curve(d3.curveStep)
        .x(value => zero + (sex === 'male' ? -1 : 1) * (1 + length(value / otherTotal)))
        .y((_, i) => middle(i))(other[sex]));
    }
    svg.selectAll('.py-hit-band').attr('aria-label', band =>
      [band.label, ...bandReadings(band).map(row => row.label + ' ' + row.value)].join('，'));
    move(svg.select('.py-heat-year'), state, animate).attr('transform', 'translate(' + x(year) + ',0)');
    vitalRates?.render(state, animate);
    if (activeBand) showBand(activeBand);
  }

  function resize() {
    if (state) render(state);
  }

  Viz.charts.pyramid = { init, render, resize };
})(window, window.d3);
