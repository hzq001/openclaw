import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";

const VALID_COMMODITY_TYPES = new Set(["all", "futures", "spot"]);
const VALID_TUNGSTEN_SOURCES = new Set(["quheqihuo", "cngold"]);
const COMMON_HEADERS = {
  "user-agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36",
};

const BAIINFO_URL = "https://www.baiinfo.com/chucaoji/otherherbicide";
const QUHEQIHUO_URL = "https://www.quheqihuo.com/dz/js-c62.html";
const CNGOLD_LIST_URL = "https://jiage.cngold.org/jinshuwu/";

export function validateCommodityType(value) {
  const normalized = String(value ?? "all")
    .trim()
    .toLowerCase();
  if (!VALID_COMMODITY_TYPES.has(normalized)) {
    throw new Error(`Unsupported commodity type: ${value}`);
  }
  return normalized;
}

export function parseSymbolsList(value) {
  return String(value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

export function parseGlyphosateSnapshotText(snapshotText, options = {}) {
  const today = toDate(options.today ?? new Date());
  const sourceUrl = options.sourceUrl ?? BAIINFO_URL;
  const normalizedText = String(snapshotText ?? "")
    .replace(/\s+/g, " ")
    .trim();
  const dateMatch = normalizedText.match(/(\d{1,2})月(\d{1,2})日/);
  const priceMatch = normalizedText.match(/草甘膦市场均价(\d+(?:\.\d+)?)元\/吨/);

  if (!dateMatch || !priceMatch) {
    throw new Error("Invalid glyphosate snapshot text");
  }

  const quoteDate = normalizeMonthDay({
    month: Number(dateMatch[1]),
    day: Number(dateMatch[2]),
    today,
  });

  let changeType = "flat";
  let changeValue = 0;
  if (!normalizedText.includes("较上一工作日持平")) {
    const changeMatch = normalizedText.match(/较上一工作日(上涨|下跌)(\d+(?:\.\d+)?)元\/吨/);
    if (!changeMatch) {
      throw new Error("Invalid glyphosate change text");
    }
    changeType = changeMatch[1] === "上涨" ? "up" : "down";
    changeValue = Number(changeMatch[2]);
  }

  return {
    quote_date: quoteDate,
    title: "百川盈孚草甘膦市场快照",
    product_name: "草甘膦",
    metric_name: "市场均价",
    price: Number(priceMatch[1]),
    price_unit: "元/吨",
    change_type: changeType,
    change_value: changeValue,
    commentary: normalizedText,
    source_url: sourceUrl,
  };
}

export function parseCngoldCandidates(html) {
  const document = new JSDOM(html).window.document;
  const anchors = [...document.querySelectorAll("a[href]")];
  const results = [];
  const seen = new Set();

  for (const anchor of anchors) {
    const title = normalizeText(anchor.textContent);
    const href = anchor.getAttribute("href")?.trim() ?? "";
    if (!title.includes("钨价格") || !title.includes("行情") || !href.includes("/c/")) {
      continue;
    }
    const absoluteUrl = resolveCngoldUrl(href);
    if (seen.has(absoluteUrl)) {
      continue;
    }
    const dateMatch =
      title.match(/(\d{4})年(\d{1,2})月(\d{1,2})日/) ??
      absoluteUrl.match(/\/c\/(\d{4})-(\d{2})-(\d{2})\//);
    if (!dateMatch) {
      continue;
    }
    seen.add(absoluteUrl);
    results.push({
      quote_date: `${dateMatch[1]}-${String(dateMatch[2]).padStart(2, "0")}-${String(dateMatch[3]).padStart(2, "0")}`,
      title,
      source_url: absoluteUrl,
    });
  }

  return results.sort((left, right) => right.quote_date.localeCompare(left.quote_date));
}

export function parseQuheqihuoEntries(html, options = {}) {
  const document = new JSDOM(html).window.document;
  const table = document.querySelector("table");
  if (!table) {
    throw new Error("No tungsten table found");
  }

  const title = normalizeText(document.querySelector("title")?.textContent) || "曲合期货钨价格";
  const { headers, rows: tableRows } = extractHtmlTable(table);

  if (headers.length === 0 && tableRows.length === 0) {
    throw new Error("No tungsten table rows found");
  }

  const quoteDate =
    options.fetchDate ??
    tableRows
      .map((row) => row.at(-1))
      .filter((value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value)))
      .sort()
      .at(-1) ??
    formatLocalDate(new Date());

  return [
    {
      quote_date: quoteDate,
      title,
      source_url: options.sourceUrl ?? QUHEQIHUO_URL,
      table_headers: headers,
      table_rows: tableRows,
    },
  ];
}

function normalizeText(value) {
  return String(value ?? "")
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function toDate(value) {
  if (value instanceof Date) {
    return value;
  }
  return new Date(value);
}

function normalizeMonthDay({ month, day, today }) {
  const candidate = new Date(today.getFullYear(), month - 1, day);
  if (candidate.getTime() > today.getTime() + 30 * 24 * 60 * 60 * 1000) {
    candidate.setFullYear(candidate.getFullYear() - 1);
  }
  return formatLocalDate(candidate);
}

function subtractDays(value, days) {
  const next = new Date(value);
  next.setDate(next.getDate() - days);
  return next;
}

function formatLocalDate(value) {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}

function resolveCngoldUrl(href) {
  if (href.startsWith("http://") || href.startsWith("https://")) {
    return href;
  }
  if (href.startsWith("//")) {
    return `https:${href}`;
  }
  if (href.startsWith("/")) {
    return `https://jiage.cngold.org${href}`;
  }
  return `https://jiage.cngold.org/jinshuwu/${href}`;
}

async function fetchText(url) {
  const response = await fetch(url, { headers: COMMON_HEADERS });
  if (!response.ok) {
    throw new Error(`Request failed: ${response.status} ${response.statusText}`);
  }
  return await response.text();
}

async function fetchGlyphosatePrice() {
  const html = await fetchText(BAIINFO_URL);
  const matched = html.match(/\d{1,2}月\d{1,2}日，草甘膦市场均价[^<\n]*/);
  if (!matched) {
    throw new Error("No glyphosate snapshot text found");
  }
  const entry = parseGlyphosateSnapshotText(matched[0], {
    today: new Date(),
    sourceUrl: BAIINFO_URL,
  });
  return {
    source: "baiinfo",
    fetch_time: new Date().toISOString(),
    count: 1,
    list: [entry],
    units: {
      price: "元/吨",
      change_value: "元/吨",
    },
  };
}

async function fetchTungstenPrice({ source, days }) {
  const normalizedSource = String(source ?? "quheqihuo")
    .trim()
    .toLowerCase();
  if (!VALID_TUNGSTEN_SOURCES.has(normalizedSource)) {
    throw new Error(`Unsupported tungsten source: ${source}`);
  }

  let list;
  if (normalizedSource === "quheqihuo") {
    const html = await fetchText(QUHEQIHUO_URL);
    list = parseQuheqihuoEntries(html, {
      sourceUrl: QUHEQIHUO_URL,
    });
  } else {
    const listHtml = await fetchText(CNGOLD_LIST_URL);
    const candidates = parseCngoldCandidates(listHtml);
    const limitDate = formatLocalDate(subtractDays(new Date(), Number(days) - 1));
    const selected = candidates.filter((item) => item.quote_date >= limitDate);
    if (selected.length === 0) {
      throw new Error("No cngold tungsten data within the requested day window");
    }
    list = [];
    for (const item of selected) {
      const detailHtml = await fetchText(item.source_url);
      const document = new JSDOM(detailHtml).window.document;
      const table = document.querySelector("table");
      if (!table) {
        throw new Error(`No cngold detail table found: ${item.source_url}`);
      }
      const { headers, rows: tableRows } = extractHtmlTable(table);
      list.push({
        quote_date: item.quote_date,
        title: item.title,
        source_url: item.source_url,
        table_headers: headers,
        table_rows: tableRows,
      });
    }
  }

  return {
    source: normalizedSource,
    fetch_time: new Date().toISOString(),
    days: Number(days),
    count: list.length,
    list,
  };
}

function extractHtmlTable(table) {
  const rawRows = [...table.querySelectorAll("tr")]
    .map((row) => [...row.querySelectorAll("th,td")].map((cell) => normalizeText(cell.textContent)))
    .filter((row) => row.length > 0);

  if (rawRows.length === 0) {
    return { headers: [], rows: [] };
  }

  let headers = [];
  let rows = rawRows;
  if (table.querySelector("th")) {
    headers = rawRows[0];
    rows = rawRows.slice(1);
  }

  if (headers.length === 1 && rows[0] && rows[0].length > 1) {
    headers = rows[0];
    rows = rows.slice(1);
  }

  return { headers, rows };
}

function parseArgs(argv) {
  const [command, ...rest] = argv;
  if (!command) {
    throw new Error("Missing command");
  }

  const options = {
    command,
    output: undefined,
    type: "all",
    source: "quheqihuo",
    days: 1,
    includeSge: false,
    symbol: undefined,
    symbols: [],
  };

  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index];
    const next = rest[index + 1];
    switch (token) {
      case "--symbol":
        options.symbol = next;
        index += 1;
        break;
      case "--symbols":
        options.symbols = parseSymbolsList(next);
        index += 1;
        break;
      case "--type":
        options.type = validateCommodityType(next);
        index += 1;
        break;
      case "--source":
        options.source = next;
        index += 1;
        break;
      case "--days":
        options.days = Number(next);
        index += 1;
        break;
      case "--include-sge":
        options.includeSge = true;
        break;
      case "--output":
        options.output = next;
        index += 1;
        break;
      default:
        throw new Error(`Unknown option: ${token}`);
    }
  }

  return options;
}

async function fetchCommodityViaAkshare({ command, symbol, symbols, type, includeSge }) {
  const scriptDir = dirname(fileURLToPath(import.meta.url));
  const helperPath = join(scriptDir, "fetch-market-data-assets-ak.py");
  const requestedSymbols = command === "commodity-multi" ? symbols : symbol ? [symbol] : [];
  if (requestedSymbols.length === 0) {
    throw new Error(command === "commodity-multi" ? "Missing --symbols" : "Missing --symbol");
  }

  const args = [helperPath, "--symbols", requestedSymbols.join(","), "--type", type];
  if (includeSge) {
    args.push("--include-sge");
  }

  const payload = await runPythonJson(args);
  return {
    source: "akshare",
    fetch_time: new Date().toISOString(),
    requested_symbols: requestedSymbols,
    data_type: type,
    count: Object.keys(payload.commodities ?? {}).length,
    commodities: payload.commodities ?? {},
    helper: {
      akshare_version: payload.akshare_version,
    },
  };
}

function runPythonJson(args) {
  return new Promise((resolve, reject) => {
    const child = spawn("python3", args, {
      stdio: ["ignore", "pipe", "pipe"],
      env: process.env,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(stderr.trim() || stdout.trim() || `Python exited with code ${code}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch (error) {
        reject(new Error(`Invalid JSON from Python helper: ${error.message}`));
      }
    });
  });
}

async function maybeWriteOutput(outputPath, data) {
  if (!outputPath) {
    return;
  }
  await writeFile(outputPath, `${JSON.stringify(data, null, 2)}\n`, "utf-8");
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  let result;

  switch (options.command) {
    case "commodity-futures":
    case "commodity-multi":
      result = await fetchCommodityViaAkshare(options);
      break;
    case "tungsten-price":
      result = await fetchTungstenPrice({
        source: options.source,
        days: options.days,
      });
      break;
    case "glyphosate-price":
      result = await fetchGlyphosatePrice();
      break;
    default:
      throw new Error(`Unsupported command: ${options.command}`);
  }

  await maybeWriteOutput(options.output, result);
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}
