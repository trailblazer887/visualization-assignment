(function () {
  "use strict";

  window.Viz = window.Viz || {};

  if (!window.POP_DATA || !window.POP_DATA.countries) {
    throw new Error("POP_DATA 未加载，请先加载 data/population.js");
  }

  const dataset = window.POP_DATA;
  const raw = dataset.meta.countries ? dataset : adaptTaskAMock(dataset);
  const countries = raw.countries;

  function adaptTaskAMock(dataset) {
    const [firstYear, lastYear] = dataset.meta.years;
    const years = Array.from({ length: lastYear - firstYear + 1 }, (_, index) => firstYear + index);
    const yearsRates = Array.from({ length: 65 }, (_, index) => 1960 + index);
    const yearsPop = [...yearsRates, 2025];
    const names = { CHN: "中国", JPN: "日本", KOR: "韩国", USA: "美国", IND: "印度" };
    const countries = Object.fromEntries(Object.entries(dataset.countries).map(([code, series]) => {
      const { male, female, birth, death, natural, pop } = series;
      return [code, { years, male, female, rates: { yearsRates, yearsPop, birth, death, natural, pop } }];
    }));
    const meta = { ...dataset.meta, countries: Object.keys(countries).map(code => ({ code, name: names[code] })) };
    return { meta, countries };
  }

  function countryData(countryCode) {
    return countries[countryCode] || countries.CHN;
  }

  function yearIndex(country, year) {
    return country.years.indexOf(Number(year));
  }

  function sum(values) {
    return values.reduce(function (total, value) { return total + (value || 0); }, 0);
  }

  function shareInRange(country, year, minAge, maxAge) {
    const index = yearIndex(country, year);
    if (index < 0) return null;
    const male = country.male[index];
    const female = country.female[index];
    let selected = 0;
    let total = 0;
    for (let ageIndex = 0; ageIndex < 21; ageIndex += 1) {
      const count = male[ageIndex] + female[ageIndex];
      total += count;
      const startAge = ageIndex * 5;
      if (startAge >= minAge && startAge <= maxAge) selected += count;
    }
    return total ? selected / total : null;
  }

  function rates(countryCode) {
    return countryData(countryCode).rates;
  }

  window.Viz.data = {
    meta: function () {
      return Object.assign({}, raw.meta, {
        years: raw.meta.years.slice(),
        ageGroups: raw.meta.ageGroups.slice(),
        sources: raw.meta.sources.slice(),
        countries: raw.meta.countries.slice()
      });
    },

    pyramid: function (year, countryCode) {
      const country = countryData(countryCode || "CHN");
      const index = yearIndex(country, year);
      if (index < 0) return { male: [], female: [] };
      return {
        male: country.male[index].slice(),
        female: country.female[index].slice()
      };
    },

    total: function (year, countryCode) {
      const country = countryData(countryCode || "CHN");
      const index = yearIndex(country, year);
      if (index < 0) return null;
      return sum(country.male[index]) + sum(country.female[index]);
    },

    share: function (year, minAge) {
      return shareInRange(countries.CHN, year, minAge, Infinity);
    },

    compare: function (countryCode, minAge, maxAge) {
      const country = countryData(countryCode);
      const effectiveMax = maxAge === undefined ? Infinity : maxAge;
      const years = Array.from({ length: 101 }, function (_, index) { return 1950 + index; });
      return {
        years: years,
        values: years.map(function (year) {
          return shareInRange(country, year, minAge, effectiveMax);
        })
      };
    },

    ageStructure: function (countryCode) {
      const country = countryData(countryCode || "CHN");
      const result = {
        years: country.years.slice(),
        age0to14: [],
        age15to64: [],
        age65plus: []
      };
      country.years.forEach(function (_, index) {
        const male = country.male[index];
        const female = country.female[index];
        let young = 0;
        let adult = 0;
        let old = 0;
        for (let ageIndex = 0; ageIndex < 21; ageIndex += 1) {
          const count = male[ageIndex] + female[ageIndex];
          if (ageIndex < 3) young += count;
          else if (ageIndex < 13) adult += count;
          else old += count;
        }
        result.age0to14.push(young);
        result.age15to64.push(adult);
        result.age65plus.push(old);
      });
      return result;
    },

    rates: rates,

    rateProjection: function (countryCode) {
      return countryData(countryCode).rateProjection || [];
    },

    latest: function () {
      const china = rates("CHN");
      const popIndex = china.yearsPop.indexOf(2025);
      const rateIndex = china.yearsRates.indexOf(2024);
      return {
        popYear: 2025,
        pop: popIndex >= 0 ? china.pop[popIndex] : null,
        birthYear: 2024,
        birth: rateIndex >= 0 ? china.birth[rateIndex] : null,
        deathYear: 2024,
        death: rateIndex >= 0 ? china.death[rateIndex] : null
      };
    },

    isProjection: function (year) {
      return Number(year) >= Number(raw.meta.projectionFrom);
    }
  };
})();
