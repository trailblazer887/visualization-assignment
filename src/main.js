(function () {
  "use strict";

  const { data, controls, state, charts } = window.Viz;
  const instances = new Map();
  let frameRequested = false;

  function showChartError(host, error) {
    if (host.querySelector(".load-error")) return;
    const message = document.createElement("div");
    message.className = "load-error";
    message.append("图表加载失败", document.createElement("br"), error.message || String(error));
    host.replaceChildren(message);
    console.error(host.id, error);
  }

  function renderAll(current) {
    for (const [host, chart] of instances) {
      try {
        chart.render(current);
      } catch (error) {
        showChartError(host, error);
      }
    }
  }

  function scheduleRender(current, type) {
    if (type === "init") return renderAll(current);
    if (frameRequested) return;
    frameRequested = true;
    window.requestAnimationFrame(() => {
      frameRequested = false;
      renderAll(state.get());
    });
  }

  function boot() {
    if (!window.d3 || !data) {
      const reason = !window.d3 ? "本地 D3 v7.9.0 未加载" : "数据访问层未加载";
      showChartError(document.getElementById("chart-compare"), new Error(reason));
      return;
    }

    controls.init();
    const context = {
      data,
      yearRange: state.yearRange,
      emit(type, value) {
        if (type === "year" || (type === "country" && value)) controls.pause();
        state.emit(type, value);
      }
    };
    const observer = new ResizeObserver(entries => {
      for (const entry of entries) instances.get(entry.target).resize();
    });
    for (const [name, chart] of Object.entries(charts)) {
      const host = document.getElementById("chart-" + name);
      if (!host) continue;
      try {
        chart.init(host, context);
        instances.set(host, chart);
        observer.observe(host);
      } catch (error) {
        showChartError(host, error);
      }
    }
    state.subscribe(scheduleRender);
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
