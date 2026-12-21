(function (window, d3) {
  'use strict';

  const Viz = window.Viz = window.Viz || {};
  const { move } = Viz.chartTheme;
  const ink = '#193a40';
  const positive = '#16877a', negative = '#d3543c';
  const rateColor = n => n === 0 ? '#607578' : n > 0 ? positive : negative;
  const metrics = [
    { key: 'birth', label: '出生率' },
    { key: 'death', label: '死亡率' },
    { key: 'natural', label: '自然增长率' }
  ];

  function format(value) {
    if (!Number.isFinite(value)) return '—';
    return d3.format(Math.abs(value * 100 - Math.round(value * 100)) < 1e-6 ? '.2f' : '.3f')(value) + '‰';
  }

  // 三项均取自同一来源、同一年。人口结构和出生死亡率的预测起点不同。
  function readSeries(data, country, lastYear) {
    const rates = data.rates(country.code);
    const rows = rates.yearsRates.map((year, i) => ({
      year, birth: rates.birth[i], death: rates.death[i], natural: rates.natural[i]
    }));
    for (const row of data.rateProjection(country.code)) {
      if (row.year <= lastYear) rows.push({ ...row, projected: true });
    }
    const valid = rows.filter(row => row.year <= lastYear && metrics.every(m => Number.isFinite(row[m.key])));
    return { ...country, rows: valid, byYear: new Map(valid.map(row => [row.year, row])) };
  }

  Viz.createVitalRates = function (ctx, svg, tooltip, onSelectYear) {
    const series = ctx.data.meta().countries.map(country => readSeries(ctx.data, country, ctx.yearRange.max));
    const china = series.find(d => d.code === 'CHN');
    const first = china.rows[0].year, last = china.rows.at(-1).year;
    const forecast = china.rows.find(row => row.projected)?.year;
    const maximum = 5 * Math.ceil(d3.max(series, d => d3.max(d.rows, r => Math.max(r.birth, r.death))) / 5);
    const turn = Math.PI * 2;
    const gap = Math.PI / 7;
    const angle = d3.scaleLinear([first, last], [gap, turn - gap]).clamp(true);
    const step = angle(first + 1) - angle(first);
    const birth = '#086b73', death = '#b45129';
    const rotation = year => 'rotate(' + angle(year) * 360 / turn + ')';
    const point = (year, r) => [Math.sin(angle(year)) * r, -Math.cos(angle(year)) * r];
    const arc = (a, b, inner, outer) => d3.arc()({
      startAngle: angle(a) - step / 2, endAngle: angle(b) + step / 2,
      innerRadius: inner, outerRadius: outer
    });
    let width, height, state, visible, root, panels;

    function textAt(parent, x, y, text, anchor = 'start') {
      return parent.append('text').attr('x', x).attr('y', y).attr('dy', '.34em')
        .attr('text-anchor', anchor).text(text);
    }

    // 在出生率和死亡率交叉的位置分段，填色只覆盖两条曲线之间的区域。
    function splitGaps(rows) {
      const runs = [];
      let run;
      for (const row of rows) {
        const prev = run?.rows.at(-1);
        const growing = row.birth >= row.death;
        if (!prev || row.year !== prev.year + 1) {
          run = { growing, rows: [] };
          runs.push(run);
        } else if (growing !== run.growing) {
          const a = prev.birth - prev.death, b = row.birth - row.death;
          const t = a / (a - b);
          const rate = prev.birth + (row.birth - prev.birth) * t;
          const cross = { year: prev.year + t, birth: rate, death: rate };
          run.rows.push(cross);
          run = { growing, rows: [cross] };
          runs.push(run);
        }
        run.rows.push(row);
      }
      return runs;
    }

    function drawRing(country, cx, cy, outer) {
      const inner = Math.max(21, outer * .39);
      const radial = d3.scaleLinear([0, maximum], [inner, outer]);
      const tiny = outer < 58;
      const ring = root.append('g').attr('class', 'vital-series').attr('data-country', country.code)
        .attr('transform', 'translate(' + cx + ',' + cy + ')');
      ring.append('path').attr('d', arc(first, last, inner, outer)).attr('fill', '#f4f8f8');
      ring.append('path').attr('d', arc(forecast, last, inner, outer))
        .attr('class', 'ring-forecast').attr('fill', '#fbf0e4');
      const grid = ring.append('g');
      for (const value of [0, 10, 20, 30, 40]) {
        const r = radial(value);
        grid.append('path').attr('d', d3.arc()({
          startAngle: angle(first), endAngle: angle(last), innerRadius: r, outerRadius: r
        })).attr('fill', 'none').attr('stroke', value ? '#d6e2e3' : '#bdcfd2')
          .attr('stroke-width', .7);
        if (value && value % 20 === 0 && !tiny) {
          textAt(grid, 0, -r, value + '‰', 'middle').attr('font-size', outer < 78 ? 8 : 9);
        }
      }
      const labelEvery = tiny ? 30 : outer >= 76 ? 10 : 15;
      for (const year of d3.range(first, last + 1, labelEvery)) {
        const [x, y] = point(year, outer + (tiny ? 10 : 12));
        const offset = Math.sin(angle(year)) * (tiny ? 5 : 6);
        textAt(grid, x + offset, y, year, 'middle').attr('class', 'vital-tick')
          .attr('font-size', tiny ? 9 : outer < 76 ? 10 : outer < 100 ? 11 : 12).attr('fill', year >= forecast ? '#9d5c27' : '#526c73')
          .style('cursor', 'pointer').on('click', () => onSelectYear(year));
      }
      if (visible.length > 1) {
        textAt(grid, 0, -outer - 7, country.name, 'middle').attr('font-size', tiny ? 10 : 11)
          .attr('font-weight', 650).attr('fill', ink);
      }
      // 年份刻度沿圆周顺时针排列。留白处将 2050 年与 1960 年隔开。
      const ticks = ring.append('g').selectAll('g').data(country.rows).join('g')
        .attr('class', d => 'vital-year' + (d.projected ? ' projected' : ''))
        .attr('data-rate-year', d => d.year).attr('transform', d => rotation(d.year));
      ticks.append('line').attr('y1', -outer - 1).attr('y2', d => -outer - (d.year % 5 ? 3 : 5))
        .attr('stroke', d => rateColor(d.natural)).attr('stroke-width', d => d.year % 5 ? 1 : 1.8);
      const area = d3.areaRadial().angle(d => angle(d.year))
        .innerRadius(d => radial(d.death)).outerRadius(d => radial(d.birth));
      const segments = [country.rows.filter(d => !d.projected), country.rows.filter(d => d.year >= forecast - 1)];
      for (const [index, rows] of segments.entries()) {
        const group = ring.append('g').attr('class', index ? 'ring-projection' : 'ring-history');
        group.selectAll('.ring-gap').data(splitGaps(rows)).join('path')
          .attr('class', d => 'ring-gap ' + (d.growing ? 'increase' : 'decrease'))
          .attr('d', d => area(d.rows)).attr('fill', d => d.growing ? positive : negative)
          .attr('fill-opacity', index ? .48 : .6);
        for (const [key, color] of [['birth', birth], ['death', death]]) {
          const line = d3.lineRadial().angle(d => angle(d.year)).radius(d => radial(d[key]));
          group.append('path').datum(rows).attr('class', 'ring-line ' + key + '-line')
            .attr('d', line).attr('stroke', color).attr('fill', 'none').attr('stroke-width', tiny ? 1.3 : 1.7)
            .attr('stroke-linejoin', 'round').attr('stroke-dasharray', index ? '3 1.6' : null);
        }
      }
      const center = ring.append('g').attr('text-anchor', 'middle');
      const spacing = Math.min(14, inner * .33);
      const date = textAt(center, 0, -spacing, '', 'middle').attr('class', 'ring-date')
        .attr('font-size', Math.min(24, inner * .51)).attr('fill', ink);
      const value = textAt(center, 0, spacing, '', 'middle').attr('class', 'ring-value');
      const hand = ring.append('g').attr('class', 'vital-current');
      hand.append('line').attr('y1', -inner + 1).attr('y2', -outer - 5).attr('stroke', ink).attr('stroke-width', 1.35);
      hand.append('path').attr('d', 'M-3,' + (-outer - 6) + 'h6l-3,5Z').attr('fill', ink);
      for (const [key, color] of [['birth', birth], ['death', death]]) {
        hand.append('circle').attr('class', key + '-dot').attr('r', tiny ? 2.3 : 3)
          .attr('stroke', key === 'birth' ? 'white' : color).attr('stroke-width', 1.2)
          .attr('fill', key === 'birth' ? color : 'white');
      }
      const guide = ring.append('line').attr('y1', -inner).attr('y2', -outer - 4)
        .attr('stroke', ink).attr('stroke-dasharray', '2 2').attr('visibility', 'hidden');
      const panel = { country, cx, cy, radial, inner, outer, ring, date, value, hand, guide };
      bindRing(panel);
      return panel;
    }

    function hide() {
      panels.forEach(p => p.guide.attr('visibility', 'hidden'));
      tooltip.hide();
    }

    function showYear(year, x, y) {
      const rows = [];
      for (const panel of panels) {
        const { country, guide } = panel;
        const row = country.byYear.get(year);
        guide.attr('visibility', 'visible').attr('transform', rotation(year));
        if (!row) continue;
        for (const { key, label } of metrics) {
          rows.push({ label: country.name + ' · ' + label, value: format(row[key]),
            color: key === 'natural' ? rateColor(row.natural) : key === 'birth' ? birth : death });
        }
      }
      const offset = svg.node().getBoundingClientRect().top - svg.node().closest('.chart-host').getBoundingClientRect().top;
      tooltip.show(year + ' 年' + (year >= forecast ? ' · 联合国预测' : ''), rows, x, offset + y - 70 - rows.length * 23);
    }

    function bindRing(panel) {
      const { ring, inner, outer, cx, cy } = panel;
      const control = ring.append('g').attr('class', 'vital-year-control').attr('tabindex', 0)
        .attr('role', 'slider').attr('aria-valuemin', first).attr('aria-valuemax', last)
        .attr('aria-label', panel.country.name + '出生与死亡年轮。点击或用左右键切换年份。');
      panel.control = control;
      control.append('path').attr('class', 'overlay').attr('fill', 'transparent')
        .attr('d', arc(first, last, inner - 2, outer + 9));

      let press = null;
      function yearAt(event) {
        const [px, py] = d3.pointer(event, ring.node());
        const radians = (Math.atan2(px, -py) + turn) % turn;
        return Math.round(angle.invert(radians));
      }
      function moved(event) {
        return Math.hypot(event.clientX - press.x, event.clientY - press.y) > 6;
      }
      control.on('pointerdown', event => {
        if (event.button !== 0 || !event.isPrimary) return;
        hide();
        press = { id: event.pointerId, x: event.clientX, y: event.clientY };
      }).on('pointermove', event => {
        if (press?.id === event.pointerId && moved(event)) press = null;
        if (event.pointerType !== 'touch' && !event.buttons) {
          showYear(yearAt(event), cx, cy - outer);
        }
      }).on('pointerup', event => {
        if (press?.id !== event.pointerId) return;
        const tapped = !moved(event);
        press = null;
        if (tapped) onSelectYear(yearAt(event));
      }).on('pointercancel pointerleave blur', () => {
        press = null;
        hide();
      }).on('keydown', event => {
        if (event.key === 'Escape') {
          hide();
          return;
        }
        const year = { ArrowLeft: state.year - 1, ArrowRight: state.year + 1, Home: first,
          End: last, Enter: state.year, ' ': state.year }[event.key];
        if (year === undefined) return;
        event.preventDefault();
        onSelectYear(Math.max(first, Math.min(last, year)));
      });
    }

    function drawReadings(x, y, w, h) {
      const table = root.append('g').attr('transform', 'translate(' + x + ',' + y + ')');
      const font = w < 180 ? 11 : w < 245 ? 12 : 14;
      const dual = panels.length === 2;
      const columnWidth = (w - (dual ? 63 : 54)) / panels.length;
      const right = i => w - (panels.length - 1 - i) * columnWidth;
      const rowHeight = h / (dual ? 4 : 3);
      for (const [i, panel] of panels.entries()) {
        const header = table.append('g').attr('class', 'vital-reading').attr('data-country', panel.country.code);
        if (dual) textAt(header, right(i), rowHeight / 2, panel.country.name, 'end')
          .attr('fill', ink).attr('font-size', font).attr('font-weight', 650);
        panel.values = metrics.map(({ key, label }, j) => {
          const py = rowHeight * (j + (dual ? 1.5 : .5));
          if (i === 0) {
            if (j < 2) header.append('line').attr('x2', 12).attr('y1', py).attr('y2', py)
              .attr('stroke', j ? death : birth).attr('stroke-width', 2.6).attr('stroke-linecap', 'round');
            textAt(header, j < 2 ? 17 : 0, py, w < 175 && j === 2 ? '自然增长' : label).attr('font-size', font);
          }
          return textAt(header, right(i), py, '', 'end').attr('class', 'vital-number ' + key)
            .attr('font-size', Math.min(dual ? 18 : 25, rowHeight * .74, columnWidth / 5.2));
        });
      }
    }

    function drawCompactReadings(width, height) {
      const band = root.append('g').attr('font-size', 10.5);
      const col = (width - 32) / 3;
      metrics.forEach(({ label }, j) => {
        const x = 32 + (j + .5) * col;
        textAt(band, x, height - 43, label, 'middle').attr('fill', [birth, death, ink][j]);
      });
      panels.forEach((panel, i) => {
        const y = height - 26 + 16 * i;
        textAt(band, 1, y, panel.country.name).attr('fill', ink);
        panel.values = metrics.map(({ key }, j) =>
          textAt(band, 32 + (j + .5) * col, y, '', 'middle').attr('class', 'vital-number ' + key));
      });
    }

    // 在宽屏上用引线标出中国历史数据的两个转折点。
    function annotate(panel, row, title, key, side, room) {
      if (!row) return;
      const { outer, ring } = panel;
      const [px, py] = point(row.year, outer + 6);
      const tx = (outer + Math.min(36, room - 84)) * side;
      const anchor = side === 1 ? 'start' : 'end';
      const tag = ring.append('g').attr('class', 'ring-annotation').attr('font-size', 11)
        .on('click', () => onSelectYear(row.year));
      tag.append('path').attr('d', 'M' + px + ',' + py + 'H' + (tx - 5 * side))
        .attr('fill', 'none').attr('stroke', '#90a6a6');
      textAt(tag, tx, py - 8, title, anchor);
      textAt(tag, tx, py + 9, row.year + ' ' + format(row[key]), anchor)
        .attr('font-weight', 650).attr('fill', key === 'birth' ? birth : death);
    }

    function build() {
      svg.attr('viewBox', '0 0 ' + width + ' ' + height);
      const dual = visible.length > 1;
      const compact = dual && width < 535;
      const small = width < 500;
      const labelWidth = compact ? 0 : Math.max(dual ? 198 : 124, width * (small ? .42 : .35));
      const slot = (width - labelWidth) / visible.length;
      const cy = compact ? height / 2 - 13 : height / 2;
      const notes = !dual && width >= 640;
      const margin = notes ? 96 : 32;
      const outer = Math.min((height - (compact ? 108 : 39)) / 2, slot / 2 - margin);
      root?.remove();
      root = svg.append('g').attr('class', 'vital-rates').attr('role', 'group')
        .attr('aria-label', '出生与死亡年轮，顺时针为 1960 至 2050 年，离圆心越远表示千分率越高');
      root.append('line').attr('x2', width).attr('y1', .5).attr('y2', .5).attr('stroke', '#d8e1e2');
      panels = visible.map((country, i) => drawRing(country, labelWidth + slot * (i + .5), cy, outer));
      const titleY = compact ? 15 : small ? 17 : Math.min(24, Math.max(17, height * .075));
      textAt(root, 0, titleY, '出生与死亡年轮').attr('class', 'vital-year-heading')
        .attr('fill', ink).attr('font-size', compact ? 12 : small ? 14 : Math.min(18, Math.max(16, width * .023)))
        .attr('font-weight', 700);
      if (compact) {
        drawCompactReadings(width, height);
      } else {
        const w = labelWidth - (small ? 4 : 11);
        const top = titleY + 17;
        drawReadings(1, top, w - 1, height - 30 - top);
      }
      if (notes) {
        const history = china.rows.filter(d => !d.projected);
        const peak = d3.greatest(history, d => d.birth);
        const decline = history.findLast((d, i) => i && d.natural < 0 && history[i - 1].natural >= 0);
        annotate(panels[0], peak, '出生率峰值', 'birth', 1, slot / 2 - outer);
        annotate(panels[0], decline, '自然增长转负', 'natural', -1, slot / 2 - outer);
      }
    }

    function render(nextState, animate) {
      const box = svg.node().getBoundingClientRect();
      const rebuild = width !== box.width || height !== box.height || state?.compareCountry !== nextState.compareCountry;
      width = box.width;
      height = box.height;
      state = nextState;
      if (rebuild) {
        visible = [china, series.find(d => d.code === state.compareCountry)].filter(Boolean);
        tooltip.hide();
        build();
      }
      const year = state.year;
      for (const panel of panels) {
        const { country, hand, date, value, radial, values, control, inner } = panel;
        const row = country.byYear.get(year);
        const natural = format(row?.natural);
        const signColor = row ? rateColor(row.natural) : ink;
        date.text(year);
        value.text(natural).attr('fill', signColor)
          .attr('font-size', Math.min(16, inner * .46, inner * 1.72 / (natural.length * .6)));
        values.forEach((el, i) => el.text(format(row?.[metrics[i].key])).attr('fill', i === 2 ? signColor : ink));
        control.attr('aria-valuenow', Math.max(first, year))
          .attr('aria-valuetext', row ? year + ' 年，自然增长率 ' + natural : year + ' 年暂无数据');
        hand.attr('visibility', row ? 'visible' : 'hidden');
        if (!row) continue;
        move(hand, state, animate).attr('transform', rotation(year));
        for (const key of ['birth', 'death']) {
          move(hand.select('.' + key + '-dot'), state, animate).attr('cy', -radial(row[key]));
        }
      }
    }

    return { render };
  };
})(window, window.d3);
