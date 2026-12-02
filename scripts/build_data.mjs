import { createReadStream } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import process from "node:process";
import readline from "node:readline";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, "..");
const rawDir = path.join(rootDir, "data", "raw");
const outputPath = path.join(rootDir, "data", "population.js");
const forecastFile = "wpp2024_demographic_medium.csv.gz";
const countries = {
  156: "CHN",
  392: "JPN",
  410: "KOR",
  840: "USA",
  356: "IND"
};
const ageGroups = Array.from({ length: 21 }, (_, index) => {
  const start = index * 5;
  return start >= 100 ? "100+" : `${start}-${start + 4}`;
});

function parseCsvLine(line) {
  const fields = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') {
      if (quoted && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === "," && !quoted) {
      fields.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  fields.push(current);
  return fields;
}

function round(value, digits = 4) {
  return Number.isFinite(value) ? Number(value.toFixed(digits)) : null;
}

async function readWorldBank(file, startYear, endYear) {
  const payload = JSON.parse(await readFile(path.join(rawDir, file), "utf8"));
  if (!Array.isArray(payload) || !Array.isArray(payload[1])) {
    throw new Error(`${file} 不是预期的世界银行 JSON 结构`);
  }
  const map = new Map();
  for (const row of payload[1]) {
    const year = Number(row.date);
    if (!row.countryiso3code || year < startYear || year > endYear) continue;
    map.set(`${row.countryiso3code}:${year}`, row.value === null ? null : Number(row.value));
  }
  return { rows: map, meta: payload[0] };
}

async function readWpp() {
  const sourcePath = path.join(rawDir, "wpp2024_pop5_medium.csv.gz");
  const info = await stat(sourcePath);
  if (info.size !== 29948947) {
    throw new Error(`WPP 文件大小异常：${info.size}，预期 29948947`);
  }

  const population = {};
  for (const code of Object.values(countries)) {
    population[code] = {
      years: [],
      male: [],
      female: []
    };
  }

  const input = createReadStream(sourcePath);
  const gunzip = zlib.createGunzip();
  const lines = readline.createInterface({ input: input.pipe(gunzip), crlfDelay: Infinity });
  let headers = null;
  let lineNumber = 0;

  for await (const rawLine of lines) {
    lineNumber += 1;
    const line = rawLine.replace(/^\uFEFF/, "");
    if (!line) continue;
    const fields = parseCsvLine(line);
    if (!headers) {
      headers = fields;
      continue;
    }
    if (!headers || fields.length !== headers.length) continue;
    const row = Object.fromEntries(headers.map((header, index) => [header, fields[index]]));
    const code = countries[Number(row.LocID)];
    if (!code || row.Variant !== "Medium") continue;
    const year = Number(row.Time);
    const ageStart = Number(row.AgeGrpStart);
    if (year < 1950 || year > 2100 || ageStart < 0 || ageStart > 100 || ageStart % 5 !== 0) continue;

    const ageIndex = ageStart / 5;
    const bucket = population[code];
    let yearIndex = bucket.years.indexOf(year);
    if (yearIndex < 0) {
      bucket.years.push(year);
      bucket.male.push(Array(21).fill(null));
      bucket.female.push(Array(21).fill(null));
      yearIndex = bucket.years.length - 1;
    }
    bucket.male[yearIndex][ageIndex] = Math.round(Number(row.PopMale) * 1000);
    bucket.female[yearIndex][ageIndex] = Math.round(Number(row.PopFemale) * 1000);
  }

  for (const code of Object.values(countries)) {
    population[code].years.sort((a, b) => a - b);
    const ordered = population[code].years.map((year) => {
      const current = population[code].years.indexOf(year);
      return [year, population[code].male[current], population[code].female[current]];
    }).sort((a, b) => a[0] - b[0]);
    population[code] = {
      years: ordered.map((row) => row[0]),
      male: ordered.map((row) => row[1]),
      female: ordered.map((row) => row[2])
    };
  }

  return { population, lineNumber };
}

function attachRates(population, populationWB, birthWB, deathWB) {
  const codes = Object.values(countries);
  for (const code of codes) {
    const yearsRates = Array.from({ length: 65 }, (_, index) => 1960 + index);
    const birth = yearsRates.map((year) => round(birthWB.rows.get(`${code}:${year}`), 3));
    const death = yearsRates.map((year) => round(deathWB.rows.get(`${code}:${year}`), 3));
    const natural = birth.map((value, index) =>
      value === null || death[index] === null ? null : round(value - death[index], 3)
    );
    const yearsPop = Array.from({ length: 66 }, (_, index) => 1960 + index);
    const pop = yearsPop.map((year) => populationWB.rows.get(`${code}:${year}`) ?? null);
    population[code].rates = { yearsRates, birth, death, natural, yearsPop, pop };
  }
}

async function attachRateProjections(population) {
  const startYear = population.CHN.rates.yearsRates.at(-1) + 1;
  const endYear = population.CHN.years.at(-1);
  const forecasts = new Map();
  const input = createReadStream(path.join(rawDir, forecastFile));
  const lines = readline.createInterface({ input: input.pipe(zlib.createGunzip()), crlfDelay: Infinity });
  let columns;
  for await (const line of lines) {
    if (!columns) {
      const headers = parseCsvLine(line.replace(/^\uFEFF/, ""));
      columns = ["LocID", "Time", "Variant", "CBR", "CDR"].map(name => headers.indexOf(name));
      if (columns.includes(-1)) throw new Error("WPP 人口率预测文件缺少必要字段");
      continue;
    }
    const fields = parseCsvLine(line);
    const [location, time, variant, birthRate, deathRate] = columns.map(index => fields[index]);
    const code = countries[Number(location)];
    const year = Number(time);
    if (!code || year < startYear || year > endYear || variant !== "Medium") continue;

    const birth = Number.parseFloat(birthRate);
    const death = Number.parseFloat(deathRate);
    if (Number.isFinite(birth) && Number.isFinite(death)) {
      forecasts.set(`${code}:${year}`, { year, birth, death, natural: round(birth - death, 3) });
    }
  }

  for (const [code, country] of Object.entries(population)) {
    country.rateProjection = Array.from({ length: endYear - startYear + 1 }, (_, index) => {
      const year = startYear + index;
      const projected = forecasts.get(`${code}:${year}`);
      if (!projected) throw new Error(`缺少 ${code} ${year} 年 WPP 人口率预测`);
      return projected;
    });
  }
}

function validate(population) {
  for (const [code, country] of Object.entries(population)) {
    if (country.years.length !== 151) throw new Error(`${code} 年份数不是 151`);
    for (let index = 1; index < country.years.length; index += 1) {
      if (country.years[index] !== country.years[index - 1] + 1) {
        throw new Error(`${code} 年份不连续：${country.years[index - 1]} → ${country.years[index]}`);
      }
    }
    for (let yearIndex = 0; yearIndex < country.years.length; yearIndex += 1) {
      if (country.male[yearIndex].length !== 21 || country.female[yearIndex].length !== 21) {
        throw new Error(`${code} ${country.years[yearIndex]} 年龄组数量不是 21`);
      }
    }
  }

  const china = population.CHN;
  const china2023 = china.years.indexOf(2023);
  const china2023Total = china.male[china2023].reduce((sum, value) => sum + value, 0) +
    china.female[china2023].reduce((sum, value) => sum + value, 0);
  if (china2023Total < 1.37e9 || china2023Total > 1.47e9) {
    throw new Error(`中国 2023 年 WPP 总人口异常：${china2023Total}`);
  }

  const rates = china.rates;
  const i2022 = rates.yearsRates.indexOf(2022);
  const i2024 = rates.yearsRates.indexOf(2024);
  const pop2025Index = rates.yearsPop.indexOf(2025);
  if (rates.birth[i2022] !== 6.77 || rates.death[i2022] !== 7.37 || rates.natural[i2022] !== -0.6) {
    throw new Error("中国 2022 年出生率、死亡率或自然增长率与官方基准不符");
  }
  if (rates.birth[i2024] !== 6.77 || rates.death[i2024] !== 7.76) {
    throw new Error("中国 2024 年出生率或死亡率与官方基准不符");
  }
  if (rates.pop[pop2025Index] !== 1406585000) {
    throw new Error("中国 2025 年世行总人口与官方基准不符");
  }
  if (rates.natural[i2022] !== round(rates.birth[i2022] - rates.death[i2022], 3)) {
    throw new Error("2022 年自然增长率不等于出生率减死亡率");
  }
}

function hashFile(filePath) {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    createReadStream(filePath)
      .on("data", (chunk) => hash.update(chunk))
      .on("end", () => resolve(hash.digest("hex")))
      .on("error", reject);
  });
}

