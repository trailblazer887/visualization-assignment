(function (window, d3) {
  'use strict';

  const Viz = window.Viz = window.Viz || {};
  Viz.charts = Viz.charts || {};
  const { ages: bands, move } = Viz.chartTheme;
  const ink = '#243b39';
  const keys = bands.map(band => band.key);
  const count = d3.format(',');
  const pct = d3.format('.1%');
  let host, ctx, svg, focus, active, overlay, tooltip, state, years, rows, layers, projectionFrom;
  let x, y, margin, width, height;

  function init(hostEl, context) {
    host = hostEl;
    ctx = context;
    state = null;
    const ages = ctx.data.ageStructure();
    projectionFrom = ctx.data.meta().projectionFrom;
    rows = ages.years.map((year, index) => {
      const counts = Object.fromEntries(keys.map(key => [key, ages[key][index]]));
      const total = d3.sum(Object.values(counts));
      return {
        year, counts,
        age0to14: counts.age0to14 / total,
        age15to64: counts.age15to64 / total,
        age65plus: 1 - (counts.age0to14 + counts.age15to64) / total
      };
    });
    if (ctx.yearRange) rows = rows.filter(({ year }) => year >= ctx.yearRange.min && year <= ctx.yearRange.max);
    years = rows.map(row => row.year);
    layers = d3.stack().keys(keys)(rows);

    host.replaceChildren();
    const root = d3.select(host).append('div').attr('class', 'age-root')
      .style('position', 'relative').style('width', '100%').style('height', '100%');
    svg = root.append('svg').attr('class', 'age-svg').attr('role', 'group')
      .attr('aria-label', '中国人口年龄结构，点击选年').style('display', 'block')
      .attr('font-family', 'inherit');
    svg.append('defs').selectAll('linearGradient').data(bands).join('linearGradient')
      .attr('id', d => `age-fill-${d.key}`).attr('gradientUnits', 'userSpaceOnUse');
    for (const layer of ['grid', 'areas', 'entry', 'year-axis', 'boundary']) {
      svg.append('g').attr('class', `age-${layer}`);
    }
    active = svg.append('g').attr('class', 'age-year');
    active.append('line').attr('class', 'age-year-line chart-year-line').attr('stroke', ink);
    active.append('path').attr('fill', ink);
    active.append('text').attr('fill', ink).attr('font-size', 13).attr('font-weight', 600);
    const labels = svg.append('g').attr('class', 'age-labels')
      .selectAll('g').data(bands).join('g').attr('class', 'age-label');
    labels.append('text').attr('text-anchor', 'middle').attr('dy', '.35em')
      .attr('font-size', 12).attr('font-weight', 600);
    focus = svg.append('line').attr('class', 'age-hover-line').attr('stroke', ink)
      .attr('stroke-dasharray', '2 3').attr('visibility', 'hidden');
    overlay = svg.append('rect').attr('class', 'age-hit').attr('fill', 'transparent')
      .attr('tabindex', 0).attr('role', 'slider').attr('aria-label', '年龄结构年份')
      .attr('aria-valuemin', years[0]).attr('aria-valuemax', years.at(-1))
      .style('cursor', 'crosshair')
      .on('pointermove', event => showHover(yearAt(event), event))
      .on('pointerleave blur', hideHover)
      .on('click', event => ctx.emit('year', yearAt(event)))
      .on('keydown', event => {
        const next = {
          ArrowLeft: state.year - 1, ArrowDown: state.year - 1,
          ArrowRight: state.year + 1, ArrowUp: state.year + 1,
          Home: years[0], End: years.at(-1)
        }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        ctx.emit('year', clampYear(next));
        showHover(clampYear(next));
      });
    tooltip = Viz.createChartTooltip(host);
    width = null;
    height = null;
  }

  function clampYear(year) {
    return Math.max(years[0], Math.min(years.at(-1), Math.round(year)));
  }

  function yearAt(event) {
    return clampYear(x.invert(d3.pointer(event, svg.node())[0]));
  }

  function hideHover() {
    tooltip.hide();
    focus.attr('visibility', 'hidden');
  }

  function showHover(year, event) {
    const row = rows[year - years[0]];
    focus.attr('x1', x(year)).attr('x2', x(year)).attr('visibility', 'visible');
    const details = bands.map(band => ({
      label: band.label,
      value: `${count(row.counts[band.key])} 人（${pct(row[band.key])}）`,
      color: band.color
    }));
    const pointerY = event ? d3.pointer(event, svg.node())[1] : margin.top;
    tooltip.show(`${year} 年${ctx.data.isProjection(year) ? ' · 预测' : ''}`, details, x(year), pointerY);
  }

  function layout(nextWidth, nextHeight) {
    width = nextWidth;
    height = nextHeight;
    margin = { top: 33, right: 18, bottom: 34, left: 43 };
    const baseline = height - margin.bottom;
    const right = width - margin.right;
    x = d3.scaleLinear().domain([years[0], years.at(-1)]).range([margin.left, right]);
    y = d3.scaleLinear().domain([0, 1]).range([baseline, margin.top]);
    const boundary = x(projectionFrom);
    const area = d3.area().x(d => x(d.data.year)).y0(d => y(d[0])).y1(d => y(d[1]));

    svg.attr('width', width).attr('height', height);
    const split = (boundary - margin.left) / (right - margin.left);
    svg.selectAll('linearGradient').attr('x1', margin.left).attr('x2', right)
      .attr('y1', 0).attr('y2', 0)
      .selectAll('stop').data(band => [
        { offset: 0, opacity: 1, color: band.color },
        { offset: split, opacity: 1, color: band.color },
        { offset: split, opacity: 0.6, color: band.color },
        { offset: 1, opacity: 0.6, color: band.color }
      ]).join('stop').attr('offset', d => d.offset).attr('stop-opacity', d => d.opacity)
      .attr('stop-color', d => d.color);
    svg.select('.age-grid').attr('transform', `translate(${margin.left},0)`)
      .call(d3.axisLeft(y).ticks(5).tickFormat(d3.format('.0%')).tickSize(0).tickPadding(6))
      .attr('color', '#57706a').attr('font-family', 'inherit').attr('font-size', 11)
      .call(group => group.select('.domain').remove());
    const ticks = width < 440 ? [1950, 1980, 2010, 2050, 2100] : [1950, 1975, 2000, 2025, 2050, 2075, 2100];
    const yearTicks = [...ticks.filter(year => year >= years[0] && year < years.at(-1)), years.at(-1)];
    svg.select('.age-year-axis').attr('transform', `translate(0,${baseline})`)
      .call(d3.axisBottom(x).tickValues(yearTicks).tickFormat(d3.format('d')).tickSize(0).tickPadding(10))
      .call(group => group.select('.domain').remove())
      .attr('color', '#57706a').attr('font-family', 'inherit').attr('font-size', 11);
    svg.select('.age-areas').selectAll('path').data(layers, d => d.key).join('path')
      .attr('class', d => `age-layer age-${d.key}`)
      .attr('d', area).attr('fill', d => `url(#age-fill-${d.key})`);
    const marker = svg.select('.age-boundary');
    marker.selectAll('line').data([boundary]).join('line')
      .attr('x1', d => d).attr('x2', d => d).attr('y1', margin.top - 6).attr('y2', baseline)
      .attr('class', 'projection-divider').attr('stroke', '#8e5a30').attr('stroke-dasharray', '4 4');

    active.select('line').attr('y1', margin.top).attr('y2', baseline);
    active.select('path').attr('d', `M-5,${margin.top - 6}h10l-5,7Z`);
    active.select('text').attr('y', margin.top - 14);
    focus.attr('y1', margin.top).attr('y2', baseline);
    overlay.attr('x', margin.left).attr('y', margin.top)
      .attr('width', right - margin.left).attr('height', baseline - margin.top);
    hideHover();
  }

  function positionLabels(animate) {
    const index = state.year - years[0];
    const px = x(state.year);
    const fontSize = width >= 510 ? 14 : 12;
    const labelWidth = fontSize * 8;
    const rightSide = px < margin.left + labelWidth + 14;
    const dx = (rightSide ? 1 : -1) * (labelWidth / 2 + 8);
    active.select('text').text(state.year + ' 年')
      .attr('text-anchor', px < margin.left + 28 ? 'start' : px > width - 50 ? 'end' : 'middle');

    svg.selectAll('.age-label').each(function (band, i) {
      const group = d3.select(this);
      const [a, b] = layers[i][index];
      // 在文字覆盖的整个年份区间内，寻找完全落入色带的公共高度。
      const lo = Math.max(years[0], Math.floor(x.invert(px + dx - labelWidth / 2)));
      const hi = Math.min(years.at(-1), Math.ceil(x.invert(px + dx + labelWidth / 2)));
      const across = layers[i].slice(lo - years[0], hi - years[0] + 1);
      const top = d3.max(across, pair => y(pair[1]));
      const bottom = d3.min(across, pair => y(pair[0]));
      const outside = i === 2 && bottom - top < fontSize + 2;
      const size = outside ? fontSize : Math.min(fontSize, Math.max(11, Math.floor(bottom - top - 1)));
      const pad = Math.min((bottom - top) / 2, size / 2 + 2);
      const py = outside ? margin.top - 18 : Math.max(top + pad, Math.min(bottom - pad, y((a + b) / 2)));
      const labelX = outside
        ? Math.min(width - labelWidth / 2 - 2, Math.max(labelWidth / 2 + 2, px + dx + (rightSide ? 43 : -43)))
        : px + dx;
      const darkText = i === 1 || labelX >= x(projectionFrom);
      group.select('text').attr('font-size', size)
        .attr('fill', outside ? '#aa4617' : darkText ? '#162f36' : '#fff')
        .text((i === 2 ? '≥65 岁' : band.label) + '  ' + pct(rows[index][band.key]));
      move(group, state, animate).attr('transform', `translate(${labelX},${py})`);
    });
  }

  function render(nextState) {
    if (host.hidden) return;
    const cohortChanged = nextState.cohort !== state?.cohort;
    const changed = nextState.year !== state?.year || cohortChanged;
    state = nextState;
    const box = host.getBoundingClientRect();
    const style = window.getComputedStyle(host);
    const nextWidth = box.width || parseFloat(style.width) || 760;
    const nextHeight = box.height || parseFloat(style.height) || 360;
    const resized = width !== nextWidth || height !== nextHeight;
    if (!resized && !changed) return;
    if (resized) layout(nextWidth, nextHeight);
    if (resized || cohortChanged) {
      const entry = state.cohort;
      const segment = entry ? layers[2].filter(d =>
        d.data.year >= entry.enterStart && d.data.year <= entry.enterEnd) : [];
      const area = d3.area().x(d => x(d.data.year)).y0(d => y(d[0])).y1(d => y(d[1]));
      svg.select('.age-entry').selectAll('path').data(segment.length > 1 ? [segment] : []).join('path')
        .attr('d', area).attr('fill', '#ec822d').attr('stroke', '#ffce61')
        .attr('stroke-width', 2.5).attr('pointer-events', 'none');
    }
    const entering = state.cohort && state.year >= state.cohort.enterStart && state.year <= state.cohort.enterEnd;
    svg.select('.age-entry path').attr('fill', entering ? '#ffb634' : '#ec822d');
    move(active, state, !resized).attr('transform', `translate(${x(state.year)},0)`);
    positionLabels(!resized);
    overlay.attr('aria-valuenow', state.year).attr('aria-valuetext',
      `${state.year} 年${ctx.data.isProjection(state.year) ? '，预测' : ''}`);
  }

  Viz.charts.ageStructure = { init, render, resize() { if (state) render(state); } };
})(window, window.d3);
