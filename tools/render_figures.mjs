import { evaluate, frames, runInBrowser, saveScreenshot, sleep } from "./browser.mjs";

await runInBrowser(async (runtimeErrors) => {
  await evaluate("Viz.state.emit('year', 2023); true");
  await frames();
  const figures = [
    ["#chart-pyramid", "chart-pyramid.png"],
    ["#chart-compare", "chart-compare.png"]
  ];
  for (const [selector, fileName] of figures) {
    const box = await evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      el.scrollIntoView({behavior:'instant', block:'center'});
      const r = el.getBoundingClientRect();
      return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height };
    })()`);
    await sleep(120);
    await saveScreenshot(fileName, { ...box, scale: 1 });
    console.log("[ok] " + fileName);
  }
  if (runtimeErrors.length) throw new Error(runtimeErrors.join("\n"));
});
