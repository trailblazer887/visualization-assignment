(function (window, d3) {
  'use strict';

  const Viz = window.Viz = window.Viz || {};
  Viz.charts = Viz.charts || {};
  const bands = [
    { key: 'age0to14', label: '0–14 岁', color: '#3478bd' },
    { key: 'age15to64', label: '15–64 岁', color: '#178270' },
    { key: 'age65plus', label: '65 岁及以上', color: '#c36b28' }
  ];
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
    for (const layer of ['grid', 'areas', 'year-axis', 'boundary']) {
      svg.append('g').attr('class', `age-${layer}`);
    }
    active = svg.append('line').attr('class', 'age-year-line').attr('stroke', ink).attr('stroke-width', 2);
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
    margin = { top: 33, right: 30, bottom: 38, left: 51 };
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
        { offset: 0, opacity: 0.87, color: band.color },
        { offset: split, opacity: 0.87, color: band.color },
        { offset: split, opacity: 0.48, color: band.color },
        { offset: 1, opacity: 0.48, color: band.color }
      ]).join('stop').attr('offset', d => d.offset).attr('stop-opacity', d => d.opacity)
      .attr('stop-color', d => d.color);
    svg.select('.age-grid').attr('transform', `translate(${margin.left},0)`)
      .call(d3.axisLeft(y).ticks(5).tickFormat(d3.format('.0%')).tickSizeInner(margin.left - right).tickSizeOuter(0))
      .attr('color', '#57706a').attr('font-family', 'inherit').attr('font-size', 11)
      .call(group => group.selectAll('.tick line').attr('stroke', '#e5ece7'));
    const ticks = width < 440 ? [1950, 1980, 2010, 2050, 2100] : [1950, 1975, 2000, 2025, 2050, 2075, 2100];
    const yearTicks = [...ticks.filter(year => year >= years[0] && year < years.at(-1)), years.at(-1)];
    svg.select('.age-year-axis').attr('transform', `translate(0,${baseline})`)
      .call(d3.axisBottom(x).tickValues(yearTicks).tickFormat(d3.format('d')).tickSizeOuter(0))
      .attr('color', '#57706a').attr('font-family', 'inherit').attr('font-size', 11);
    svg.select('.age-areas').selectAll('path').data(layers, d => d.key).join('path')
      .attr('class', d => `age-layer age-${d.key}`)
      .attr('d', area).attr('fill', d => `url(#age-fill-${d.key})`);
    const marker = svg.select('.age-boundary');
    marker.selectAll('line').data([boundary]).join('line')
      .attr('x1', d => d).attr('x2', d => d).attr('y1', margin.top - 6).attr('y2', baseline)
      .attr('stroke', '#655549').attr('stroke-dasharray', '4 4');
    marker.selectAll('text').data([boundary]).join('text').attr('x', d => d + 5).attr('y', margin.top - 10)
      .attr('fill', '#655549').attr('font-size', 11).text(`${projectionFrom} 起预测`);

    active.attr('y1', margin.top).attr('y2', baseline);
    focus.attr('y1', margin.top).attr('y2', baseline);
    overlay.attr('x', margin.left).attr('y', margin.top)
      .attr('width', right - margin.left).attr('height', baseline - margin.top);
    hideHover();
  }

  function render(nextState) {
    state = nextState;
    const box = host.getBoundingClientRect();
    const style = window.getComputedStyle(host);
    const nextWidth = box.width || parseFloat(style.width) || 760;
    const nextHeight = box.height || parseFloat(style.height) || 360;
    if (width !== nextWidth || height !== nextHeight) layout(nextWidth, nextHeight);
    active.attr('x1', x(state.year)).attr('x2', x(state.year));
    overlay.attr('aria-valuenow', state.year).attr('aria-valuetext',
      `${state.year} 年${ctx.data.isProjection(state.year) ? '，预测' : ''}`);
  }

  Viz.charts.ageStructure = { init, render, resize() { if (state) render(state); } };
})(window, window.d3);
