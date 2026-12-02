(function () {
  "use strict";

  window.Viz = window.Viz || {};

  window.Viz.createChartTooltip = function (host) {
    const card = document.createElement("div");
    card.className = "chart-tooltip";
    card.setAttribute("role", "tooltip");
    card.hidden = true;
    host.appendChild(card);

    function show(title, rows, x, y) {
      const heading = document.createElement("strong");
      heading.textContent = title;
      card.replaceChildren(heading);
      for (const { label, value, color } of rows) {
        const row = document.createElement("div");
        row.className = "tip-row";
        const key = document.createElement("span");
        key.className = "tip-key";
        if (color) {
          const marker = document.createElement("i");
          marker.className = "tip-marker";
          marker.style.backgroundColor = color;
          marker.setAttribute("aria-hidden", "true");
          key.append(marker);
        }
        key.append(label);
        const number = document.createElement("span");
        number.className = "tip-value";
        number.textContent = value ?? "—";
        row.append(key, number);
        card.append(row);
      }
      card.hidden = false;

      const gap = 12;
      const inset = 6;
      const maxLeft = host.clientWidth - card.offsetWidth - inset;
      const maxTop = host.clientHeight - card.offsetHeight - inset;
      const left = x + gap <= maxLeft ? x + gap : x - card.offsetWidth - gap;
      card.style.left = Math.max(inset, Math.min(left, maxLeft)) + "px";
      card.style.top = Math.max(inset, Math.min(y + gap, maxTop)) + "px";
    }

    return {
      show,
      hide() { card.hidden = true; }
    };
  };
})();
