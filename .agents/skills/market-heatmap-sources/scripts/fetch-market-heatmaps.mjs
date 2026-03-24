#!/usr/bin/env node

import fs from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";

const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

const INDUSTRY_MA20_API = "https://sckd.dapanyuntu.com/api/api/industry_ma20_analysis_page";
const DAPANYUNTU_MAP_API = "https://data.dapanyuntu.com/dpyt/getMapData";
const FINVIZ_MAP_API = "https://finviz.com/api/map_perf.ashx";

export const FINVIZ_VIEW_TYPES = {
  sp500: "sec",
  all: "sec_all",
  dji: "sec_dji",
  nasdaq: "sec_ndx",
  russell: "sec_rut",
  etf: "etf",
  crypto: "crypto",
};

export const FINVIZ_PERIOD_TYPES = {
  "1d": "d1",
  "1w": "w1",
  "1m": "m1",
  ytd: "ytd",
};

function timestampNow() {
  return new Date().toISOString();
}

function asNumber(value) {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "boolean") {
    return Number(value);
  }
  const normalized = String(value).replaceAll(",", "").trim();
  if (normalized === "" || normalized === "-" || normalized === "--") {
    return null;
  }
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function assertPositiveInteger(value, fieldName) {
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${fieldName} must be a positive integer.`);
  }
}

export function validateFinvizView(view) {
  const normalized = String(view).trim().toLowerCase();
  if (!(normalized in FINVIZ_VIEW_TYPES)) {
    throw new Error(`Invalid Finviz view: ${view}`);
  }
  return normalized;
}

export function validateFinvizPeriod(period) {
  const normalized = String(period).trim().toLowerCase();
  if (!(normalized in FINVIZ_PERIOD_TYPES)) {
    throw new Error(`Invalid Finviz period: ${period}`);
  }
  return normalized;
}

function buildUrl(baseUrl, params = {}) {
  const url = new URL(baseUrl);
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) {
      continue;
    }
    url.searchParams.set(key, String(value));
  }
  return url;
}

async function readJson(url, { headers = {}, fetchImpl = fetch, timeoutMs = 15_000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      headers,
      signal: controller.signal,
    });
    const text = await response.text();
    if (!response.ok) {
      const snippet = text.slice(0, 240).replaceAll(/\s+/g, " ").trim();
      throw new Error(`HTTP ${response.status} ${response.statusText}: ${snippet}`);
    }
    try {
      return JSON.parse(text);
    } catch (error) {
      throw new Error(`Upstream returned non-JSON content from ${url}.`, { cause: error });
    }
  } finally {
    clearTimeout(timer);
  }
}

export function parseIndustryMa20Payload(
  payload,
  { page = 0, includeMatrix = true, fetchTime = timestampNow() } = {},
) {
  if (page < 0) {
    throw new Error("page must be greater than or equal to 0.");
  }
  const dates = Array.isArray(payload?.dates) ? payload.dates.map((item) => String(item)) : [];
  const industries = Array.isArray(payload?.industries)
    ? payload.industries.map((item) => String(item))
    : [];
  const points = Array.isArray(payload?.data) ? payload.data : [];
  if (dates.length === 0 || industries.length === 0 || points.length === 0) {
    throw new Error("Industry MA20 payload is empty.");
  }

  const matrix = Object.fromEntries(dates.map((date) => [date, {}]));
  for (const point of points) {
    if (!Array.isArray(point) || point.length < 3) {
      continue;
    }
    const [dateIndex, industryIndex, pctValue] = point;
    if (!Number.isInteger(dateIndex) || !Number.isInteger(industryIndex)) {
      continue;
    }
    if (
      dateIndex < 0 ||
      dateIndex >= dates.length ||
      industryIndex < 0 ||
      industryIndex >= industries.length
    ) {
      continue;
    }
    matrix[dates[dateIndex]][industries[industryIndex]] = asNumber(pctValue) ?? 0;
  }

  const latestDate = dates.at(-1);
  const latestValues = matrix[latestDate] ?? {};
  const latestRanking = industries
    .map((industry) => ({
      industry,
      ma20_pct: asNumber(latestValues[industry]) ?? 0,
    }))
    .sort((left, right) => right.ma20_pct - left.ma20_pct);

  const result = {
    dataset: "industry_ma20",
    fetch_time: fetchTime,
    source: "sckd.dapanyuntu.com/api/api/industry_ma20_analysis_page",
    page,
    start_date: String(payload?.start_date ?? ""),
    end_date: String(payload?.end_date ?? ""),
    latest_date: latestDate,
    industry_count: industries.length,
    trading_days: dates.length,
    latest_ranking: latestRanking,
    units: {
      ma20_pct: "%",
    },
  };
  if (includeMatrix) {
    result.matrix = matrix;
  }
  return result;
}

export function parseFinvizMapPayload(
  payload,
  {
    view = "sp500",
    period = "1d",
    limit = 20,
    includeAll = false,
    fetchTime = timestampNow(),
  } = {},
) {
  const normalizedView = validateFinvizView(view);
  const normalizedPeriod = validateFinvizPeriod(period);
  assertPositiveInteger(limit, "limit");

  const nodes = payload?.nodes;
  if (!nodes || typeof nodes !== "object" || Array.isArray(nodes)) {
    throw new Error("Finviz payload does not contain a valid nodes object.");
  }

  const allStocks = Object.entries(nodes)
    .map(([ticker, change]) => ({
      ticker: String(ticker).trim(),
      change_pct: asNumber(change),
    }))
    .filter((item) => item.ticker !== "" && item.change_pct !== null)
    .map((item) => ({
      ticker: item.ticker,
      change_pct: item.change_pct,
    }))
    .sort((left, right) => right.change_pct - left.change_pct);

  if (allStocks.length === 0) {
    throw new Error("Finviz payload does not contain usable stock nodes.");
  }

  const gainers = allStocks.filter((item) => item.change_pct > 0).slice(0, limit);
  const losers = allStocks
    .filter((item) => item.change_pct < 0)
    .sort((left, right) => left.change_pct - right.change_pct)
    .slice(0, limit);
  const unchanged = allStocks
    .filter((item) => item.change_pct === 0)
    .sort((left, right) => left.ticker.localeCompare(right.ticker))
    .slice(0, limit);

  const result = {
    dataset: "finviz_map",
    fetch_time: fetchTime,
    source: "finviz.com/api/map_perf.ashx",
    view: normalizedView,
    view_code: FINVIZ_VIEW_TYPES[normalizedView],
    period: normalizedPeriod,
    period_code: FINVIZ_PERIOD_TYPES[normalizedPeriod],
    total_count: allStocks.length,
    gainers_count: gainers.length,
    losers_count: losers.length,
    unchanged_count: unchanged.length,
    gainers,
    losers,
    unchanged,
    units: {
      change_pct: "%",
    },
  };
  if (includeAll) {
    result.all_stocks = allStocks;
  }
  return result;
}

function collectDapanyuntuLeaves(node, ancestors = []) {
  if (!node || typeof node !== "object") {
    return [];
  }
  const name = String(node.name ?? "").trim();
  const nextAncestors = name === "" ? ancestors : [...ancestors, name];
  const children = Array.isArray(node.children) ? node.children : [];
  if (children.length === 0) {
    const change = asNumber(node.condition);
    if (change === null) {
      return [
        {
          name,
          id: String(node.id ?? ""),
          change_pct: null,
          scale: asNumber(node.scale) ?? 0,
          sector_path: ancestors,
        },
      ];
    }
    return [
      {
        name,
        id: String(node.id ?? ""),
        change_pct: change,
        scale: asNumber(node.scale) ?? 0,
        sector_path: ancestors,
      },
    ];
  }

  return children.flatMap((child) => collectDapanyuntuLeaves(child, nextAncestors));
}

export function summarizeDapanyuntuMapPayload(
  payload,
  { code = "global", limit = 20, fetchTime = timestampNow() } = {},
) {
  assertPositiveInteger(limit, "limit");
  const root = payload?.data;
  if (!root || typeof root !== "object" || Array.isArray(root)) {
    throw new Error("Dapanyuntu payload does not contain a valid map tree.");
  }

  const leaves = collectDapanyuntuLeaves(root);
  if (leaves.length === 0) {
    throw new Error("Dapanyuntu map tree does not contain usable leaf nodes.");
  }

  const result = {
    dataset: "dapanyuntu_map",
    fetch_time: fetchTime,
    source: "data.dapanyuntu.com/dpyt/getMapData",
    code,
    root_name: String(root.name ?? ""),
    leaf_count: leaves.length,
    largest_nodes: [...leaves]
      .sort((left, right) => right.scale - left.scale)
      .slice(0, limit)
      .map(({ name, id, scale, sector_path }) => ({
        name,
        id,
        scale,
        sector_path,
      })),
    units: {
      scale: "market_cap_or_weight",
    },
  };
  const leavesWithChange = leaves.filter((item) => item.change_pct !== null);
  if (leavesWithChange.length > 0) {
    result.has_change_pct = true;
    result.top_movers = [...leavesWithChange]
      .sort((left, right) => right.change_pct - left.change_pct)
      .slice(0, limit)
      .map(({ name, id, change_pct, scale, sector_path }) => ({
        name,
        id,
        change_pct,
        scale,
        sector_path,
      }));
    result.bottom_movers = [...leavesWithChange]
      .sort((left, right) => left.change_pct - right.change_pct)
      .slice(0, limit)
      .map(({ name, id, change_pct, scale, sector_path }) => ({
        name,
        id,
        change_pct,
        scale,
        sector_path,
      }));
    result.units.change_pct = "%";
  } else {
    result.has_change_pct = false;
  }
  return result;
}

export async function fetchIndustryMa20({
  page = 0,
  includeMatrix = true,
  fetchImpl = fetch,
} = {}) {
  const payload = await readJson(buildUrl(INDUSTRY_MA20_API, { page }), {
    fetchImpl,
    headers: {
      "user-agent": DEFAULT_USER_AGENT,
      accept: "application/json, text/plain, */*",
      origin: "https://dapanyuntu.com",
      referer: "https://dapanyuntu.com/",
      "x-requested-with": "XMLHttpRequest",
    },
  });
  return parseIndustryMa20Payload(payload, { page, includeMatrix });
}

export async function fetchFinvizMap({
  view = "sp500",
  period = "1d",
  limit = 20,
  includeAll = false,
  fetchImpl = fetch,
} = {}) {
  const normalizedView = validateFinvizView(view);
  const normalizedPeriod = validateFinvizPeriod(period);
  const payload = await readJson(
    buildUrl(FINVIZ_MAP_API, {
      t: FINVIZ_VIEW_TYPES[normalizedView],
      st: FINVIZ_PERIOD_TYPES[normalizedPeriod],
    }),
    {
      fetchImpl,
      headers: {
        "user-agent": DEFAULT_USER_AGENT,
        accept: "*/*",
        referer: "https://finviz.com/map.ashx",
      },
    },
  );
  return parseFinvizMapPayload(payload, {
    view: normalizedView,
    period: normalizedPeriod,
    limit,
    includeAll,
  });
}

export async function fetchDapanyuntuMap({
  code = "global",
  limit = 20,
  fetchImpl = fetch,
  cookieHeader = process.env.OPENCLAW_DAPANYUNTU_COOKIE ?? "",
} = {}) {
  const headers = {
    "user-agent": DEFAULT_USER_AGENT,
    accept: "application/json, text/plain, */*",
    origin: "https://dapanyuntu.com",
    referer: "https://dapanyuntu.com/",
    "x-requested-with": "XMLHttpRequest",
  };
  if (cookieHeader.trim() !== "") {
    headers.cookie = cookieHeader.trim();
  }

  try {
    const payload = await readJson(buildUrl(DAPANYUNTU_MAP_API, { code }), {
      fetchImpl,
      headers,
    });
    return summarizeDapanyuntuMapPayload(payload, { code, limit });
  } catch (error) {
    throw new Error(
      `Failed to fetch dapanyuntu map for code=${code}. Upstream currently requires a working anonymous auth path or cookies. Set OPENCLAW_DAPANYUNTU_COOKIE if you have a valid browser cookie header. Cause: ${error.message}`,
      { cause: error },
    );
  }
}

function usage() {
  return `Usage:
  node .agents/skills/market-heatmap-sources/scripts/fetch-market-heatmaps.mjs industry-ma20 [--page N] [--no-matrix] [--output path]
  node .agents/skills/market-heatmap-sources/scripts/fetch-market-heatmaps.mjs finviz-map [--view sp500] [--period 1d] [--limit N] [--include-all] [--output path]
  node .agents/skills/market-heatmap-sources/scripts/fetch-market-heatmaps.mjs dapanyuntu-map [--code global] [--limit N] [--output path]
`;
}

async function writeOutput(outputPath, payload) {
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await fs.writeFile(outputPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
}

function parseIntegerFlag(value, flagName) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isInteger(parsed)) {
    throw new Error(`${flagName} must be an integer.`);
  }
  return parsed;
}

export async function runCli(argv = process.argv.slice(2)) {
  const [command, ...rest] = argv;
  if (!command || command === "--help" || command === "-h") {
    process.stdout.write(usage());
    return 0;
  }

  if (command === "industry-ma20") {
    const { values } = parseArgs({
      args: rest,
      options: {
        page: { type: "string", default: "0" },
        "no-matrix": { type: "boolean", default: false },
        output: { type: "string" },
      },
      allowPositionals: false,
    });
    const payload = await fetchIndustryMa20({
      page: parseIntegerFlag(values.page, "--page"),
      includeMatrix: !values["no-matrix"],
    });
    if (values.output) {
      await writeOutput(values.output, payload);
    }
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    return 0;
  }

  if (command === "finviz-map") {
    const { values } = parseArgs({
      args: rest,
      options: {
        view: { type: "string", default: "sp500" },
        period: { type: "string", default: "1d" },
        limit: { type: "string", default: "20" },
        "include-all": { type: "boolean", default: false },
        output: { type: "string" },
      },
      allowPositionals: false,
    });
    const payload = await fetchFinvizMap({
      view: values.view,
      period: values.period,
      limit: parseIntegerFlag(values.limit, "--limit"),
      includeAll: values["include-all"],
    });
    if (values.output) {
      await writeOutput(values.output, payload);
    }
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    return 0;
  }

  if (command === "dapanyuntu-map") {
    const { values } = parseArgs({
      args: rest,
      options: {
        code: { type: "string", default: "global" },
        limit: { type: "string", default: "20" },
        output: { type: "string" },
      },
      allowPositionals: false,
    });
    const payload = await fetchDapanyuntuMap({
      code: values.code,
      limit: parseIntegerFlag(values.limit, "--limit"),
    });
    if (values.output) {
      await writeOutput(values.output, payload);
    }
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    return 0;
  }

  throw new Error(`Unknown command: ${command}`);
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  runCli().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  });
}
