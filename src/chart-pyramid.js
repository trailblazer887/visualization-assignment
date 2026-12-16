(function (window, d3) {
  'use strict';

  const Viz = window.Viz = window.Viz || {};
  Viz.charts = Viz.charts || {};
  const countries = { CHN: '中国', JPN: '日本', KOR: '韩国', USA: '美国', IND: '印度' };
  const { ages: bands, countries: countryColors, move } = Viz.chartTheme;
  const ink = '#243b39';
  const count = d3.format(',');
  const pct = d3.format('.1%');
  const sharePct = d3.format('.2%');
  const colorFor = index => bands.find(band => index <= band.max).color;
  let ctx, host, svg, plot, tooltip, state, ageGroups, sexMax, shareMax;
  let primaryCurveCountry = 'CHN';
  let heatData, heatYears, heatLayer, heatCursor;
  const heatColors = ['#f3f7f7', '#c9e2de', '#75b9b0', '#268783', '#044d54'];

  function init(hostEl, context) {
    host = hostEl;
    ctx = context;
    state = null;
    primaryCurveCountry = 'CHN';
    const { years, ageGroups: labels } = ctx.data.meta();
    ageGroups = labels;
    sexMax = 0;
    shareMax = 0;
    // 固定全时期的刻度，保证拖动、播放和换国时可直接比较长度。
    for (let year = years[0]; year <= years[1]; year++) {
      for (const code of Object.keys(countries)) {
        const { male, female } = ctx.data.pyramid(year, code);
        const total = ctx.data.total(year, code);
        for (let index = 0; index < ageGroups.length; index++) {
          if (code === 'CHN') sexMax = Math.max(sexMax, male[index], female[index]);
          shareMax = Math.max(shareMax, (male[index] + female[index]) / total);
        }
      }
    }
    const first = ctx.yearRange?.min ?? years[0];
    const last = ctx.yearRange?.max ?? years[1];
    heatYears = d3.range(first, last + 1);
    heatData = heatYears.flatMap(year => {
      const { male, female } = ctx.data.pyramid(year, 'CHN');
      const total = ctx.data.total(year, 'CHN');
      return ageGroups.map((age, i) => ({
        age, year, value: male[i] + female[i], share: (male[i] + female[i]) / total
      }));
    });

    host.replaceChildren();
    const root = d3.select(host).append('div').attr('class', 'py-root')
      .style('position', 'relative').style('width', '100%').style('height', '100%');
    svg = root.append('svg').attr('class', 'py-svg').attr('role', 'group')
      .style('display', 'block').attr('font-family', 'inherit');
    const defs = svg.append('defs');
    defs.append('linearGradient').attr('id', 'py-age-fill')
      .attr('gradientUnits', 'userSpaceOnUse').attr('x1', 0).attr('x2', 0);
    defs.append('clipPath').attr('id', 'py-age-area').append('path');
    defs.append('linearGradient').attr('id', 'py-heat-scale')
      .selectAll('stop').data(heatColors).join('stop')
      .attr('offset', (_, i) => i / (heatColors.length - 1)).attr('stop-color', d => d);
    plot = svg.append('g').attr('class', 'py-plot');
    heatLayer = plot.append('g').attr('class', 'py-heat');
    heatCursor = null;
    for (const layer of ['guides', 'fills', 'focus', 'bars', 'lines', 'labels', 'axes', 'hit', 'countries']) {
      plot.append('g').attr('class', `py-${layer}`);
    }
    svg.append('g').attr('class', 'py-column-labels');
    tooltip = Viz.createChartTooltip(host);
  }

  function render(nextState) {
    if (nextState.compareCountry !== state?.compareCountry) primaryCurveCountry = 'CHN';
    const animate = !!state && nextState.year !== state.year && nextState.compareCountry === state.compareCountry;
    state = nextState;
    const comparing = !!state.compareCountry;
    const box = host.getBoundingClientRect();
    const style = window.getComputedStyle(host);
    const width = box.width || parseFloat(style.width) || 760;
    const height = box.height || parseFloat(style.height) || 560;
    const compact = width < 680;
    const start = 17;
    const top = 32;
    const bottom = height - 34;
    const axisEnd = Math.round(width * (comparing ? .47 : .40)) - 10;
    const leftZero = (start + axisEnd) / 2 - 2;
    const rightZero = leftZero + 4;
    const lineZero = axisEnd + (compact ? 58 : 68);
    const lineEnd = width - (comparing ? 44 : 17);
    const scaleMen = d3.scaleLinear().domain([0, sexMax]).nice().range([leftZero, start]);
    const scaleWomen = scaleMen.copy().range([rightZero, axisEnd]);
    const shareTicks = compact ? 3 : 5;
    const scaleShare = d3.scaleLinear().domain([0, shareMax]).nice(5).range([lineZero, lineEnd]);
    const y = d3.scaleBand().domain(ageGroups).range([bottom, top]).padding(0.15);
    const center = age => y(age) + y.bandwidth() / 2;
    const ageFontSize = Math.min(14, Math.max(10, Math.floor(y.step() - 1)));
    const projection = ctx.data.isProjection(state.year);
    const countryCodes = state.compareCountry ? ['CHN', state.compareCountry] : ['CHN'];
    const series = countryCodes.map(code => {
      const { male, female } = ctx.data.pyramid(state.year, code);
      const total = ctx.data.total(state.year, code);
      return {
        code, total, color: countryColors[code],
        rows: ageGroups.map((age, index) => {
          const people = male[index] + female[index];
          return { age, index, male: male[index], female: female[index], people, share: people / total };
        })
      };
    });
    const rows = series[0].rows;
    const group = state.cohort && ctx.data.cohortAt(state.cohort, state.year);
    const tracked = d => !!group && d.index >= group.first && d.index <= group.last;
    const shareSeries = primaryCurveCountry === 'CHN' ? series : [...series].reverse();
    const bandEdges = [bottom, ...bands.slice(0, -1).map(band => center(ageGroups[band.max]) - y.step() / 2), top];
    const pyramidRegions = rows.map(row => ({
      id: row.age, label: `${row.age} 岁`, top: center(row.age) - y.step() / 2,
      bottom: center(row.age) + y.step() / 2, details: pyramidDetails(row, series[0].total)
    }));
    const shareRegions = bands.map((band, index) => ({
      id: band.label, label: band.label, color: band.color,
      top: bandEdges[index + 1], bottom: bandEdges[index],
      details: shareDetails(index === 0 ? 0 : bands[index - 1].max + 1, band.max, shareSeries)
    }));
    const activeRow = pyramidRegions.find(region => region.id === state.hoverAge);
    const active = activeRow || shareRegions.find(region => region.id === state.hoverAge);
    const onPyramid = Boolean(activeRow);

    svg.attr('width', width).attr('height', height)
      .attr('aria-label', `${state.year} 年中国人口金字塔与${comparing ? '各国年龄组人口占比' : '历年年龄组占比热力图'}`);
    const labels = svg.select('.py-column-labels');
    labels.selectAll('.py-column-label').data([
      { x: (start + leftZero) / 2, text: '男', anchor: 'middle' },
      { x: (rightZero + axisEnd) / 2, text: '女', anchor: 'middle' },
      { x: (leftZero + rightZero) / 2, text: '（万人）', anchor: 'middle' },
      { x: (axisEnd + lineZero) / 2, text: '年龄', anchor: 'middle' },
      { x: lineZero, text: comparing ? '两国年龄组人口占比' : '各年龄组占全国人口比例', anchor: 'start' }
    ]).join('text').attr('class', 'py-column-label').attr('x', d => d.x).attr('y', 19).attr('fill', '#50666e')
      .attr('text-anchor', d => d.anchor).attr('font-size', 12).text(d => d.text);
    const badge = labels.selectAll('.py-projection-badge').data(projection ? [state.year] : []).join('g')
      .attr('class', 'py-projection-badge').attr('transform', 'translate(0,5)');
    badge.selectAll('text').data([null]).join('text')
      .attr('y', 14).attr('font-size', 12).attr('fill', '#995126').text('预测');

    const guides = plot.select('.py-guides');
    const showTenThousands = value => count(value / 10_000);
    const showShare = d3.format('.0%');
    guides.selectAll('line.py-grid').data([
      ...[scaleMen, scaleWomen].flatMap(scale => [0, .5, 1].map(ratio => scale(scale.domain()[1] * ratio))),
      ...(comparing ? scaleShare.ticks(shareTicks).map(scaleShare) : [])
    ]).join('line').attr('class', 'py-grid').attr('x1', d => d).attr('x2', d => d)
      .attr('y1', top - 4).attr('y2', bottom).attr('stroke', '#e5ece7');
    guides.selectAll('line.py-zero').data(comparing ? [leftZero, rightZero, lineZero] : [leftZero, rightZero]).join('line')
      .attr('class', 'py-zero').attr('x1', d => d).attr('x2', d => d)
      .attr('y1', top - 4).attr('y2', bottom).attr('stroke', '#9aacaa');

    plot.select('.py-focus').selectAll('rect').data(active ? [active] : []).join('rect')
      .attr('x', onPyramid ? start : lineZero)
      .attr('width', onPyramid ? (comparing ? axisEnd : lineEnd) - start : lineEnd - lineZero)
      .attr('y', d => d.top).attr('height', d => d.bottom - d.top)
      .attr('clip-path', onPyramid ? null : 'url(#py-age-area)')
      .attr('fill', '#183b37').attr('opacity', 0.07);
    const bars = plot.select('.py-bars');
    for (const [sex, scale, zero] of [['male', scaleMen, leftZero], ['female', scaleWomen, rightZero]]) {
      const left = sex === 'male';
      const marks = bars.selectAll(`.py-bar-${sex}`).data(rows, d => d.age).join('rect')
        .attr('class', `py-bar py-bar-${sex}`).attr('data-age', d => d.age).attr('data-value', d => d[sex])
        .attr('y', d => y(d.age)).attr('height', y.bandwidth())
        .attr('fill', d => colorFor(d.index)).attr('fill-opacity', projection ? 0.83 : 1)
        .classed('cohort-bar', tracked)
        .attr('stroke', d => tracked(d) ? '#ffbe35' : d.age === activeRow?.id ? ink : 'none')
        .attr('stroke-width', d => tracked(d) ? 2.4 : d.age === activeRow?.id ? 1.3 : 0)
        .attr('stroke-dasharray', d => tracked(d) && group.count == null ? '4 2' : null);
      move(marks, state, animate).attr('x', d => left ? scale(d[sex]) : zero)
        .attr('width', d => Math.abs(scale(d[sex]) - zero));
    }

    const curves = comparing ? drawProfiles(shareSeries, shareRegions, scaleShare, center, top, bottom,
      lineZero, lineEnd, animate) : [];
    if (comparing) {
      heatLayer.selectAll('*').remove();
      heatCursor = null;
      drawCountryLabels(series, scaleShare, center);
    } else {
      for (const layer of ['fills', 'lines', 'countries']) plot.select('.py-' + layer).selectAll('*').remove();
      drawHeatmap(lineZero, lineEnd, top, bottom, center, y.step(), animate);
      drawCohort(lineZero, lineEnd, center, y.step(), animate);
    }
    plot.select('.py-labels').selectAll('line').data([bandEdges[2]]).join('line')
      .attr('x1', 0).attr('x2', lineEnd).attr('y1', d => d).attr('y2', d => d)
      .attr('stroke', bands[2].color).attr('stroke-width', 1.5).attr('pointer-events', 'none');
    plot.select('.py-labels').selectAll('text').data(rows, d => d.age).join('text')
      .attr('x', (axisEnd + lineZero) / 2).attr('y', d => center(d.age))
      .attr('text-anchor', 'middle').attr('dominant-baseline', 'middle').attr('font-size', ageFontSize)
      .attr('fill', d => tracked(d) ? '#935709' : d.index >= 13 ? '#ac4717' : ink)
      .attr('font-weight', d => tracked(d) || d.age === activeRow?.id || d.index === 13 ? 700 : 400).text(d => d.age.replace('-', '–'));
    const axes = plot.select('.py-axes');
    axes.selectChildren('g').data(comparing ? [scaleMen, scaleWomen, scaleShare] : [scaleMen, scaleWomen]).join('g')
      .attr('transform', `translate(0,${bottom})`).each(function (scale, index) {
        const ticks = index === 2 ? scale.ticks(shareTicks) :
          d3.range(index === 1 ? 1 : 0, 3).map(i => i * scale.domain()[1] / 2);
        d3.select(this).call(d3.axisBottom(scale)
          .tickValues(ticks).tickFormat(index === 2 ? showShare : showTenThousands)
          .tickSize(0).tickPadding(10)).attr('color', '#506762').attr('font-family', 'inherit').attr('font-size', 12);
      });

    const sides = [{ side: 'pyramid', from: 0, to: lineZero, regions: pyramidRegions }];
    if (comparing) sides.push({ side: 'share', from: lineZero, to: lineEnd, regions: shareRegions });
    const hitLayer = plot.select('.py-hit').on('pointerleave', () => ctx.emit('hoverAge', null));
    hitLayer.selectChildren('g').data(sides, d => d.side).join('g').attr('data-side', d => d.side)
      .attr('clip-path', d => d.side === 'share' ? 'url(#py-age-area)' : null)
      .each(function ({ from, to, regions }) {
        d3.select(this).selectAll('rect').data(regions, d => d.id).join('rect').attr('class', 'py-hit-row')
          .attr('x', from).attr('width', to - from)
          .attr('y', d => d.top).attr('height', d => d.bottom - d.top).attr('fill', 'transparent')
          .attr('tabindex', 0).attr('aria-label', d =>
            [d.label, ...d.details.map(detail => `${detail.label} ${detail.value}`)].join('，'))
          .on('pointerenter focus', (_, d) => ctx.emit('hoverAge', d.id))
          .on('blur', () => ctx.emit('hoverAge', null));
      });

    const curveTargets = hitLayer.selectChildren('path').data(curves.length === 2 ? curves : [], d => d.code)
      .join('path').attr('class', 'py-curve-hit').attr('data-country', d => d.code).attr('d', d => d.path)
      .attr('fill', 'none').attr('stroke', 'transparent').attr('stroke-width', 14)
      .attr('pointer-events', 'stroke').attr('aria-hidden', 'true').style('cursor', 'pointer');
    curveTargets
      .on('pointerenter pointermove', event => {
        const [, pointerY] = d3.pointer(event, svg.node());
        const region = shareRegions.find(item => pointerY >= item.top && pointerY <= item.bottom);
        ctx.emit('hoverAge', region?.id ?? null);
      })
      .on('click', event => {
        const [pointerX, pointerY] = d3.pointer(event, svg.node());
        // 两条曲线的点击区域相交时，选同一高度上更靠近指针的曲线。
        const target = d3.least(curveTargets.nodes(), node => Math.abs(xAtHeight(node, pointerY) - pointerX));
        selectPrimaryCurve(d3.select(target).datum().code);
      });

    if (!active) {
      tooltip.hide();
      return;
    }
    const title = `${state.year} 年 · ${active.label}${projection ? ' · 预测' : ''}`;
    tooltip.show(title, active.details, onPyramid ? axisEnd : lineZero, (active.top + active.bottom) / 2);
  }

  // 热力图只在尺寸或显示模式改变时重建，播放时只移动选年线。
  function drawHeatmap(left, right, top, bottom, center, step, animate) {
    const cellWidth = (right - left) / heatYears.length;
    const x = year => left + (year - heatYears[0] + .5) * cellWidth;
    const bounds = [left, right, top, bottom].join(',');
    if (heatCursor && heatLayer.attr('data-bounds') === bounds) {
      move(heatCursor, state, animate).attr('transform', `translate(${x(state.year)},0)`);
      return;
    }

    heatLayer.attr('data-bounds', bounds).selectAll('*').remove();
    const forecast = ctx.data.meta().projectionFrom;
    const limit = Math.ceil(d3.max(heatData, d => d.share) * 100) / 100;
    const color = d3.scaleLinear().domain(d3.range(heatColors.length).map(i => i * limit / (heatColors.length - 1)))
      .range(heatColors);
    const y0 = center(ageGroups.at(-1)) - step / 2;
    const y1 = center(ageGroups[0]) + step / 2;
    const cells = heatLayer.append('g').attr('shape-rendering', 'crispEdges');
    cells.selectAll('rect').data(heatData).join('rect').attr('class', 'py-cell')
      .attr('x', d => x(d.year) - cellWidth / 2).attr('width', cellWidth)
      .attr('y', d => center(d.age) - step / 2 + .5).attr('height', step - 1)
      .attr('fill', d => color(d.share));

    const keyWidth = Math.min(92, (right - left) * .17);
    const legend = heatLayer.append('g').attr('font-size', 12).attr('fill', '#50666e');
    legend.append('rect').attr('x', right - keyWidth - 31).attr('y', 9).attr('width', keyWidth)
      .attr('height', 10).attr('fill', 'url(#py-heat-scale)');
    legend.append('text').attr('x', right - keyWidth - 37).attr('y', 19).attr('text-anchor', 'end').text('0%');
    legend.append('text').attr('x', right).attr('y', 19).attr('text-anchor', 'end').text(d3.format('.0%')(limit));

    const split = x(forecast) - cellWidth / 2;
    heatLayer.append('line').attr('class', 'projection-divider')
      .attr('x1', split).attr('x2', split).attr('y1', y0).attr('y2', y1);
    const times = [heatYears[0], 1975, 2000, forecast, heatYears.at(-1)];
    heatLayer.append('g').attr('class', 'py-heat-axis').selectAll('text').data(times).join('text')
      .attr('x', x).attr('y', bottom + 20).attr('text-anchor', 'middle')
      .attr('font-size', 12).attr('fill', t => t === forecast ? '#8e5a30' : '#50666e')
      .text(t => t);

    heatCursor = heatLayer.append('g').attr('class', 'py-heat-year')
      .attr('transform', `translate(${x(state.year)},0)`);
    for (const [stroke, width] of [['white', 3.5], [ink, 1.5]]) {
      heatCursor.append('line').attr('y1', y0).attr('y2', y1).attr('stroke', stroke).attr('stroke-width', width);
    }
    heatCursor.append('path').attr('d', `M-5,${y0 - 6}h10l-5,7Z`).attr('fill', ink);

    const rowGuide = heatLayer.append('rect').attr('width', right).attr('height', step)
      .attr('visibility', 'hidden').attr('fill', ink).attr('opacity', .12);
    const dot = heatLayer.append('circle').attr('visibility', 'hidden')
      .attr('r', 4).attr('fill', 'white').attr('stroke', ink).attr('stroke-width', 1.6);
    const columnAt = px => Math.max(0, Math.min(heatYears.length - 1, Math.floor((px - left) / cellWidth)));
    heatLayer.append('rect').attr('class', 'py-heat-hit').attr('x', left).attr('y', y0)
      .attr('width', right - left).attr('height', y1 - y0).attr('fill', 'transparent')
      .style('cursor', 'crosshair')
      .on('pointermove', event => {
        const [px, py] = d3.pointer(event, svg.node());
        const row = Math.max(0, Math.min(ageGroups.length - 1, Math.floor((y1 - py) / step)));
        const cell = heatData[columnAt(px) * ageGroups.length + row];
        rowGuide.attr('visibility', 'visible').attr('y', center(cell.age) - step / 2);
        dot.attr('visibility', 'visible').attr('cx', x(cell.year)).attr('cy', center(cell.age));
        tooltip.show(`${cell.year} 年 · ${cell.age} 岁${cell.year >= forecast ? ' · 预测' : ''}`, [
          { label: '全国占比', value: sharePct(cell.share) },
          { label: '年龄组人口', value: count(cell.value) + ' 人' }
        ], px, py);
      })
      .on('pointerleave', () => {
        rowGuide.attr('visibility', 'hidden');
        dot.attr('visibility', 'hidden');
        tooltip.hide();
      })
      .on('click', event => {
        const year = heatYears[columnAt(d3.pointer(event, svg.node())[0])];
        ctx.emit('year', year);
      });
  }

  function drawCohort(left, right, center, step, animate) {
    const { cohort, year } = state;
    const trail = heatLayer.selectAll('.cohort-trail').data(cohort ? [cohort] : []).join('g')
      .attr('class', 'cohort-trail').attr('pointer-events', 'none');
    if (!cohort) return;

    const { baseYear, enterEnd } = cohort;
    const last = heatYears.at(-1);
    const x = t => left + (t - heatYears[0] + .5) * (right - left) / heatYears.length;
    const y = t => center(ageGroups[0]) - (t - baseYear) * step / 5;
    if (+trail.attr('data-base') !== baseYear) {
      trail.selectAll('*').remove();
      trail.attr('data-base', baseYear);
      const forecast = Math.max(baseYear, ctx.data.meta().projectionFrom - 1);
      const line = d3.line().x(x).y(y);
      const gold = '#ffca43';
      trail.append('path').attr('d', line([baseYear, last])).attr('stroke', '#513b17')
        .attr('stroke-width', 5).attr('opacity', .52);
      for (const [from, to, dash] of [[baseYear, forecast, null], [forecast, last, '5 3']]) {
        if (to <= from) continue;
        trail.append('path').attr('d', line([from, to])).attr('stroke', gold)
          .attr('stroke-width', 2.6).attr('stroke-dasharray', dash);
      }
      trail.selectAll('.cohort-stop').data(d3.range(baseYear, last + 1, 5))
        .join('circle').attr('class', 'cohort-stop').attr('cx', x).attr('cy', y)
        .attr('r', t => t === enterEnd ? 5 : 2.8).attr('fill', gold)
        .attr('stroke', '#714813').attr('stroke-width', 1);
      const beyond = enterEnd > last;
      const anchorX = beyond ? right : x(enterEnd);
      const anchorY = beyond ? center(ageGroups[13]) + step / 2 : y(enterEnd);
      const label = trail.append('g').attr('transform', `translate(${anchorX},${anchorY})`);
      const w = Math.min(172, anchorX - left - 24);
      const leader = beyond ? 'M-23,-19H-3M-9,-24L-3,-19L-9,-14' : 'M-4,-4L-16,-19H-23';
      label.append('path').attr('d', leader)
        .attr('stroke', '#915c12').attr('stroke-width', 1.5).attr('fill', 'none');
      label.append('rect').attr('x', -23 - w).attr('y', -30).attr('width', w).attr('height', 22)
        .attr('rx', 4).attr('fill', '#fff6da').attr('stroke', '#edb950');
      label.append('text').attr('x', -23 - w / 2).attr('y', -15).attr('text-anchor', 'middle')
        .attr('font-size', w < 158 ? 11 : 12).attr('font-weight', 650).attr('fill', '#75450b')
        .text(cohort.enterStart + '–' + enterEnd + ' 年陆续满 65 岁');
      trail.append('line').attr('class', 'cohort-guide').attr('x1', left)
        .attr('stroke', gold).attr('stroke-width', 1.6).attr('stroke-dasharray', '4 3');
      trail.append('circle').attr('class', 'cohort-now').attr('r', 6)
        .attr('fill', '#ffb81d').attr('stroke', 'white').attr('stroke-width', 2.5);
    }
    const t = Math.max(year, baseYear);
    const visible = year >= baseYear ? 'visible' : 'hidden';
    move(trail.select('.cohort-now').attr('visibility', visible), state, animate)
      .attr('cx', x(t)).attr('cy', y(t));
    move(trail.select('.cohort-guide').attr('visibility', visible), state, animate)
      .attr('x2', x(t)).attr('y1', y(t)).attr('y2', y(t));
  }

  function drawProfiles(shareSeries, shareRegions, scaleShare, center, top, bottom, lineZero, lineEnd, animate) {
    const shareX = row => scaleShare(row.share);
    const ageY = row => center(row.age);
    const curve = d3.line().x(shareX).y(ageY).curve(d3.curveMonotoneY);
    const curveToAxes = values => {
      const path = curve(values);
      const firstSegment = path.indexOf('C');
      const [x, y] = path.slice(1, firstSegment).split(',').map(Number);
      const [controlX, controlY] = path.slice(firstSegment + 1).split(',', 2).map(Number);
      // 用原曲线的起始切线接入延伸段，让曲线逐渐转向横轴。
      const rise = (bottom - y) / 3;
      const run = (controlX - x) / (controlY - y) * rise;
      const axisX = Math.max(lineZero, Math.min(lineEnd, x + 1.5 * run));
      const extension = d3.pathRound(3);
      extension.moveTo(axisX, bottom);
      extension.bezierCurveTo(axisX, bottom - rise, x + run, y + rise, x, y);

      const [, , lastControlX, lastControlY, endX, endY] = path.slice(path.lastIndexOf('C') + 1).split(',').map(Number);
      const dx = endX - lastControlX;
      const dy = endY - lastControlY;
      const upperRise = (endY - top) / 3;
      const outerX = dx < 0 ? lineZero : lineEnd;
      const maxTangentScale = dx === 0 ? Infinity : (outerX - endX) / dx;
      // 沿原曲线的末端切线延伸，在接近 0% 轴时转为竖直方向。
      const tangentScale = Math.min(upperRise / -dy, maxTangentScale);
      const upperCurve = `C${endX + dx * tangentScale},${endY + dy * tangentScale},${lineZero},${top + upperRise},${lineZero},${top}`;
      return extension.toString() + path.slice(firstSegment) + upperCurve;
    };
    const curves = shareSeries.map(item => ({ ...item, path: curveToAxes(item.rows) }));
    const silhouette = `${curves[0].path}V${bottom}Z`;
    // 相邻年龄段在同一高度换色，悬停区域使用同一组边界。
    const stops = shareRegions.flatMap(region => [region.bottom, region.top]
      .map(edge => ({ offset: (edge - top) / (bottom - top), color: region.color }))).reverse();
    svg.select('#py-age-fill').attr('y1', top).attr('y2', bottom)
      .selectAll('stop').data(stops).join('stop').attr('offset', d => d.offset).attr('stop-color', d => d.color);
    svg.select('#py-age-area path').attr('d', silhouette);
    const fill = plot.select('.py-fills').selectAll('path').data([silhouette]).join('path')
      .attr('data-country', primaryCurveCountry)
      .attr('fill', 'url(#py-age-fill)').attr('fill-opacity', 0.28);
    move(fill, state, animate).attr('d', d => d);
    const lines = plot.select('.py-lines').selectAll('path').data(curves, d => d.code).join('path')
      .attr('class', d => `py-total-line ${d.code === 'CHN' ? 'py-china-line' : 'py-compare-line'}`)
      .attr('data-country', d => d.code).attr('fill', 'none').attr('stroke', d => d.color)
      .attr('stroke-width', 2).attr('stroke-dasharray', d => d.code === primaryCurveCountry ? null : '5 4');
    move(lines, state, animate).attr('d', d => d.path);
    return curves;
  }

  function xAtHeight(path, height) {
    let start = 0;
    let end = path.getTotalLength();
    for (let step = 0; step < 13; step++) {
      const middle = (start + end) / 2;
      if (path.getPointAtLength(middle).y > height) start = middle;
      else end = middle;
    }
    return path.getPointAtLength((start + end) / 2).x;
  }

  function selectPrimaryCurve(code) {
    if (code === primaryCurveCountry) return;
    primaryCurveCountry = code;
    render(state);
  }

  function shareDetails(first, last, series) {
    return series.map(({ code, color, rows, total }) => {
      const people = d3.sum(rows.slice(first, last + 1), row => row.people);
      return { label: countries[code] + '合计', value: `${count(people)} 人（${sharePct(people / total)}）`, color };
    });
  }

  function pyramidDetails(row, total) {
    return [
      { label: '中国男性', value: `${count(row.male)} 人（${pct(row.male / total)}）` },
      { label: '中国女性', value: `${count(row.female)} 人（${pct(row.female / total)}）` },
      { label: '中国合计', value: `${count(row.people)} 人（${pct(row.share)}）` }
    ];
  }

  function drawCountryLabels(series, scale, center) {
    const labels = series.map(item => {
      const peak = d3.greatest(item.rows, row => row.share);
      const y = center(peak.age);
      return { ...item, x: scale(peak.share), y, textY: y };
    });
    if (labels.length === 2 && Math.abs(labels[0].y - labels[1].y) < 16) {
      const [upper, lower] = [...labels].sort((a, b) => a.y - b.y);
      const middle = (upper.y + lower.y) / 2;
      upper.textY = middle - 8;
      lower.textY = middle + 8;
    }
    const selectable = labels.length === 2;
    const tags = plot.select('.py-countries').selectAll('g').data(labels, d => d.code).join('g')
      .attr('role', selectable ? 'button' : null)
      .attr('tabindex', selectable ? 0 : null)
      .attr('aria-label', selectable ? d => `突出显示${countries[d.code]}的年龄占比曲线` : null)
      .attr('aria-pressed', selectable ? d => String(d.code === primaryCurveCountry) : null)
      .style('cursor', selectable ? 'pointer' : null)
      .style('pointer-events', selectable ? null : 'none')
      .on('click', selectable ? (_, d) => selectPrimaryCurve(d.code) : null)
      .on('keydown', selectable ? (event, d) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        selectPrimaryCurve(d.code);
      } : null);
    tags.selectAll('line').data(d => [d]).join('line').attr('x1', d => d.x + 1).attr('x2', d => d.x + 7)
      .attr('y1', d => d.y).attr('y2', d => d.textY).attr('stroke', d => d.color);
    tags.selectAll('text').data(d => [d]).join('text').attr('class', 'py-country-label')
      .attr('x', d => d.x + 9).attr('y', d => d.textY).attr('dominant-baseline', 'central')
      .attr('font-size', 13).attr('font-weight', 700).attr('fill', d => d.color)
      .attr('stroke', '#fff').attr('stroke-width', 3).attr('paint-order', 'stroke').text(d => countries[d.code]);
  }

  Viz.charts.pyramid = { init, render, resize() { if (state) render(state); } };
})(window, window.d3);
