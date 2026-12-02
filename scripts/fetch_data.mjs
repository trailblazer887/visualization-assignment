import { createHash } from "node:crypto";
import { mkdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, "..");
const rawDir = path.join(rootDir, "data", "raw");
const tempDir = path.join(rootDir, "tmp", "temp");
process.env.TMP = tempDir;
process.env.TEMP = tempDir;

const WPP_URL = "https://population.un.org/wpp/assets/Excel%20Files/1_Indicator%20(Standard)/CSV_FILES/WPP2024_PopulationByAge5GroupSex_Medium.csv.gz";
const WB_BASE = "https://api.worldbank.org/v2/country/CHN;JPN;KOR;USA;IND/indicator";
const SOURCES = [
  { file: "wpp2024_pop5_medium.csv.gz", url: WPP_URL, expectedBytes: 29948947 },
  { file: "wb_pop.json", url: `${WB_BASE}/SP.POP.TOTL?date=1960:2025&format=json&per_page=20000` },
  { file: "wb_birth.json", url: `${WB_BASE}/SP.DYN.CBRT.IN?date=1960:2024&format=json&per_page=20000` },
  { file: "wb_death.json", url: `${WB_BASE}/SP.DYN.CDRT.IN?date=1960:2024&format=json&per_page=20000` },
  { file: "wpp2024_demographic_medium.csv.gz", url: WPP_URL.replace("PopulationByAge5GroupSex", "Demographic_Indicators"), expectedBytes: 16557272 }
];

async function existingAndValid(source) {
  try {
    const info = await stat(path.join(rawDir, source.file));
    if (info.size <= 0) return false;
    return !source.expectedBytes || info.size === source.expectedBytes;
  } catch {
    return false;
  }
}

async function download(source) {
  if (await existingAndValid(source)) {
    console.log(`[skip] ${source.file}`);
    return;
  }

  const finalPath = path.join(rawDir, source.file);
  const partialPath = finalPath + ".part";
  let lastError = null;
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    try {
      console.log(`[fetch] ${source.file} (${attempt}/5)`);
      const response = await fetch(source.url, {
        headers: { "user-agent": "visualization-assignment/1.0" },
        signal: AbortSignal.timeout(120000)
      });
      if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`);
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length === 0) throw new Error("返回文件为空");
      if (source.expectedBytes && buffer.length !== source.expectedBytes) {
        throw new Error(`文件大小不符：${buffer.length}，预期 ${source.expectedBytes}`);
      }
      await writeFile(partialPath, buffer);
      await rename(partialPath, finalPath);
      return;
    } catch (error) {
      lastError = error;
      await unlink(partialPath).catch(() => {});
      if (attempt < 5) await new Promise((resolve) => setTimeout(resolve, attempt * 800));
    }
  }

  throw new Error(
    `下载 ${source.file} 失败：${lastError?.message || "未知错误"}。` +
    "请确认网络连接，或手动将文件放入 " + rawDir
  );
}

async function sha256(filePath) {
  const content = await readFile(filePath);
  return createHash("sha256").update(content).digest("hex");
}

async function main() {
  await mkdir(rawDir, { recursive: true });
  await mkdir(tempDir, { recursive: true });
  for (const source of SOURCES) await download(source);

  let previous = null;
  try {
    previous = JSON.parse(await readFile(path.join(rawDir, "fetch-meta.json"), "utf8"));
  } catch {}

  const manifest = {
    fetchedAt: new Date().toISOString(),
    sources: []
  };
  for (const source of SOURCES) {
    const filePath = path.join(rawDir, source.file);
    const info = await stat(filePath);
    manifest.sources.push({
      file: source.file,
      url: source.url,
      bytes: info.size,
      sha256: await sha256(filePath)
    });
  }
  if (previous && previous.fetchedAt && Array.isArray(previous.sources) &&
      previous.sources.every((item, index) =>
        manifest.sources[index] &&
        item.file === manifest.sources[index].file &&
        item.url === manifest.sources[index].url &&
        item.bytes === manifest.sources[index].bytes &&
        item.sha256 === manifest.sources[index].sha256
      )) {
    manifest.fetchedAt = previous.fetchedAt;
  }
  await writeFile(path.join(rawDir, "fetch-meta.json"), JSON.stringify(manifest, null, 2) + "\n");
  console.log(`[ok] ${SOURCES.length} 个原始文件已验证并记录元数据`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
