import { describe, expect, it } from "vitest";
import {
  parseFinvizMapPayload,
  parseIndustryMa20Payload,
  summarizeDapanyuntuMapPayload,
  validateFinvizPeriod,
  validateFinvizView,
} from "../../.agents/skills/market-heatmap-sources/scripts/fetch-market-heatmaps.mjs";

describe("market-heatmap-sources validateFinvizView", () => {
  it("accepts supported views and normalizes case", () => {
    expect(validateFinvizView("SP500")).toBe("sp500");
    expect(validateFinvizView("etf")).toBe("etf");
  });

  it("rejects unsupported views", () => {
    expect(() => validateFinvizView("unknown")).toThrow(/view/i);
  });
});

describe("market-heatmap-sources validateFinvizPeriod", () => {
  it("accepts supported periods and normalizes case", () => {
    expect(validateFinvizPeriod("1D")).toBe("1d");
    expect(validateFinvizPeriod("ytd")).toBe("ytd");
  });

  it("rejects unsupported periods", () => {
    expect(() => validateFinvizPeriod("2d")).toThrow(/period/i);
  });
});

describe("market-heatmap-sources parseIndustryMa20Payload", () => {
  it("builds latest ranking and matrix from the upstream payload", () => {
    const result = parseIndustryMa20Payload(
      {
        start_date: "2026-03-20",
        end_date: "2026-03-24",
        dates: ["2026-03-23", "2026-03-24"],
        industries: ["半导体", "有色金属", "银行"],
        data: [
          [0, 0, 42.5],
          [0, 1, 50],
          [0, 2, 80],
          [1, 0, 60],
          [1, 1, 35],
          [1, 2, 82],
        ],
      },
      { page: 0, includeMatrix: true, fetchTime: "2026-03-24T08:00:00Z" },
    );

    expect(result.latest_date).toBe("2026-03-24");
    expect(result.latest_ranking).toEqual([
      { industry: "银行", ma20_pct: 82 },
      { industry: "半导体", ma20_pct: 60 },
      { industry: "有色金属", ma20_pct: 35 },
    ]);
    expect(result.matrix).toEqual({
      "2026-03-23": {
        半导体: 42.5,
        有色金属: 50,
        银行: 80,
      },
      "2026-03-24": {
        半导体: 60,
        有色金属: 35,
        银行: 82,
      },
    });
  });

  it("rejects empty payloads", () => {
    expect(() =>
      parseIndustryMa20Payload(
        {
          dates: [],
          industries: [],
          data: [],
        },
        { page: 0, includeMatrix: false, fetchTime: "2026-03-24T08:00:00Z" },
      ),
    ).toThrow(/empty/i);
  });
});

describe("market-heatmap-sources parseFinvizMapPayload", () => {
  it("splits gainers, losers, and unchanged records", () => {
    const result = parseFinvizMapPayload(
      {
        nodes: {
          NVDA: 3.2,
          TSLA: -1.7,
          MSFT: 0,
          AMD: 5.1,
          INTC: -4.4,
        },
      },
      {
        view: "nasdaq",
        period: "1d",
        limit: 2,
        includeAll: false,
        fetchTime: "2026-03-24T08:00:00Z",
      },
    );

    expect(result.total_count).toBe(5);
    expect(result.gainers).toEqual([
      { ticker: "AMD", change_pct: 5.1 },
      { ticker: "NVDA", change_pct: 3.2 },
    ]);
    expect(result.losers).toEqual([
      { ticker: "INTC", change_pct: -4.4 },
      { ticker: "TSLA", change_pct: -1.7 },
    ]);
    expect(result.unchanged).toEqual([{ ticker: "MSFT", change_pct: 0 }]);
  });

  it("can include the full sorted list when requested", () => {
    const result = parseFinvizMapPayload(
      {
        nodes: {
          AAA: 1,
          BBB: -2,
          CCC: 0.5,
        },
      },
      {
        view: "sp500",
        period: "1w",
        limit: 5,
        includeAll: true,
        fetchTime: "2026-03-24T08:00:00Z",
      },
    );

    expect(result.all_stocks).toEqual([
      { ticker: "AAA", change_pct: 1 },
      { ticker: "CCC", change_pct: 0.5 },
      { ticker: "BBB", change_pct: -2 },
    ]);
  });
});

describe("market-heatmap-sources summarizeDapanyuntuMapPayload", () => {
  it("flattens tree leaves and returns top and bottom movers", () => {
    const result = summarizeDapanyuntuMapPayload(
      {
        data: {
          name: "A股",
          id: "global",
          children: [
            {
              name: "科技",
              id: "tech",
              children: [
                { name: "中芯国际", id: "688981.SH", condition: 4.8, scale: 100 },
                { name: "寒武纪", id: "688256.SH", condition: -2.1, scale: 90 },
              ],
            },
            {
              name: "金融",
              id: "finance",
              children: [
                { name: "招商银行", id: "600036.SH", condition: 1.2, scale: 88 },
                { name: "中国平安", id: "601318.SH", condition: -3.7, scale: 77 },
              ],
            },
          ],
        },
      },
      {
        code: "global",
        limit: 2,
        fetchTime: "2026-03-24T08:00:00Z",
      },
    );

    expect(result.leaf_count).toBe(4);
    expect(result.top_movers).toEqual([
      {
        name: "中芯国际",
        id: "688981.SH",
        change_pct: 4.8,
        scale: 100,
        sector_path: ["A股", "科技"],
      },
      {
        name: "招商银行",
        id: "600036.SH",
        change_pct: 1.2,
        scale: 88,
        sector_path: ["A股", "金融"],
      },
    ]);
    expect(result.bottom_movers).toEqual([
      {
        name: "中国平安",
        id: "601318.SH",
        change_pct: -3.7,
        scale: 77,
        sector_path: ["A股", "金融"],
      },
      {
        name: "寒武纪",
        id: "688256.SH",
        change_pct: -2.1,
        scale: 90,
        sector_path: ["A股", "科技"],
      },
    ]);
  });

  it("rejects payloads without a root map tree", () => {
    expect(() =>
      summarizeDapanyuntuMapPayload(
        { data: null },
        {
          code: "global",
          limit: 20,
          fetchTime: "2026-03-24T08:00:00Z",
        },
      ),
    ).toThrow(/tree/i);
  });

  it("falls back to largest nodes when the upstream tree only exposes scale", () => {
    const result = summarizeDapanyuntuMapPayload(
      {
        data: {
          name: "A股",
          id: "global",
          children: [
            {
              name: "银行",
              id: "bank",
              children: [
                { name: "工商银行", id: "601398.SH", scale: 28405.58 },
                { name: "农业银行", id: "601288.SH", scale: 27018.69 },
              ],
            },
          ],
        },
      },
      {
        code: "global",
        limit: 2,
        fetchTime: "2026-03-24T08:00:00Z",
      },
    );

    expect(result.has_change_pct).toBe(false);
    expect(result.largest_nodes).toEqual([
      { name: "工商银行", id: "601398.SH", scale: 28405.58, sector_path: ["A股", "银行"] },
      { name: "农业银行", id: "601288.SH", scale: 27018.69, sector_path: ["A股", "银行"] },
    ]);
    expect(result.top_movers).toBeUndefined();
    expect(result.bottom_movers).toBeUndefined();
  });
});
