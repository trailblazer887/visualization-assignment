(function () {
  "use strict";

  window.Viz = window.Viz || {};

  const yearRange = Object.freeze({ min: 1950, max: 2050 });
  const subscribers = new Set();
  let state = {
    year: 2023,
    playing: false,
    playbackRange: null,
    playbackSpeed: 1,
    brushRange: null,
    compareCountry: null,
    cohort: null,
    showGrowth: false,
    hoverAge: null
  };

  const EVENT_FIELD = {
    year: "year",
    brush: "brushRange",
    country: "compareCountry",
    hoverAge: "hoverAge",
    play: "playing"
  };

  function snapshot() {
    return Object.assign({}, state);
  }

  function clampYear(value) {
    const year = Math.round(Number(value));
    return Number.isNaN(year) ? state.year : Math.max(yearRange.min, Math.min(yearRange.max, year));
  }

  function emit(type, payload) {
    if (!Object.prototype.hasOwnProperty.call(EVENT_FIELD, type)) {
      return;
    }

    const nextValue = type === "year" ? clampYear(payload) : payload;

    if (state[EVENT_FIELD[type]] === nextValue) {
      return;
    }

    if (type === "country" && nextValue) state.cohort = null;
    state[EVENT_FIELD[type]] = nextValue;
    const current = snapshot();
    subscribers.forEach(function (listener) {
      listener(current, type, nextValue);
    });
  }

  function subscribe(listener) {
    subscribers.add(listener);
    listener(snapshot(), "init", null);
    return function () {
      subscribers.delete(listener);
    };
  }

  function update(patch, eventType) {
    const previous = snapshot();
    Object.assign(state, patch, { year: clampYear(patch?.year ?? previous.year) });
    const changed = Object.keys(state).some(function (key) {
      return state[key] !== previous[key];
    });
    if (!changed) return;
    const current = snapshot();
    subscribers.forEach(function (listener) {
      listener(current, eventType || "update", current);
    });
  }

  window.Viz.state = {
    yearRange: yearRange,
    get: snapshot,
    emit: emit,
    on: subscribe,
    subscribe: subscribe,
    update: update
  };
})();
