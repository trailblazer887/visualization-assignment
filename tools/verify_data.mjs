import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const context = { window: {} };
vm.createContext(context);
vm.runInContext(await readFile(path.join(rootDir, "data", "population.js"), "utf8"), context);
vm.runInContext(await readFile(path.join(rootDir, "src", "data.js"), "utf8"), context);

const raw = context.window.POP_DATA;
const data = context.window.Viz.data;
const passes = [];

function check(name, callback) {
  callback();
  passes.push(name);
}

function closeTo(actual, expected, tolerance = 1e-9) {
  assert.ok(Number.isFinite(actual), `实际值不是有限数：${actual}`);
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} 与预期 ${expected} 的误差超过 ${tolerance}`);
}

const manifest = JSON.parse(await readFile(path.join(rootDir, "data", "raw", "fetch-meta.json"), "utf8"));
assert.equal(manifest.sources.length, 5);
for (const source of manifest.sources) {
  const content = await readFile(path.join(rootDir, "data", "raw", source.file));
  const digest = createHash("sha256").update(content).digest("hex");
  assert.equal(digest, source.sha256, `${source.file} 哈希不一致`);
  assert.ok(source.bytes > 0 && /^[a-f0-9]{64}$/.test(source.sha256));
}
passes.push("原始文件来源与 SHA-256 清单完整");

check("五国人口率预测延续至 2100 年", function () {
  for (const { code } of raw.meta.countries) {
    const rows = data.rateProjection(code);
    assert.equal(rows.length, 76);
    rows.forEach(({ year, birth, death, natural }, index) => {
      assert.equal(year, 2025 + index);
      assert.ok(Number.isFinite(birth) && birth >= 0);
      assert.ok(Number.isFinite(death) && death >= 0);
      closeTo(natural, birth - death);
    });
  }
  const china = data.rateProjection("CHN");
  assert.equal(china[0].birth, 6.15);
  assert.equal(china[0].death, 8.274);
  assert.equal(china.at(-1).death, 21.56);
});

check("元数据范围与预测起点正确", function () {
  const meta = data.meta();
  assert.deepEqual(Array.from(meta.years), [1950, 2100]);
  assert.equal(meta.ageGroups.length, 21);
  assert.equal(meta.ageGroups[0], "0-4");
  assert.equal(meta.ageGroups[20], "100+");
  assert.equal(meta.projectionFrom, 2024);
  assert.equal(meta.countries.length, 5);
});

check("五国年份连续且每年都有 21 个年龄组", function () {
  for (const { code } of raw.meta.countries) {
    const country = raw.countries[code];
    assert.equal(country.years.length, 151, `${code} 年数不正确`);
    assert.equal(country.years[0], 1950);
    assert.equal(country.years[150], 2100);
    assert.equal(new Set(country.years).size, 151);
    for (let index = 0; index < country.years.length; index += 1) {
      assert.equal(country.male[index].length, 21, `${code} ${country.years[index]} 男性年龄组不完整`);
      assert.equal(country.female[index].length, 21, `${code} ${country.years[index]} 女性年龄组不完整`);
      assert.ok(country.male[index].every((value) => Number.isFinite(value) && value >= 0));
      assert.ok(country.female[index].every((value) => Number.isFinite(value) && value >= 0));
    }
  }
});

check("WPP 年龄结构内部加总一致", function () {
  for (let year = 1950; year <= 2100; year += 1) {
    const pyramid = data.pyramid(year, "CHN");
    const age = data.ageStructure("CHN");
    const index = age.years.indexOf(year);
    const male = pyramid.male.reduce((sum, value) => sum + value, 0);
    const female = pyramid.female.reduce((sum, value) => sum + value, 0);
    const grouped = age.age0to14[index] + age.age15to64[index] + age.age65plus[index];
    assert.equal(male + female, grouped, `${year} 年分组总人口不一致`);
    assert.equal(male + female, data.total(year, "CHN"), `${year} 年金字塔与总人口不一致`);
  }
});

check("三个大年龄段覆盖 0–100+ 且占比合计为 1", function () {
  for (let year = 1950; year <= 2100; year += 1) {
    const young = data.share(year, 0) - data.share(year, 15);
    const adult = data.share(year, 15) - data.share(year, 65);
    const old = data.share(year, 65);
    closeTo(young + adult + old, 1, 1e-12);
    assert.ok(young >= 0 && adult >= 0 && old >= 0);
  }
});

check("中国关键 WPP 总数与官源核对", function () {
  const total2023 = data.total(2023, "CHN");
  assert.ok(total2023 >= 1.37e9 && total2023 <= 1.47e9);
  assert.equal(total2023, 1422584934);
  assert.ok(data.isProjection(2024));
  assert.equal(data.isProjection(2023), false);
});

check("世行中国关键出生率、死亡率与自然增长率正确", function () {
  const rates = data.rates("CHN");
  const index2022 = rates.yearsRates.indexOf(2022);
  const index2024 = rates.yearsRates.indexOf(2024);
  const index2025 = rates.yearsPop.indexOf(2025);
  closeTo(rates.birth[index2022], 6.77);
  closeTo(rates.death[index2022], 7.37);
  closeTo(rates.natural[index2022], -0.6);
  closeTo(rates.birth[index2024], 6.77);
  closeTo(rates.death[index2024], 7.76);
  assert.equal(rates.pop[index2025], 1406585000);
});

check("自然增长率逐年等于出生率减死亡率，缺测值保持 null", function () {
  for (const { code } of raw.meta.countries) {
    const rates = data.rates(code);
    assert.equal(rates.yearsRates.length, 65);
    assert.equal(rates.yearsPop.length, 66);
    rates.natural.forEach(function (value, index) {
      if (rates.birth[index] === null || rates.death[index] === null) {
        assert.equal(value, null, `${code} ${rates.yearsRates[index]} 年缺测处理错误`);
      } else {
        closeTo(value, rates.birth[index] - rates.death[index], 0.0011);
      }
    });
  }
});

check("图 3 的 65+ 与 0–14 序列长度和范围正确", function () {
  for (const { code } of raw.meta.countries) {
    const old = data.compare(code, 65);
    const young = data.compare(code, 0, 14);
    assert.equal(old.years.length, 101);
    assert.equal(young.values.length, 101);
    assert.equal(old.years[0], 1950);
    assert.equal(old.years[100], 2050);
    assert.ok(old.values.every((value) => Number.isFinite(value) && value >= 0 && value <= 1));
    assert.ok(young.values.every((value) => Number.isFinite(value) && value >= 0 && value <= 1));
  }
});

check("出生群体仅在对齐的五岁年龄组上报告规模", function () {
  const cohort = data.birthCohort(1963);
  assert.equal(data.cohortAt(cohort, 1963), null);
  assert.equal(data.cohortAt(cohort, 1965).count, null);
  assert.equal(data.cohortAt(cohort, 1968).count, 133938139);
  assert.equal(data.cohortAt(cohort, 2023).count, 114074120);
  const between = data.cohortAt(cohort, 2024);
  assert.deepEqual([between.first, between.last, between.count], [11, 12, null]);
  assert.equal(data.cohortAt(cohort, 2033).count, data.ageingChange(2028).entrants);
});

check("每个五年区间的新进入人数和原有群体变动之和等于老年人口净变化", function () {
  const ages = data.ageStructure();
  for (let year = 1950; year <= 2045; year++) {
    const change = data.ageingChange(year);
    assert.equal(change.net, change.entrants + change.existingChange);
    assert.equal(change.net, ages.age65plus[year + 5 - 1950] - ages.age65plus[year - 1950]);
  }
  assert.equal(data.ageingChange(2023).net, 28111075);
  assert.equal(data.ageingChange(2028).net, 57133243);
});

check("最新值契约与 README 基准一致", function () {
  assert.deepEqual(JSON.parse(JSON.stringify(data.latest())), {
    popYear: 2025,
    pop: 1406585000,
    birthYear: 2024,
    birth: 6.77,
    deathYear: 2024,
    death: 7.76
  });
});

console.log(`[ok] ${passes.length} 组数据校验通过`);
console.log("[ok] WPP 2023 中国总人口 " + data.total(2023, "CHN").toLocaleString());
console.log("[ok] 2022 中国出生率/死亡率/自然增长率 " +
  data.rates("CHN").birth[62] + " / " +
  data.rates("CHN").death[62] + " / " +
  data.rates("CHN").natural[62] + "‰");
