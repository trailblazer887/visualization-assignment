(function (window, d3) {
  'use strict';

  const Viz = window.Viz = window.Viz || {};
  Viz.charts = Viz.charts || {};
  const countries = { CHN: '中国', JPN: '日本', KOR: '韩国', USA: '美国', IND: '印度' };
  const bands = [
    { label: '0–14 岁', color: '#3478bd', max: 2 },
    { label: '15–64 岁', color: '#178270', max: 12 },
    { label: '65 岁及以上', color: '#c36b28', max: 20 }
  ];
  const ink = '#243b39';
  const comparisonColor = '#863d67';
  const count = d3.format(',');
  const pct = d3.format('.1%');
  const sharePct = d3.format('.2%');
  const colorFor = index => bands.find(band => index <= band.max).color;
  let ctx, host, svg, plot, tooltip, state, ageGroups, sexMax, shareMax;
  let primaryCurveCountry = 'CHN';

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
    host.replaceChildren();
    const root = d3.select(host).append('div').attr('class', 'py-root')
      .style('position', 'relative').style('width', '100%').style('height', '100%');
    svg = root.append('svg').attr('class', 'py-svg').attr('role', 'group')
      .style('display', 'block').attr('font-family', 'inherit');
    const defs = svg.append('defs');
    defs.append('linearGradient').attr('id', 'py-age-fill')
      .attr('gradientUnits', 'userSpaceOnUse').attr('x1', 0).attr('x2', 0);
    defs.append('clipPath').attr('id', 'py-age-area').append('path');
    plot = svg.append('g').attr('class', 'py-plot');
    for (const layer of ['guides', 'fills', 'focus', 'bars', 'lines', 'labels', 'axes', 'hit', 'countries']) {
      plot.append('g').attr('class', `py-${layer}`);
    }
    svg.append('g').attr('class', 'py-column-labels');
    tooltip = Viz.createChartTooltip(host);
  }

  function render(nextState) {
    if (nextState.compareCountry !== state?.compareCountry) primaryCurveCountry = 'CHN';
    state = nextState;
    const box = host.getBoundingClientRect();
    const style = window.getComputedStyle(host);
    const width = box.width || parseFloat(style.width) || 760;
    const height = box.height || parseFloat(style.height) || 560;
    const compact = width < 600;
    const narrow = width < 360;
    const short = height < 330;
    const start = 15;
    const top = short ? 28 : 32;
    const bottom = height - (short ? 38 : 45);
    const divider = Math.round(width * 0.57);
    const gutter = narrow ? 32 : 43;
    const half = (divider - start - gutter - (narrow ? 13 : 25)) / 2;
    const leftZero = start + half;
    const rightZero = leftZero + gutter;
    const axisEnd = rightZero + half;
    const lineZero = divider + 1;
    const lineEnd = width - 44;
    const scaleMen = d3.scaleLinear().domain([0, sexMax]).nice().range([leftZero, start]);
    const scaleWomen = scaleMen.copy().range([rightZero, axisEnd]);
    const shareTicks = compact ? 3 : 5;
    const scaleShare = d3.scaleLinear().domain([0, shareMax]).nice(5).range([lineZero, lineEnd]);
    const y = d3.scaleBand().domain(ageGroups).range([bottom, top]).padding(0.15);
    const center = age => y(age) + y.bandwidth() / 2;
    const ageFontSize = Math.min(narrow ? 9 : 10, Math.max(7, y.step() - 1));
    const projection = ctx.data.isProjection(state.year);
    const countryCodes = state.compareCountry ? ['CHN', state.compareCountry] : ['CHN'];
    const series = countryCodes.map(code => {
      const { male, female } = ctx.data.pyramid(state.year, code);
      const total = ctx.data.total(state.year, code);
      return {
        code, total, color: code === primaryCurveCountry ? ink : comparisonColor,
        rows: ageGroups.map((age, index) => {
          const people = male[index] + female[index];
          return { age, index, male: male[index], female: female[index], people, share: people / total };
        })
      };
    });
    const rows = series[0].rows;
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
      .attr('aria-label', `${state.year} 年中国人口金字塔与各国年龄组人口占比`);
    const labels = svg.select('.py-column-labels');
    labels.selectAll('.py-column-label').data([
      { x: (start + leftZero) / 2, text: '男', anchor: 'middle' },
      { x: (rightZero + axisEnd) / 2, text: '女', anchor: 'middle' },
      { x: lineZero, text: '年龄组人口占比', anchor: 'start' }
    ]).join('text').attr('class', 'py-column-label').attr('x', d => d.x).attr('y', 21).attr('fill', ink)
      .attr('text-anchor', d => d.anchor).attr('font-size', 11).text(d => d.text);
    const badge = labels.selectAll('.py-projection-badge').data(projection ? [state.year] : []).join('g')
      .attr('class', 'py-projection-badge').attr('transform', `translate(${lineEnd + 4},8)`);
    badge.selectAll('rect').data(d => [d]).join('rect')
      .attr('width', 35).attr('height', 18).attr('rx', 4).attr('fill', '#f6e6d7');
    badge.selectAll('text').data(d => [d]).join('text')
      .attr('x', 17.5).attr('y', 12.5).attr('text-anchor', 'middle')
      .attr('font-size', 10).attr('fill', '#78471e').text('预测');

    const guides = plot.select('.py-guides');
    const tickCount = compact ? 2 : 4;
    const showTenThousands = value => count(value / 10_000);
    const showShare = d3.format('.0%');
    guides.selectAll('line.py-grid').data([
      ...scaleMen.ticks(tickCount).map(scaleMen), ...scaleWomen.ticks(tickCount).map(scaleWomen),
      ...scaleShare.ticks(shareTicks).map(scaleShare)
    ]).join('line').attr('class', 'py-grid').attr('x1', d => d).attr('x2', d => d)
      .attr('y1', top - 4).attr('y2', bottom).attr('stroke', '#e5ece7');
    guides.selectAll('line.py-zero').data([leftZero, rightZero, lineZero]).join('line')
      .attr('class', 'py-zero').attr('x1', d => d).attr('x2', d => d)
      .attr('y1', top - 4).attr('y2', bottom).attr('stroke', '#9aacaa');

    plot.select('.py-focus').selectAll('rect').data(active ? [active] : []).join('rect')
      .attr('x', onPyramid ? start : lineZero)
      .attr('width', onPyramid ? axisEnd - start : lineEnd - lineZero)
      .attr('y', d => d.top).attr('height', d => d.bottom - d.top)
      .attr('clip-path', onPyramid ? null : 'url(#py-age-area)')
      .attr('fill', '#183b37').attr('opacity', 0.07);
    const bars = plot.select('.py-bars');
    for (const [sex, scale, zero] of [['male', scaleMen, leftZero], ['female', scaleWomen, rightZero]]) {
      const left = sex === 'male';
      bars.selectAll(`.py-bar-${sex}`).data(rows, d => d.age).join('rect')
        .attr('class', `py-bar py-bar-${sex}`).attr('data-age', d => d.age).attr('data-value', d => d[sex])
        .attr('x', d => left ? scale(d[sex]) : zero).attr('y', d => y(d.age))
        .attr('width', d => Math.abs(scale(d[sex]) - zero)).attr('height', y.bandwidth())
        .attr('fill', d => colorFor(d.index)).attr('fill-opacity', projection ? 0.56 : 0.88)
        .attr('stroke', d => d.age === activeRow?.id ? ink : 'none')
        .attr('stroke-width', d => d.age === activeRow?.id ? 1.3 : 0);
    }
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
    plot.select('.py-fills').selectAll('path').data([silhouette]).join('path')
      .attr('data-country', primaryCurveCountry)
      .attr('d', d => d).attr('fill', 'url(#py-age-fill)').attr('fill-opacity', 0.28);
    plot.select('.py-lines').selectAll('path').data(curves, d => d.code).join('path')
      .attr('class', d => `py-total-line ${d.code === 'CHN' ? 'py-china-line' : 'py-compare-line'}`)
      .attr('data-country', d => d.code).attr('fill', 'none').attr('stroke', d => d.color)
      .attr('stroke-width', 2).attr('stroke-dasharray', d => d.code === primaryCurveCountry ? null : '5 4')
      .attr('d', d => d.path);
    drawCountryLabels(series, scaleShare, center);
    plot.select('.py-labels').selectAll('text').data(rows, d => d.age).join('text')
      .attr('x', (leftZero + rightZero) / 2).attr('y', d => center(d.age))
      .attr('text-anchor', 'middle').attr('dominant-baseline', 'middle').attr('font-size', ageFontSize)
      .attr('fill', ink).attr('font-weight', d => d.age === activeRow?.id ? 700 : 400).text(d => d.age);
    const axes = plot.select('.py-axes');
    axes.selectChildren('g').data([scaleMen, scaleWomen, scaleShare]).join('g')
      .attr('transform', `translate(0,${bottom})`).each(function (scale, index) {
        d3.select(this).call(d3.axisBottom(scale)
          .ticks(index === 2 ? shareTicks : tickCount)
          .tickFormat(index === 2 ? showShare : showTenThousands).tickSizeOuter(0))
          .attr('color', '#506762').attr('font-family', 'inherit').attr('font-size', narrow ? 8 : 10);
      });
    axes.selectAll('.py-axis-unit').data([axisEnd]).join('text').attr('class', 'py-axis-unit')
      .attr('x', d => d).attr('y', bottom + 31).attr('text-anchor', 'end')
      .attr('fill', '#506762').attr('font-size', 10).text('（万人）');

    const sides = [
      { side: 'pyramid', from: start, to: lineZero, regions: pyramidRegions },
      { side: 'share', from: lineZero, to: lineEnd, regions: shareRegions }
    ];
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
      .attr('font-size', 11).attr('font-weight', 700).attr('fill', d => d.color)
      .attr('stroke', '#fff').attr('stroke-width', 3).attr('paint-order', 'stroke').text(d => countries[d.code]);
  }

  Viz.charts.pyramid = { init, render, resize() { if (state) render(state); } };
})(window, window.d3);