async function main() {
  const fetchMeta = JSON.parse(await readFile(path.join(rawDir, "fetch-meta.json"), "utf8"));
  const [{ population, lineNumber }, popWB, birthWB, deathWB] = await Promise.all([
    readWpp(),
    readWorldBank("wb_pop.json", 1960, 2025),
    readWorldBank("wb_birth.json", 1960, 2024),
    readWorldBank("wb_death.json", 1960, 2024)
  ]);
  attachRates(population, popWB, birthWB, deathWB);
  await attachRateProjections(population);
  validate(population);
  const sourceFiles = await Promise.all(
    ["wpp2024_pop5_medium.csv.gz", "wb_pop.json", "wb_birth.json", "wb_death.json", forecastFile].map(async (file) => ({
      file,
      sha256: await hashFile(path.join(rawDir, file))
    }))
  );

  const output = {
    meta: {
      sources: [
        {
          name: "UN World Population Prospects 2024",
          file: "WPP2024_PopulationByAge5GroupSex_Medium.csv.gz",
          url: "https://population.un.org/wpp/assets/Excel%20Files/1_Indicator%20(Standard)/CSV_FILES/WPP2024_PopulationByAge5GroupSex_Medium.csv.gz",
          coverage: "1950–2100",
          version: "2024 Medium"
        },
        {
          name: "World Bank Open Data",
          indicators: ["SP.POP.TOTL", "SP.DYN.CBRT.IN", "SP.DYN.CDRT.IN"],
          coverage: "总人口 1960–2025；出生率、死亡率 1960–2024",
          lastUpdated: popWB.meta.lastupdated
        },
        {
          name: "UN World Population Prospects 2024",
          file: "WPP2024_Demographic_Indicators_Medium.csv.gz",
          url: fetchMeta.sources.find((source) => source.file === forecastFile).url,
          coverage: "出生率、死亡率预测 2025–2100",
          version: "2024 Medium"
        }
      ],
      sourceFiles,
      fetchedAt: fetchMeta.fetchedAt,
      years: [1950, 2100],
      ageGroups,
      projectionFrom: 2024,
      countries: [
        { code: "CHN", name: "中国" },
        { code: "JPN", name: "日本" },
        { code: "KOR", name: "韩国" },
        { code: "USA", name: "美国" },
        { code: "IND", name: "印度" }
      ],
      notes: [
        "WPP 1950–2023 年为估算，2024–2100 年为 Medium 方案预测",
        "WPP China 的范围不含港澳台",
        "自然增长率由同一年出生率减死亡率计算",
        "世行缺测值保留为 null"
      ]
    },
    countries: population
  };

  const source = "window.POP_DATA = " + JSON.stringify(output) + ";\n";
  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(outputPath, source);
  if (Buffer.byteLength(source) > 1024 * 1024) throw new Error("population.js 超过 1 MB");

  const china2023Index = population.CHN.years.indexOf(2023);
  const china2023Total = population.CHN.male[china2023Index].reduce((sum, value) => sum + value, 0) +
    population.CHN.female[china2023Index].reduce((sum, value) => sum + value, 0);
  console.log(`[ok] 流式读取 ${lineNumber.toLocaleString()} 行`);
  console.log(`[ok] 五国 × 151 年 × 21 年龄组`);
  console.log(`[ok] 中国 WPP 2023 总人口 ${china2023Total.toLocaleString()}`);
  console.log(`[ok] population.js ${(Buffer.byteLength(source) / 1024).toFixed(1)} KB`);
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
