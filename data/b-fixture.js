(function () {
  "use strict";

  const AGE_GROUPS = Array.from({ length: 21 }, function (_, index) {
    const start = index * 5;
    return start >= 100 ? "100+" : start + "-" + (start + 4);
  });

  const COUNTRIES = [
    { code: "CHN", name: "中国", short: "中" },
    { code: "JPN", name: "日本", short: "日" },
    { code: "KOR", name: "韩国", short: "韩" },
    { code: "USA", name: "美国", short: "美" },
    { code: "IND", name: "印度", short: "印" }
  ];

  const PROFILE = {
    CHN: {
      child: [[1950, 0.36], [1980, 0.34], [2000, 0.23], [2010, 0.18], [2023, 0.17], [2024, 0.166], [2050, 0.115], [2100, 0.11]],
      old: [[1950, 0.045], [1980, 0.05], [2000, 0.07], [2010, 0.09], [2023, 0.148], [2024, 0.154], [2050, 0.30], [2100, 0.35]],
      pop: [[1950, 544000000], [1980, 981000000], [2000, 1262000000], [2020, 1425000000], [2023, 1425000000], [2024, 1408280000], [2025, 1406585000], [2050, 1312000000], [2100, 633000000]]
    },
    JPN: {
      child: [[1950, 0.35], [1970, 0.24], [2000, 0.145], [2023, 0.112], [2050, 0.09], [2100, 0.095]],
      old: [[1950, 0.05], [1970, 0.07], [2000, 0.17], [2023, 0.30], [2050, 0.37], [2100, 0.38]],
      pop: [[1950, 84000000], [1970, 104000000], [2000, 126800000], [2025, 123300000], [2050, 104000000], [2100, 74000000]]
    },
    KOR: {
      child: [[1950, 0.42], [1970, 0.42], [2000, 0.21], [2023, 0.11], [2050, 0.08], [2100, 0.08]],
      old: [[1950, 0.03], [1970, 0.035], [2000, 0.07], [2023, 0.19], [2050, 0.40], [2100, 0.41]],
      pop: [[1950, 21000000], [1970, 32200000], [2000, 47700000], [2025, 51720000], [2050, 45000000], [2100, 28000000]]
    },
    USA: {
      child: [[1950, 0.28], [1970, 0.29], [2000, 0.215], [2023, 0.18], [2050, 0.16], [2100, 0.16]],
      old: [[1950, 0.08], [2000, 0.12], [2023, 0.18], [2050, 0.23], [2100, 0.24]],
      pop: [[1950, 159000000], [1970, 209000000], [2000, 282000000], [2025, 340000000], [2050, 380000000], [2100, 394000000]]
    },
    IND: {
      child: [[1950, 0.39], [1970, 0.40], [2000, 0.34], [2023, 0.25], [2050, 0.18], [2100, 0.17]],
      old: [[1950, 0.03], [1970, 0.032], [2000, 0.045], [2023, 0.07], [2050, 0.14], [2100, 0.20]],
      pop: [[1950, 357000000], [1970, 555000000], [2000, 1059000000], [2025, 1438000000], [2050, 1670000000], [2100, 1533000000]]
    }
  };

  const RATE_ANCHORS = {
    CHN: {
      birth: [[1960, 20.86], [1963, 43.37], [1970, 33.43], [1980, 18.21], [1987, 23.33], [1990, 21.06], [2000, 14.03], [2010, 11.90], [2016, 12.95], [2020, 8.52], [2022, 6.77], [2023, 6.39], [2024, 6.77]],
      death: [[1960, 25.43], [1963, 10.04], [1970, 7.60], [1980, 6.34], [1987, 6.69], [1990, 6.67], [2000, 6.45], [2010, 7.11], [2016, 7.09], [2020, 7.07], [2022, 7.37], [2023, 7.87], [2024, 7.76]]
    },
    JPN: {
      birth: [[1960, 17.3], [1970, 18.7], [1980, 13.6], [2000, 9.6], [2010, 8.5], [2020, 6.8], [2022, 6.3], [2023, 6.3], [2024, 6.1]],
      death: [[1960, 7.6], [1970, 6.9], [1980, 6.2], [2000, 7.7], [2010, 9.6], [2020, 11.1], [2022, 12.9], [2023, 12.7], [2024, 13.0]]
    },
    KOR: {
      birth: [[1960, 36.0], [1970, 31.2], [1980, 22.6], [2000, 13.3], [2010, 9.4], [2020, 5.3], [2022, 4.9], [2023, 4.5], [2024, 4.7]],
      death: [[1960, 13.0], [1970, 9.4], [1980, 6.7], [2000, 5.2], [2010, 5.7], [2020, 6.7], [2022, 7.3], [2023, 7.4], [2024, 7.5]]
    },
    USA: {
      birth: [[1960, 23.7], [1970, 18.4], [1980, 15.9], [1990, 16.7], [2000, 14.4], [2010, 13.0], [2020, 10.9], [2022, 11.1], [2023, 10.8], [2024, 10.7]],
      death: [[1960, 9.5], [1970, 9.5], [1980, 8.8], [1990, 8.6], [2000, 8.5], [2010, 8.0], [2020, 10.3], [2022, 9.8], [2023, 9.3], [2024, 9.1]]
    },
    IND: {
      birth: [[1960, 41.7], [1970, 39.7], [1980, 33.1], [1990, 30.2], [2000, 25.4], [2010, 21.3], [2020, 16.9], [2022, 16.6], [2023, 16.3], [2024, 16.2]],
      death: [[1960, 22.4], [1970, 15.6], [1980, 12.0], [1990, 10.3], [2000, 8.6], [2007, 7.5], [2008, null], [2009, null], [2010, 7.3], [2020, 7.5], [2022, 7.3], [2023, 7.2], [2024, 7.1]]
    }
  };

  const WB_POP_ANCHORS = {
    CHN: [[1960, 667070000], [1970, 818315000], [1980, 981235000], [1990, 1135185000], [2000, 1262645000], [2010, 1337705000], [2020, 1424929783], [2023, 1410710000], [2024, 1408280000], [2025, 1406585000]],
    JPN: [[1960, 92500572], [1970, 104345000], [1980, 117624196], [1990, 123537275], [2000, 126843000], [2010, 128070000], [2020, 126146099], [2024, 124516650], [2025, 123300000]],
    KOR: [[1960, 25012300], [1970, 32241000], [1980, 38124000], [1990, 42869000], [2000, 47008000], [2010, 49554000], [2020, 51836239], [2024, 51751136], [2025, 51720000]],
    USA: [[1960, 180671000], [1970, 205052000], [1980, 227225000], [1990, 249623000], [2000, 282162411], [2010, 309327143], [2020, 331501080], [2024, 340110988], [2025, 340000000]],
    IND: [[1960, 445954000], [1970, 555189000], [1980, 696828000], [1990, 873278000], [2000, 1059630000], [2010, 1234280000], [2020, 1380004385], [2024, 1450935791], [2025, 1438000000]]
  };

  function interpolate(anchors, year) {
    if (year <= anchors[0][0]) return anchors[0][1];
    if (year >= anchors[anchors.length - 1][0]) return anchors[anchors.length - 1][1];

    for (let index = 0; index < anchors.length - 1; index += 1) {
      const left = anchors[index];
      const right = anchors[index + 1];
      if (year === left[0]) return left[1];
      if (year === right[0]) return right[1];
      if (year > left[0] && year < right[0]) {
        const progress = (year - left[0]) / (right[0] - left[0]);
        const eased = progress * progress * (3 - 2 * progress);
        if (left[1] === null || right[1] === null) {
          return year === left[0] ? left[1] : year === right[0] ? right[1] : null;
        }
        return left[1] + (right[1] - left[1]) * eased;
      }
    }
    return null;
  }

  function ageWeight(index, segment) {
    const start = index * 5;
    const mid = start + 2.5;
    if (segment === "child") {
      return 1.15 - start * 0.022 + 0.035 * Math.cos(start / 4);
    }
    if (segment === "adult") {
      const ageFactor = 1 - Math.pow((mid - 39) / 31, 2);
      return 0.72 + Math.max(-0.2, ageFactor) * 0.32;
    }
    return Math.exp(-(start - 65) / 24) + (start === 100 ? 0.02 : 0);
  }

  function normalizeGroup(segment, startIndex, endIndex) {
    const raw = AGE_GROUPS.map(function (_, index) {
      return index >= startIndex && index < endIndex ? ageWeight(index, segment) : 0;
    });
    const total = raw.reduce(function (sum, value) { return sum + value; }, 0);
    return raw.map(function (value) { return total ? value / total : 0; });
  }

  const GROUP_WEIGHTS = {
    child: normalizeGroup("child", 0, 3),
    adult: normalizeGroup("adult", 3, 13),
    old: normalizeGroup("old", 13, 21)
  };

  function maleShare(index, year, code) {
    const start = index * 5;
    const historicalBias = Math.max(0, (1990 - year) / 80);
    const youngBias = start < 20 ? 0.006 : 0;
    const countryBias = code === "IND" ? 0.006 : code === "KOR" ? 0.003 : 0;
    return Math.min(0.53, 0.503 + youngBias + countryBias + historicalBias * 0.012);
  }

  const pyramidCache = new Map();

  function buildPyramid(year, code) {
    const safeCode = PROFILE[code] ? code : "CHN";
    const cacheKey = safeCode + "-" + year;
    if (pyramidCache.has(cacheKey)) return pyramidCache.get(cacheKey);

    const profile = PROFILE[safeCode];
    const childShare = interpolate(profile.child, year);
    const oldShare = interpolate(profile.old, year);
    const adultShare = Math.max(0.05, 1 - childShare - oldShare);
    const population = Math.round(interpolate(profile.pop, year));
    const shares = { child: childShare, adult: adultShare, old: oldShare };
    const male = [];
    const female = [];

    AGE_GROUPS.forEach(function (_, index) {
      const segment = index < 3 ? "child" : index < 13 ? "adult" : "old";
      const groupPopulation = population * shares[segment] * GROUP_WEIGHTS[segment][index];
      const maleRatio = maleShare(index, year, safeCode);
      male.push(Math.round(groupPopulation * maleRatio));
      female.push(Math.round(groupPopulation * (1 - maleRatio)));
    });

    const balancingIndex = 7;
    const actual = d3Sum(male) + d3Sum(female);
    female[balancingIndex] += population - actual;
    const result = { male: male, female: female };
    pyramidCache.set(cacheKey, result);
    return result;
  }

  function d3Sum(values) {
    return values.reduce(function (sum, value) { return sum + value; }, 0);
  }

  function totalPopulation(year, code) {
    const pyramid = buildPyramid(year, code || "CHN");
    return d3Sum(pyramid.male) + d3Sum(pyramid.female);
  }

  function shareAtLeast(year, minAge, code) {
    const pyramid = buildPyramid(year, code || "CHN");
    const total = totalPopulation(year, code || "CHN");
    let totalAtLeast = 0;
    AGE_GROUPS.forEach(function (_, index) {
      if (index * 5 >= minAge) {
        totalAtLeast += pyramid.male[index] + pyramid.female[index];
      }
    });
    return total ? totalAtLeast / total : 0;
  }

  function rangeShare(year, minAge, maxAge, code) {
    const high = shareAtLeast(year, minAge, code);
    if (!Number.isFinite(maxAge) || maxAge >= 100) return high;
    return Math.max(0, high - shareAtLeast(year, maxAge + 1, code));
  }

  function compare(code, minAge, maxAge) {
    const effectiveMax = maxAge === undefined ? Infinity : maxAge;
    const years = Array.from({ length: 101 }, function (_, index) { return 1950 + index; });
    const values = years.map(function (year) {
      return rangeShare(year, minAge, effectiveMax, code);
    });
    return { years: years, values: values };
  }

  function ageStructure(code) {
    const years = Array.from({ length: 151 }, function (_, index) { return 1950 + index; });
    const output = { years: years, age0to14: [], age15to64: [], age65plus: [] };
    years.forEach(function (year) {
      const pyramid = buildPyramid(year, code || "CHN");
      output.age0to14.push(d3Sum(pyramid.male.slice(0, 3)) + d3Sum(pyramid.female.slice(0, 3)));
      output.age15to64.push(d3Sum(pyramid.male.slice(3, 13)) + d3Sum(pyramid.female.slice(3, 13)));
      output.age65plus.push(d3Sum(pyramid.male.slice(13)) + d3Sum(pyramid.female.slice(13)));
    });
    return output;
  }

  function makeRates(code) {
    const safeCode = RATE_ANCHORS[code] ? code : "CHN";
    const yearsRates = Array.from({ length: 65 }, function (_, index) { return 1960 + index; });
    const birth = yearsRates.map(function (year) {
      return round2(interpolate(RATE_ANCHORS[safeCode].birth, year));
    });
    const death = yearsRates.map(function (year) {
      return round2(interpolate(RATE_ANCHORS[safeCode].death, year));
    });
    const natural = birth.map(function (value, index) {
      return value === null || death[index] === null ? null : round2(value - death[index]);
    });
    const yearsPop = Array.from({ length: 66 }, function (_, index) { return 1960 + index; });
    const pop = yearsPop.map(function (year) {
      return Math.round(interpolate(WB_POP_ANCHORS[safeCode], year));
    });
    return { yearsRates: yearsRates, birth: birth, death: death, natural: natural, yearsPop: yearsPop, pop: pop };
  }

  function round2(value) {
    return value === null ? null : Math.round(value * 100) / 100;
  }

  const cache = {};
  COUNTRIES.forEach(function (country) {
    cache[country.code] = {
      rates: makeRates(country.code),
      structure: ageStructure(country.code)
    };
  });

  window.Viz = window.Viz || {};
  window.Viz.data = {
    meta: function () {
      return {
        sources: ["UN WPP 2024（开发演示数据）", "World Bank（开发演示数据）"],
        fetchedAt: "2026-11-26T00:00:00Z",
        years: [1950, 2100],
        ageGroups: AGE_GROUPS.slice(),
        projectionFrom: 2024,
        fixture: true
      };
    },
    pyramid: function (year, countryCode) {
      return buildPyramid(year, countryCode || "CHN");
    },
    total: totalPopulation,
    share: function (year, minAge) {
      return shareAtLeast(year, minAge, "CHN");
    },
    compare: compare,
    ageStructure: function (countryCode) {
      return cache[countryCode || "CHN"].structure;
    },
    rates: function (countryCode) {
      return cache[countryCode || "CHN"].rates;
    },
    latest: function () {
      const rates = cache.CHN.rates;
      const popIndex = rates.yearsPop.indexOf(2025);
      const birthIndex = rates.yearsRates.indexOf(2024);
      return {
        popYear: 2025,
        pop: rates.pop[popIndex],
        birthYear: 2024,
        birth: rates.birth[birthIndex],
        deathYear: 2024,
        death: rates.death[birthIndex]
      };
    },
    isProjection: function (year) {
      return Number(year) >= 2024;
    }
  };

  window.B_FIXTURE_COUNTRIES = COUNTRIES;
})();
