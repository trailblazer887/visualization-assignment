(function () {
  "use strict";

  function update(state) {
    const probe = document.getElementById("state-probe");
    if (probe) probe.textContent = JSON.stringify(state, null, 2);
    const heroYear = document.getElementById("hero-year");
    if (heroYear) heroYear.textContent = String(state.year);
  }

  window.Viz.state.subscribe(update);
})();
