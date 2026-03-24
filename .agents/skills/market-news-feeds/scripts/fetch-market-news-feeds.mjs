#!/usr/bin/env node

import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";

const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

const JIN10_API_URL = "https://flash-api.jin10.com/get_flash_list";
const CLS_API_URL = "https://www.cls.cn/nodeapi/refreshTelegraphList";

const HTML_TAG_PATTERN = /<[^>]+>/g;

function timestampNow() {
  return new Date().toISOString();
}

function sanitizeMessageText(text) {
  const value = String(text ?? "")
    .replaceAll("&nbsp;", " ")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'");
  return value.replaceAll(HTML_TAG_PATTERN, "").replaceAll(/\s+/g, " ").trim();
}

function parseChinaTimeToTimestampMs(timeText) {
  const value = String(timeText ?? "").trim();
  if (value === "") {
    return 0;
  }
  const isoLike = value.replace(" ", "T");
  const timestamp = Date.parse(`${isoLike}+08:00`);
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function formatUnixSecondsAsChinaTime(seconds) {
  if (!Number.isFinite(seconds)) {
    return "";
  }
  const formatter = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  return formatter.format(new Date(seconds * 1000)).replace(",", "");
}

function assertPositiveInteger(value, fieldName) {
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${fieldName} must be a positive integer.`);
  }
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

/**
 * 生成财联社增量接口请求参数。
 *
 * 参数:
 * - options.lastTime: 增量起点时间戳（秒）。
 * - options.rn: 单次请求条数。
 *
 * 返回值:
 * - 含 `sign` 的完整参数对象。
 */
export function buildClsRequestParams({ lastTime, rn = 20 }) {
  assertPositiveInteger(rn, "rn");
  const params = {
    app: "CailianpressWeb",
    lastTime: Number(lastTime),
    os: "web",
    rn,
    sv: "8.4.6",
  };
  const sorted = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join("&");
  const sha1 = crypto.createHash("sha1").update(sorted).digest("hex");
  return {
    ...params,
    sign: crypto.createHash("md5").update(sha1).digest("hex"),
  };
}

function normalizeJin10Item(item) {
  const id = String(item?.id ?? "").trim();
  const time = String(item?.time ?? "").trim();
  const data = item?.data && typeof item.data === "object" ? item.data : {};
  const title = sanitizeMessageText(data.title ?? "");
  const content = sanitizeMessageText(data.content ?? "");
  if (id === "" || content === "") {
    return null;
  }
  const important = Number.parseInt(String(item?.important ?? 0), 10) || 0;
  const channels = Array.isArray(item?.channel)
    ? item.channel.filter((entry) => Number.isInteger(entry))
    : [];
  return {
    id,
    time,
    timestamp_ms: parseChinaTimeToTimestampMs(time),
    title,
    content,
    important,
    channels,
    source: "jin10",
  };
}

/**
 * 解析金十 HTTP 快讯返回。
 *
 * 参数:
 * - payload: 金十接口返回的 JSON。
 *
 * 返回值:
 * - 统一快讯数组。
 */
export function parseJin10Payload(payload) {
  const items = Array.isArray(payload?.data) ? payload.data : [];
  return items.map(normalizeJin10Item).filter(Boolean);
}

function extractClsItems(payload) {
  if (payload?.l && typeof payload.l === "object" && !Array.isArray(payload.l)) {
    return Object.values(payload.l);
  }
  if (Array.isArray(payload?.data?.l)) {
    return payload.data.l;
  }
  if (payload?.data?.l && typeof payload.data.l === "object" && !Array.isArray(payload.data.l)) {
    return Object.values(payload.data.l);
  }
  if (Array.isArray(payload?.data?.roll_data)) {
    return payload.data.roll_data;
  }
  return [];
}

function normalizeClsItem(item) {
  const id = String(item?.id ?? "").trim();
  const content = sanitizeMessageText(item?.brief ?? item?.content ?? item?.title ?? "");
  const title = sanitizeMessageText(item?.title ?? "");
  const ctime = Number(item?.ctime);
  if (id === "" || content === "") {
    return null;
  }
  const level = String(item?.level ?? "").toUpperCase();
  return {
    id,
    time: formatUnixSecondsAsChinaTime(ctime),
    timestamp_ms: Number.isFinite(ctime) ? ctime * 1000 : 0,
    title,
    content,
    important: level === "A" || level === "B" ? 1 : 0,
    channels: [0],
    source: "cls",
  };
}

/**
 * 解析财联社增量接口返回。
 *
 * 参数:
 * - payload: 财联社接口返回的 JSON。
 *
 * 返回值:
 * - 统一快讯数组。
 */
export function parseClsPayload(payload) {
  return extractClsItems(payload).map(normalizeClsItem).filter(Boolean);
}

/**
 * 对标准化快讯做排序与筛选。
 *
 * 参数:
 * - items: 统一快讯数组。
 * - options.importantOnly: 是否只保留重要快讯。
 * - options.limit: 返回条数上限。
 *
 * 返回值:
 * - 过滤后的统一快讯数组。
 */
export function filterNewsItems(items, { importantOnly = false, limit = 20 }) {
  assertPositiveInteger(limit, "limit");
  const filtered = importantOnly ? items.filter((item) => item.important > 0) : [...items];
  return filtered
    .sort(
      (left, right) => right.timestamp_ms - left.timestamp_ms || right.id.localeCompare(left.id),
    )
    .slice(0, limit);
}

/**
 * 合并多路快讯源。
 *
 * 参数:
 * - feeds: `source -> items` 映射。
 *
 * 返回值:
 * - 聚合后的结果对象。
 */
export function mergeNewsFeeds(feeds) {
  const countsBySource = {};
  const merged = [];
  for (const [source, items] of Object.entries(feeds)) {
    countsBySource[source] = items.length;
    merged.push(...items);
  }
  return {
    dataset: "market_news_feeds",
    fetch_time: timestampNow(),
    source: "all",
    count: merged.length,
    counts_by_source: countsBySource,
    items: merged.sort(
      (left, right) => right.timestamp_ms - left.timestamp_ms || right.id.localeCompare(left.id),
    ),
  };
}

export async function fetchJin10Latest({
  limit = 20,
  importantOnly = false,
  fetchImpl = fetch,
} = {}) {
  assertPositiveInteger(limit, "limit");
  const payload = await readJson(buildUrl(JIN10_API_URL, { channel: -8200, vip: 1 }), {
    fetchImpl,
    headers: {
      origin: "https://www.jin10.com",
      referer: "https://www.jin10.com/",
      "user-agent": DEFAULT_USER_AGENT,
      "x-app-id": "bVBF4FyRTn5NJF5n",
      "x-version": "1.0.0",
    },
  });
  const items = filterNewsItems(parseJin10Payload(payload), { importantOnly, limit });
  return {
    dataset: "market_news_feeds",
    fetch_time: timestampNow(),
    source: "jin10",
    count: items.length,
    items,
  };
}

export async function fetchClsLatest({
  limit = 20,
  lookbackSeconds = 300,
  importantOnly = false,
  fetchImpl = fetch,
} = {}) {
  assertPositiveInteger(limit, "limit");
  assertPositiveInteger(lookbackSeconds, "lookbackSeconds");
  const lastTime = Math.floor(Date.now() / 1000) - lookbackSeconds;
  const params = buildClsRequestParams({
    lastTime,
    rn: Math.max(limit * 2, 20),
  });
  const payload = await readJson(buildUrl(CLS_API_URL, params), {
    fetchImpl,
    headers: {
      referer: "https://www.cls.cn/telegraph",
      "user-agent": DEFAULT_USER_AGENT,
    },
  });
  const items = filterNewsItems(parseClsPayload(payload), { importantOnly, limit });
  return {
    dataset: "market_news_feeds",
    fetch_time: timestampNow(),
    source: "cls",
    count: items.length,
    lookback_seconds: lookbackSeconds,
    items,
  };
}

export async function fetchAllLatest({
  limit = 20,
  lookbackSeconds = 300,
  importantOnly = false,
  fetchImpl = fetch,
} = {}) {
  const [jin10, cls] = await Promise.all([
    fetchJin10Latest({ limit, importantOnly, fetchImpl }),
    fetchClsLatest({ limit, lookbackSeconds, importantOnly, fetchImpl }),
  ]);
  const merged = mergeNewsFeeds({
    jin10: jin10.items,
    cls: cls.items,
  });
  return {
    ...merged,
    count: Math.min(merged.items.length, limit * 2),
    items: merged.items.slice(0, limit * 2),
  };
}

function usage() {
  return `Usage:
  node .agents/skills/market-news-feeds/scripts/fetch-market-news-feeds.mjs jin10-latest [--limit N] [--important-only] [--output path]
  node .agents/skills/market-news-feeds/scripts/fetch-market-news-feeds.mjs cls-latest [--limit N] [--lookback-seconds N] [--important-only] [--output path]
  node .agents/skills/market-news-feeds/scripts/fetch-market-news-feeds.mjs all-latest [--limit N] [--lookback-seconds N] [--important-only] [--output path]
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

function parseSharedOptions(args) {
  return parseArgs({
    args,
    options: {
      limit: { type: "string", default: "20" },
      "lookback-seconds": { type: "string", default: "300" },
      "important-only": { type: "boolean", default: false },
      output: { type: "string" },
    },
    allowPositionals: false,
  }).values;
}

export async function runCli(argv = process.argv.slice(2)) {
  const [command, ...rest] = argv;
  if (!command || command === "--help" || command === "-h") {
    process.stdout.write(usage());
    return 0;
  }

  if (command === "jin10-latest") {
    const values = parseSharedOptions(rest);
    const payload = await fetchJin10Latest({
      limit: parseIntegerFlag(values.limit, "--limit"),
      importantOnly: values["important-only"],
    });
    if (values.output) {
      await writeOutput(values.output, payload);
    }
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    return 0;
  }

  if (command === "cls-latest") {
    const values = parseSharedOptions(rest);
    const payload = await fetchClsLatest({
      limit: parseIntegerFlag(values.limit, "--limit"),
      lookbackSeconds: parseIntegerFlag(values["lookback-seconds"], "--lookback-seconds"),
      importantOnly: values["important-only"],
    });
    if (values.output) {
      await writeOutput(values.output, payload);
    }
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    return 0;
  }

  if (command === "all-latest") {
    const values = parseSharedOptions(rest);
    const payload = await fetchAllLatest({
      limit: parseIntegerFlag(values.limit, "--limit"),
      lookbackSeconds: parseIntegerFlag(values["lookback-seconds"], "--lookback-seconds"),
      importantOnly: values["important-only"],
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
