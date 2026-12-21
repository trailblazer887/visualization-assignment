(function (window, d3) {
  "use strict";

  const Viz = window.Viz = window.Viz || {};
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  Viz.chartTheme = {
    ages: [
      { key: "age0to14", label: "0–14 岁", max: 2, color: "#527fa8" },
      { key: "age15to64", label: "15–64 岁", max: 12, color: "#83aaa9" },
      { key: "age65plus", label: "65 岁及以上", max: 20, color: "#d56a32" }
    ],
    countries: { CHN: "#c95543", JPN: "#3879ba", KOR: "#7861ac", USA: "#b58025", IND: "#25856e" },
    move(selection, state, animate) {
      selection.interrupt("year");
      if (!animate || reducedMotion.matches) return selection;
      return selection.transition("year")
        .duration(state.playing ? 72 / (state.playbackSpeed ?? 1) : 180)
        .ease(state.playing ? d3.easeLinear : d3.easeCubicOut);
    }
  };
})(window, window.d3);
