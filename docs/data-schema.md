# 数据契约与口径

## 原始文件

| 文件 | 来源 | 单位 | 覆盖 |
|---|---|---|---|
| `data/raw/wpp2024_pop5_medium.csv.gz` | UN WPP 2024 | 千人 | 五国 1950–2100，五岁年龄组 |
| `data/raw/wb_pop.json` | 世界银行 `SP.POP.TOTL` | 人 | 五国 1960–2025 |
| `data/raw/wb_birth.json` | 世界银行 `SP.DYN.CBRT.IN` | 每千人 | 五国 1960–2024 |
| `data/raw/wb_death.json` | 世界银行 `SP.DYN.CDRT.IN` | 每千人 | 五国 1960–2024 |
| `data/raw/wpp2024_demographic_medium.csv.gz` | UN WPP 2024 中方案，`CBR`、`CDR` | 每千人 | 五国 2025–2100 年预测，趋势图展示至 2050 年 |

国家代码：`CHN`、`JPN`、`KOR`、`USA`、`IND`。

## `window.POP_DATA`

```js
{
  meta: {
    sources,
    sourceFiles: [{ file, sha256 }],
    years: [1950, 2100],
    ageGroups: ["0-4", ..., "100+"],
    projectionFrom: 2024,
    countries: [{ code, name }],
    notes
  },
  countries: {
    CHN: {
      years: [1950, ..., 2100],
      male: [[21 个数], ..., [21 个数]],
      female: [[21 个数], ..., [21 个数]],
      rates: {
        yearsRates: [1960, ..., 2024],
        birth: [],
        death: [],
        natural: [],
        yearsPop: [1960, ..., 2025],
        pop: []
      },
      rateProjection: [{ year: 2025, birth, death, natural }, ...]
    }
  }
}
```

全部人口数组单位为“人”，出生率、死亡率和自然增长率单位为“‰”。WPP 原始千人值在构建时乘 1000 并四舍五入到整数。

## `Viz.data`

```js
Viz.data.meta()
Viz.data.pyramid(year, countryCode = "CHN")
Viz.data.total(year, countryCode = "CHN")
Viz.data.share(year, minAge)
Viz.data.compare(countryCode, minAge, maxAge = Infinity)
Viz.data.ageStructure(countryCode = "CHN")
Viz.data.rates(countryCode = "CHN")
Viz.data.rateProjection(countryCode = "CHN")
Viz.data.latest()
Viz.data.isProjection(year)
```

- `pyramid` 返回当年男女各 21 个年龄组。
- `total` 返回 WPP 同年龄组加总人口。
- `share` 返回中国对应年龄及以上人口占比，范围为 0–1。
- `compare` 返回 1950–2050 年占比序列。
- `ageStructure` 返回 1950–2100 年三个大年龄段人数。
- `rates` 返回世行出生率、死亡率和由二者相减得到的自然增长率。
- `rateProjection` 返回按年份排列的联合国中方案出生率、死亡率和自然增长率预测。
- `latest` 返回世行 2025 年总人口及 2024 年出生率、死亡率。
- `isProjection` 对中国 WPP 序列在 2024 年及以后返回 `true`。

## 聚合和缺测

- 0–14 岁：`0-4` 至 `10-14`。
- 15–64 岁：`15-19` 至 `60-64`。
- 65 岁及以上：`65-69` 至 `100+`。
- 自然增长率逐国逐年按 `birth - death` 计算。
- 世行原始值为 `null` 时保留缺测，不用 0 或插值填充。
