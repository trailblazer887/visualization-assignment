(function () {
  "use strict";

  window.Viz = window.Viz || {};

  const COUNTRY_NAMES = {
    CHN: "中国",
    JPN: "日本",
    KOR: "韩国",
    USA: "美国",
    IND: "印度"
  };

  const chartInstances = [];
  let latestState = window.Viz.state ? window.Viz.state.get() : null;
  let frameRequested = false;

  function formatPopulation(value) {
    if (!Number.isFinite(value)) return "—";
    if (Math.abs(value) >= 100000000) return (value / 100000000).toFixed(2) + " 亿";
    if (Math.abs(value) >= 10000) return (value / 10000).toFixed(1) + " 万";
    return Math.round(value).toLocaleString("zh-CN");
  }

  function formatRate(value) {
    return Number.isFinite(value) ? value.toFixed(2) + "‰" : "—";
  }

  function formatShare(value) {
    return Number.isFinite(value) ? (value * 100).toFixed(1) + "%" : "—";
  }

  function ratesValue(rates, year) {
    const index = rates.yearsRates.indexOf(year);
    if (index < 0) return { birth: null, death: null, natural: null };
    return {
      birth: rates.birth[index],
      death: rates.death[index],
      natural: rates.natural[index]
    };
  }

  function populationValue(rates, year) {
    const index = rates.yearsPop.indexOf(year);
    return index < 0 ? null : rates.pop[index];
  }

  function setText(id, text) {
    const node = document.getElementById(id);
    if (node) node.textContent = text;
  }

  function updateKpis(state) {
    const data = window.Viz.data;
    if (!data || !document.getElementById("kpi-pop")) return;

    const rates = data.rates("CHN");
    const rateValues = ratesValue(rates, state.year);
    const population = populationValue(rates, state.year);
    const oldShare = state.year >= 1950 && state.year <= 2100 ? data.share(state.year, 65) : null;
    const youngShare = state.year >= 1950 && state.year <= 2100
      ? Math.max(0, data.share(state.year, 0) - data.share(state.year, 15))
      : null;
    const projection = data.isProjection(state.year);
    const projectionText = projection ? "WPP 预测" : "WPP 估算";

    setText("kpi-pop", formatPopulation(population));
    setText("kpi-pop-meta", population === null ? "世行未覆盖该年份" : "世行 · " + state.year);
    setText("kpi-old", formatShare(oldShare));
    setText("kpi-old-meta", projectionText);
    setText("kpi-young", formatShare(youngShare));
    setText("kpi-young-meta", projectionText);
    setText("kpi-birth", formatRate(rateValues.birth));
    setText("kpi-birth-meta", rateValues.birth === null ? "世行未覆盖该年份" : "世行 · " + state.year);
    setText("kpi-death", formatRate(rateValues.death));
    setText("kpi-death-meta", rateValues.death === null ? "世行未覆盖该年份" : "世行 · " + state.year);

    const compareCard = document.getElementById("compare-kpi-card");
    if (compareCard && state.compareCountry) {
      const series = data.compare(state.compareCountry, 65);
      const index = series.years.indexOf(state.year);
      const value = index >= 0 ? series.values[index] : null;
      compareCard.hidden = false;
      setText("compare-kpi-label", (COUNTRY_NAMES[state.compareCountry] || state.compareCountry) + " · 65 岁及以上");
      setText("compare-kpi-value", formatShare(value));
      setText("compare-kpi-meta", projection ? "WPP 预测 · " + state.year : "WPP 估算 · " + state.year);
    } else if (compareCard) {
      compareCard.hidden = true;
    }

    const heroStatus = document.getElementById("hero-status-text");
    if (heroStatus) {
      heroStatus.textContent = (projection ? "预测窗口" : "估算年份") + " · WPP 中国总人口 " + formatPopulation(data.total(state.year, "CHN"));
    }
    const compareStatus = document.getElementById("compare-status");
    if (compareStatus) {
      compareStatus.textContent = state.compareCountry
        ? "正在对比 · " + COUNTRY_NAMES[state.compareCountry]
        : "选择国家进行对比";
    }
  }

  function updatePlaceholders(state) {
    document.querySelectorAll("[data-placeholder-year]").forEach(function (node) {
      node.textContent = String(state.year);
    });
    document.querySelectorAll("[data-placeholder-country]").forEach(function (node) {
      node.textContent = state.compareCountry ? COUNTRY_NAMES[state.compareCountry] : "中国";
    });
  }

  function renderAll(state) {
    latestState = state;
    updateKpis(state);
    updatePlaceholders(state);
    chartInstances.forEach(function (entry) {
      try {
        entry.chart.render(state);
      } catch (error) {
        showChartError(entry.id, error);
      }
    });
  }

  function scheduleRender(state) {
    latestState = state;
    if (frameRequested) return;
    frameRequested = true;
    window.requestAnimationFrame(function () {
      frameRequested = false;
      renderAll(latestState);
    });
  }

  function showChartError(id, error) {
    const host = document.getElementById(id);
    if (!host || host.querySelector(".load-error")) return;
    host.innerHTML = '<div class="load-error">图表加载失败<br>' + String(error && error.message ? error.message : error) + "</div>";
    console.error(id, error);
  }

  function initChart(name, id) {
    const host = document.getElementById(id);
    const chart = window.Viz.charts && window.Viz.charts[name];
    if (!host || !chart || typeof chart.init !== "function") return;
    try {
      chart.init(host, {
        data: window.Viz.data,
        emit(type, value) {
          if (type === "year" || (type === "country" && value)) window.Viz.controls.pause();
          window.Viz.state.emit(type, value);
        },
        yearRange: window.Viz.state.yearRange
      });
      chartInstances.push({ id: id, chart: chart });
      if (typeof chart.render === "function") chart.render(latestState);
    } catch (error) {
      showChartError(id, error);
    }
  }

  function attachResizeBehaviour() {
    if ("ResizeObserver" in window) {
      const observer = new ResizeObserver(function (entries) {
        entries.forEach(function (entry) {
          const match = chartInstances.find(function (item) {
            return document.getElementById(item.id) === entry.target;
          });
          if (match && typeof match.chart.resize === "function") {
            match.chart.resize();
          }
        });
      });
      chartInstances.forEach(function (entry) {
        const host = document.getElementById(entry.id);
        if (host) observer.observe(host);
      });
    } else {
      window.addEventListener("resize", function () {
        chartInstances.forEach(function (entry) {
          if (typeof entry.chart.resize === "function") entry.chart.resize();
        });
      });
    }
  }

  function boot() {
    if (!window.d3) {
      showChartError("chart-compare", new Error("本地 D3 v7.9.0 未加载"));
      return;
    }
    if (!window.Viz.data) {
      showChartError("chart-compare", new Error("数据访问层未加载"));
      return;
    }

    latestState = window.Viz.state.get();
    updateKpis(latestState);
    updatePlaceholders(latestState);
    window.Viz.controls.init();
    initChart("pyramid", "chart-pyramid");
    initChart("compare", "chart-compare");
    initChart("trend", "chart-trend");
    initChart("ageStructure", "chart-age-structure");
    initChart("growth", "chart-growth");
    window.Viz.state.subscribe(scheduleRender);
    attachResizeBehaviour();
    renderAll(latestState);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
