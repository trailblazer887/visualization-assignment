(function () {
  "use strict";

  window.Viz = window.Viz || {};

  let timer = null;
  let initialized = false;

  function pause() {
    if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
    if (window.Viz.state.get().playing) {
      window.Viz.state.emit("play", false);
    }
  }

  function adjacentYear(year, direction, state) {
    let min = 1950;
    let max = 2100;
    if (Array.isArray(state.brushRange) && state.brushRange.length === 2) {
      min = Math.min(Math.ceil(state.brushRange[0]), Math.ceil(state.brushRange[1]));
      max = Math.max(Math.floor(state.brushRange[0]), Math.floor(state.brushRange[1]));
    }
    if (year < min || year > max) {
      return direction > 0 ? min : max;
    }
    if (year >= max) return direction > 0 ? min : max - 1;
    if (year <= min) return direction < 0 ? max : min + 1;
    return year + direction;
  }

  function start() {
    pause();
    const current = window.Viz.state.get();
    if (current.year >= 2100 || (Array.isArray(current.brushRange) && current.year > current.brushRange[1])) {
      window.Viz.state.emit("year", Array.isArray(current.brushRange) ? Math.ceil(current.brushRange[0]) : 1950);
    }
    window.Viz.state.emit("play", true);
    timer = window.setInterval(function () {
      const nextState = window.Viz.state.get();
      window.Viz.state.emit("year", adjacentYear(nextState.year, 1, nextState));
    }, 80);
  }

  function syncControls(state) {
    const range = document.getElementById("year-range");
    const controlYear = document.getElementById("control-year");
    const controlEra = document.getElementById("control-era");
    const playButton = document.getElementById("play-button");
    const playLabel = document.getElementById("play-label");
    const playGlyph = playButton ? playButton.querySelector(".play-glyph") : null;

    if (range && Number(range.value) !== state.year) range.value = String(state.year);
    if (controlYear) controlYear.textContent = String(state.year);
    if (controlEra) {
      const projection = state.year >= 2024;
      controlEra.textContent = projection ? "WPP 预测" : "历史估算";
      controlEra.classList.toggle("is-projection", projection);
    }
    if (playButton) {
      playButton.setAttribute("aria-pressed", String(state.playing));
      playButton.setAttribute("aria-label", state.playing ? "暂停人口年份动画" : "播放人口年份动画");
    }
    if (playLabel) playLabel.textContent = state.playing ? "暂停" : "播放";
    if (playGlyph) playGlyph.textContent = state.playing ? "Ⅱ" : "▶";
    document.querySelectorAll("[data-year]").forEach(function (button) {
      button.classList.toggle("is-current", Number(button.getAttribute("data-year")) === state.year);
    });
  }

  function init() {
    if (initialized) return;
    initialized = true;

    const range = document.getElementById("year-range");
    const playButton = document.getElementById("play-button");

    if (range) {
      range.addEventListener("input", function () {
        pause();
        window.Viz.state.emit("year", Number(range.value));
      });
    }

    if (playButton) {
      playButton.addEventListener("click", function () {
        if (window.Viz.state.get().playing) pause();
        else start();
      });
    }

    document.querySelectorAll("[data-year]").forEach(function (button) {
      button.addEventListener("click", function () {
        pause();
        window.Viz.state.emit("year", Number(button.getAttribute("data-year")));
      });
    });

    document.addEventListener("visibilitychange", function () {
      if (document.hidden) pause();
    });

    window.Viz.state.subscribe(syncControls);
  }

  window.Viz.controls = { init: init, pause: pause };
})();
