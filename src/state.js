(function () {
  "use strict";

  window.Viz = window.Viz || {};

  const subscribers = new Set();
  let state = {
    year: 2023,
    playing: false,
    brushRange: null,
    compareCountry: null,
    compareMetric: "65+",
    hoverAge: null
  };

  const EVENT_FIELD = {
    year: "year",
    brush: "brushRange",
    country: "compareCountry",
    compareMetric: "compareMetric",
    hoverAge: "hoverAge",
    play: "playing"
  };

  function snapshot() {
    return Object.assign({}, state);
  }

  function emit(type, payload) {
    if (!Object.prototype.hasOwnProperty.call(EVENT_FIELD, type)) {
      return;
    }

    const nextValue = type === "year"
      ? Math.max(1950, Math.min(2100, Math.round(Number(payload))))
      : payload;

    if (state[EVENT_FIELD[type]] === nextValue) {
      return;
    }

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
    Object.assign(state, patch);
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
    get: snapshot,
    emit: emit,
    on: subscribe,
    subscribe: subscribe,
    update: update
  };
})();
