(function () {
  "use strict";

  window.Viz = window.Viz || {};
  const { min: firstYear, max: lastYear } = window.Viz.state.yearRange;

  let timer = null;
  let initialized = false;
  let tracing = false;
  let resumeTrace = null;

  function pause() {
    if (tracing) {
      const { year, cohort } = window.Viz.state.get();
      resumeTrace = cohort && year + 5 <= Math.min(cohort.enterEnd, lastYear) ? { year, cohort } : null;
      tracing = false;
    }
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

  function trackBirth(start) {
    pause();
    const current = window.Viz.state.get();
    const cohort = start && current.cohort?.start !== start ? window.Viz.data.birthCohort(start) : null;
    window.Viz.state.update({
      cohort, compareCountry: null, hoverAge: null,
      year: cohort ? Math.max(current.year, cohort.baseYear) : current.year
    }, "cohort");
  }

  function playCohort() {
    const { cohort } = window.Viz.state.get();
    if (!cohort || tracing) return pause();
    pause();
    tracing = true;
    const end = Math.min(lastYear, cohort.enterEnd);
    const first = resumeTrace?.year ?? cohort.baseYear;
    resumeTrace = null;
    window.Viz.state.update({ year: first, playing: true }, "cohort");
    timer = window.setInterval(() => {
      const year = window.Viz.state.get().year + 5;
      window.Viz.state.emit("year", year);
      if (year + 5 > end) pause();
    }, 850);
  }

  function syncCohort(state) {
    const controls = document.getElementById("cohort-controls");
    if (!controls) return;
    const { cohort, year } = state;
    if (resumeTrace && (resumeTrace.year !== year || resumeTrace.cohort !== cohort)) resumeTrace = null;
    controls.hidden = !cohort;
    document.querySelectorAll("[data-peak]").forEach(button => {
      button.setAttribute("aria-pressed", String(Number(button.dataset.peak) === cohort?.start));
    });
    if (!cohort) return;
    const summary = document.getElementById("cohort-summary");
    const group = window.Viz.data.cohortAt(cohort, year);
    let text = "尚未出生";
    if (group && group.age < 0) text = "陆续出生";
    if (group && group.age >= 0) {
      text = group.age + "–" + (group.age + 4) + " 岁";
      if (group.count != null) {
        const size = group.count >= 1e8 ? (group.count / 1e8).toFixed(2) + " 亿" : Math.round(group.count / 1e4) + " 万";
        text += " · " + size + "人";
      } else text += " · 跨两组";
    }
    summary.textContent = cohort.baseYear + " 年 0–4 岁组 → " + text;
    summary.title = cohort.start + " 年中至 " + cohort.baseYear + " 年中出生，" +
      cohort.enterStart + "–" + cohort.enterEnd + " 年陆续满 65 岁。每隔五年显示对应年龄组人数。";
    document.getElementById("play-cohort").textContent = tracing ? "暂停轨迹" : resumeTrace ? "继续轨迹" : "播放轨迹";
  }

  function syncControls(state) {
    syncCohort(state);
    const growth = document.getElementById("toggle-growth");
    if (growth && growth.getAttribute("aria-pressed") !== String(state.showGrowth)) {
      document.getElementById("chart-age-structure").hidden = state.showGrowth;
      document.getElementById("chart-growth").hidden = !state.showGrowth;
      document.getElementById("age-structure-heading").textContent =
        state.showGrowth ? "65 岁及以上人口增量（万人）" : "中国人口年龄结构";
      growth.textContent = state.showGrowth ? "年龄结构" : "增量分解";
      growth.setAttribute("aria-pressed", String(state.showGrowth));
    }
    const range = document.getElementById("year-range");
    const controlYear = document.getElementById("control-year");
    const controlEra = document.getElementById("control-era");
    const oldShare = document.getElementById("old-share");
    const clearBrush = document.getElementById("clear-brush");
    const clearComparison = document.getElementById("clear-comparison");
    const playButton = document.getElementById("play-button");
    const playLabel = document.getElementById("play-label");
    const playGlyph = playButton ? playButton.querySelector(".play-glyph") : null;

    if (range && Number(range.value) !== state.year) range.value = String(state.year);
    const year = String(state.year);
    if (controlYear && controlYear.textContent !== year) controlYear.textContent = year;
    if (oldShare) {
      const text = (window.Viz.data.share(state.year, 65) * 100).toFixed(1) + "%";
      if (oldShare.textContent !== text) oldShare.textContent = text;
      const forecast = window.Viz.data.isProjection(state.year);
      oldShare.parentElement.classList.toggle("is-projection", forecast);
      range?.setAttribute("aria-valuetext", year + (forecast ? " 年，预测" : " 年，历史估算"));
    }
    if (clearBrush) {
      clearBrush.hidden = !state.brushRange;
      if (state.brushRange) clearBrush.textContent = state.brushRange.join("–") + "  ×";
    }
    if (clearComparison) {
      clearComparison.hidden = !state.compareCountry;
      if (state.compareCountry) {
        const country = window.Viz.data.meta().countries.find(item => item.code === state.compareCountry);
        clearComparison.textContent = "中国  /  " + country.name + "  ×";
      }
    }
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

    const slider = document.getElementById("settings-slider");
    const previous = document.getElementById("settings-prev");
    const next = document.getElementById("settings-next");
    const fullRange = document.getElementById("settings-full");
    const yearError = document.getElementById("year-error");
    const rangeError = document.getElementById("range-error");
    const fields = [yearInput, startInput, endInput];
    for (const input of [...fields, slider]) {
      input.min = String(firstYear);
      input.max = String(lastYear);
    }
    const ticks = dialog.querySelector(".settings-ticks");
    for (let i = 0; i <= 4; i++) {
      const tick = document.createElement("span");
      tick.textContent = Math.round(firstYear + (lastYear - firstYear) * i / 4);
      ticks.append(tick);
    }

    function showError(node, message) {
      node.hidden = !message;
      if (node.textContent !== message) node.textContent = message;
    }

    // 输入框和滑块只编辑弹窗中的值，确认后才更新图表。
    function refresh(submitting = false) {
      const year = yearInput.valueAsNumber;
      const start = startInput.valueAsNumber;
      const end = endInput.valueAsNumber;
      if (yearInput.validity.valid) slider.value = yearInput.value;
      const progress = (slider.valueAsNumber - firstYear) / (lastYear - firstYear);
      slider.style.setProperty("--progress", progress * 100 + "%");
      previous.disabled = !yearInput.validity.valid || year === firstYear;
      next.disabled = !yearInput.validity.valid || year === lastYear;
      fullRange.disabled = start === firstYear && end === lastYear;

      endInput.setCustomValidity("");
      const inverted = startInput.validity.valid && endInput.validity.valid && start > end;
      if (inverted) endInput.setCustomValidity("终止年份不能早于起始年份");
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
    fullRange.addEventListener("click", () => {
      startInput.value = firstYear;
      endInput.value = lastYear;
      refresh();
    });
    for (const field of fields) field.addEventListener("input", () => refresh());

    document.getElementById("settings-button").addEventListener("click", function () {
      pause();
      const state = window.Viz.state.get();
      const [startYear, endYear] = playbackRange(state);
      yearInput.value = state.year;
      startInput.value = startYear;
      endInput.value = endYear;
      refresh();
      dialog.showModal();
    });

    document.getElementById("settings-cancel").addEventListener("click", () => dialog.close());
    document.getElementById("settings-close").addEventListener("click", () => dialog.close());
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

    document.querySelectorAll("[data-peak]").forEach(button => {
      const year = Number(button.dataset.peak);
      button.title = "追踪 " + year + " 年中至 " + (year + 5) + " 年中出生的群体";
      button.setAttribute("aria-label", button.title);
      button.addEventListener("click", () => trackBirth(year));
    });
    document.getElementById("clear-cohort")?.addEventListener("click", () => trackBirth(null));
    document.getElementById("play-cohort")?.addEventListener("click", playCohort);
    document.getElementById("toggle-growth")?.addEventListener("click", () => {
      window.Viz.state.update({ showGrowth: !window.Viz.state.get().showGrowth }, "growth");
    });
    document.getElementById("clear-brush")?.addEventListener("click", () => window.Viz.state.emit("brush", null));
    document.getElementById("clear-comparison")?.addEventListener("click", () => window.Viz.state.emit("country", null));
    initSettings();
    window.Viz.state.subscribe(syncControls);
  }

  window.Viz.controls = { init: init, pause: pause, trackBirth };
})();
