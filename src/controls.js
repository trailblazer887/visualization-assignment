(function () {
  "use strict";

  window.Viz = window.Viz || {};
  const { min: firstYear, max: lastYear } = window.Viz.state.yearRange;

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

  function playbackRange(state) {
    return state.brushRange ?? state.playbackRange ?? [firstYear, lastYear];
  }

  function start() {
    pause();
    const current = window.Viz.state.get();
    const [startYear, endYear] = playbackRange(current);
    if (current.year < startYear || current.year >= endYear) {
      window.Viz.state.emit("year", startYear);
    }
    window.Viz.state.emit("play", true);
    timer = window.setInterval(function () {
      const nextState = window.Viz.state.get();
      const [start, end] = playbackRange(nextState);
      const year = nextState.year < start || nextState.year >= end ? start : nextState.year + 1;
      window.Viz.state.emit("year", year);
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
      const projection = window.Viz.data.isProjection(state.year);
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

  function initSettings() {
    const dialog = document.getElementById("year-settings");
    if (!dialog) return;
    const form = document.getElementById("year-settings-form");
    const yearInput = form.elements.namedItem("year");
    const startInput = form.elements.namedItem("start");
    const endInput = form.elements.namedItem("end");

    for (const input of [yearInput, startInput, endInput]) {
      input.min = String(firstYear);
      input.max = String(lastYear);
    }

    function validateRange() {
      const invalid = startInput.valueAsNumber > endInput.valueAsNumber;
      endInput.setCustomValidity(invalid ? "终止年份不能早于起始年份。" : "");
    }

    document.getElementById("settings-button").addEventListener("click", function () {
      pause();
      const state = window.Viz.state.get();
      const [startYear, endYear] = playbackRange(state);
      yearInput.value = state.year;
      startInput.value = startYear;
      endInput.value = endYear;
      validateRange();
      dialog.showModal();
    });

    document.getElementById("settings-cancel").addEventListener("click", () => dialog.close());
    form.addEventListener("input", validateRange);
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      validateRange();
      if (!form.reportValidity()) return;

      const newStart = startInput.valueAsNumber;
      const newEnd = endInput.valueAsNumber;
      const [currentStart, currentEnd] = playbackRange(window.Viz.state.get());
      const patch = { year: yearInput.valueAsNumber };
      if (newStart !== currentStart || newEnd !== currentEnd) {
        patch.playbackRange = [newStart, newEnd];
        patch.brushRange = null;
      }
      window.Viz.state.update(patch, "settings");
      dialog.close();
    });
  }

  function init() {
    if (initialized) return;
    initialized = true;

    const range = document.getElementById("year-range");
    const playButton = document.getElementById("play-button");

    if (range) {
      range.min = String(firstYear);
      range.max = String(lastYear);
      const projectionFrom = window.Viz.data.meta().projectionFrom;
      const projectionPosition = (projectionFrom - firstYear) / (lastYear - firstYear) * 100;
      range.closest(".range-wrap")?.style.setProperty("--projection-position", projectionPosition + "%");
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

    initSettings();
    window.Viz.state.subscribe(syncControls);
  }

  window.Viz.controls = { init: init, pause: pause };
})();
