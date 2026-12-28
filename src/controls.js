(function () {
  "use strict";

  window.Viz = window.Viz || {};
  const { min: firstYear, max: lastYear } = window.Viz.state.yearRange;
  const millisecondsPerYear = 80;
  const fraction = year => (year - firstYear) / (lastYear - firstYear);

  let timer = null;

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
    return state.playbackRange ?? [firstYear, lastYear];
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
    }, millisecondsPerYear / current.playbackSpeed);
  }

  function initSettings(projectionFrom) {
    const settings = document.getElementById("year-settings");
    const trigger = document.getElementById("settings-button");
    const form = document.getElementById("year-settings-form");
    const yearInput = form.elements.namedItem("year");
    const startInput = form.elements.namedItem("start");
    const endInput = form.elements.namedItem("end");
    const speed = form.elements.namedItem("speed");

    const slider = document.getElementById("settings-slider");
    const startSlider = document.getElementById("settings-start-slider");
    const endSlider = document.getElementById("settings-end-slider");
    const intervalTrack = settings.querySelector(".interval-track");
    const previous = document.getElementById("settings-prev");
    const next = document.getElementById("settings-next");
    const fullRange = document.getElementById("settings-full");
    const yearError = document.getElementById("year-error");
    const rangeError = document.getElementById("range-error");
    const fields = [yearInput, startInput, endInput];
    for (const input of [...fields, slider, startSlider, endSlider]) {
      input.min = String(firstYear);
      input.max = String(lastYear);
    }
    const ticks = settings.querySelector(".settings-ticks");
    for (let i = 0; i <= 4; i++) {
      const tick = document.createElement("span");
      tick.textContent = Math.round(firstYear + (lastYear - firstYear) * i / 4);
      ticks.append(tick);
    }

    function showError(node, message) {
      node.hidden = !message;
      if (node.textContent !== message) node.textContent = message;
    }

    function syncSlider(handle, year) {
      handle.value = year;
      handle.classList.toggle("is-projection", year >= projectionFrom);
      handle.setAttribute("aria-valuetext", year + " 年");
    }

    // 只有有效的手输年份才更新滑块，未完成的输入留在面板内。
    function refresh(submitting = false) {
      const year = yearInput.valueAsNumber;
      const start = startInput.valueAsNumber;
      const end = endInput.valueAsNumber;
      if (yearInput.validity.valid) {
        syncSlider(slider, year);
        slider.parentElement.style.setProperty("--to", fraction(year) * 100 + "%");
      }
      previous.disabled = !yearInput.validity.valid || year === firstYear;
      next.disabled = !yearInput.validity.valid || year === lastYear;
      fullRange.disabled = start === firstYear && end === lastYear;

      endInput.setCustomValidity("");
      const inverted = startInput.validity.valid && endInput.validity.valid && start > end;
      if (inverted) endInput.setCustomValidity("终止年份不能早于起始年份");
      if (startInput.validity.valid && endInput.validity.valid) {
        syncSlider(startSlider, start);
        syncSlider(endSlider, end);
        intervalTrack.style.setProperty("--from", fraction(start) * 100 + "%");
        intervalTrack.style.setProperty("--to", fraction(end) * 100 + "%");
        intervalTrack.style.setProperty("--midpoint", fraction((start + end) / 2));
      }
      for (const field of fields) {
        const complete = field.value.length >= 4 || field.validity.customError;
        const show = submitting || complete || field.getAttribute("aria-invalid") === "true";
        field.setAttribute("aria-invalid", String(show && !field.validity.valid));
      }
      const hint = `请输入 ${firstYear} 至 ${lastYear} 之间的整数年份`;
      showError(yearError, yearInput.getAttribute("aria-invalid") === "true" ? hint : "");
      const badRange = [startInput, endInput].some(field => field.getAttribute("aria-invalid") === "true");
      showError(rangeError, inverted ? endInput.validationMessage : badRange ? hint : "");
    }

    function setYear(year) {
      yearInput.value = year;
      refresh();
    }

    previous.addEventListener("click", () => setYear(yearInput.valueAsNumber - 1));
    next.addEventListener("click", () => setYear(yearInput.valueAsNumber + 1));
    slider.addEventListener("input", () => setYear(slider.value));
    startSlider.addEventListener("input", () => {
      startInput.value = Math.min(startSlider.valueAsNumber, endSlider.valueAsNumber);
      endInput.value = endSlider.value;
      refresh();
    });
    endSlider.addEventListener("input", () => {
      startInput.value = startSlider.value;
      endInput.value = Math.max(startSlider.valueAsNumber, endSlider.valueAsNumber);
      refresh();
    });
    fullRange.addEventListener("click", () => {
      startInput.value = firstYear;
      endInput.value = lastYear;
      refresh();
    });
    for (const field of fields) field.addEventListener("input", () => refresh());

    function positionSettings() {
      const top = trigger.closest(".system-bar").getBoundingClientRect().bottom + 6;
      settings.style.setProperty("--settings-top", top + window.scrollY + "px");
      settings.style.setProperty("--settings-viewport-top", top + "px");
    }

    settings.addEventListener("beforetoggle", function (event) {
      if (event.newState !== "open") return;
      positionSettings();
      pause();
      const state = window.Viz.state.get();
      const [startYear, endYear] = playbackRange(state);
      yearInput.value = state.year;
      startInput.value = startYear;
      endInput.value = endYear;
      speed.value = String(state.playbackSpeed);
      refresh();
    });
    window.addEventListener("resize", () => {
      if (settings.matches(":popover-open")) positionSettings();
    });

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      refresh(true);
      const invalid = fields.find(field => !field.validity.valid);
      if (invalid) {
        invalid.focus();
        return;
      }

      const newStart = startInput.valueAsNumber;
      const newEnd = endInput.valueAsNumber;
      const [currentStart, currentEnd] = playbackRange(window.Viz.state.get());
      const patch = { year: yearInput.valueAsNumber, playbackSpeed: Number(speed.value) };
      if (newStart !== currentStart || newEnd !== currentEnd) {
        patch.playbackRange = [newStart, newEnd];
      }
      window.Viz.state.update(patch, "settings");
      settings.hidePopover();
    });
  }

  function init() {
    const range = document.getElementById("year-range");
    const controlYear = document.getElementById("control-year");
    const playButton = document.getElementById("play-button");
    const clearComparison = document.getElementById("clear-comparison");
    const { projectionFrom, countries } = window.Viz.data.meta();
    range.min = firstYear;
    range.max = lastYear;
    document.documentElement.style.setProperty("--projection-position", fraction(projectionFrom) * 100 + "%");
    range.addEventListener("input", () => {
      pause();
      window.Viz.state.emit("year", range.valueAsNumber);
    });
    playButton.addEventListener("click", () => {
      if (window.Viz.state.get().playing) pause();
      else start();
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) pause();
    });
    clearComparison.addEventListener("click", () => window.Viz.state.emit("country", null));
    initSettings(projectionFrom);

    window.Viz.state.subscribe(({ year, playing, compareCountry }) => {
      if (range.valueAsNumber !== year) range.value = year;
      if (controlYear.textContent !== String(year)) controlYear.textContent = year;
      range.setAttribute("aria-valuetext", year + (year >= projectionFrom ? " 年，预测" : " 年，历史估算"));
      playButton.setAttribute("aria-pressed", String(playing));
      playButton.setAttribute("aria-label", playing ? "暂停人口年份动画" : "播放人口年份动画");
      clearComparison.hidden = !compareCountry;
      if (compareCountry) {
        const country = countries.find(item => item.code === compareCountry);
        clearComparison.textContent = "中国  /  " + country.name + "  ×";
      }
    });
  }

  window.Viz.controls = { init, pause };
})();
