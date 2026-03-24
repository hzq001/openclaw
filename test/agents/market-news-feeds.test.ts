import { describe, expect, it } from "vitest";
import {
  buildClsRequestParams,
  parseClsPayload,
  parseJin10Payload,
  filterNewsItems,
  mergeNewsFeeds,
} from "../../.agents/skills/market-news-feeds/scripts/fetch-market-news-feeds.mjs";

describe("market-news-feeds parseJin10Payload", () => {
  it("maps jin10 payload items into the normalized shape", () => {
    const result = parseJin10Payload({
      status: 200,
      message: "OK",
      data: [
        {
          id: "20260324080620198800",
          time: "2026-03-24 08:06:20",
          important: 1,
          channel: [1, 3],
          data: {
            title: "",
            content: "<b>澳大利亚总理</b>：欢迎协议达成&nbsp;",
          },
        },
      ],
    });

    expect(result).toEqual([
      {
        id: "20260324080620198800",
        time: "2026-03-24 08:06:20",
        timestamp_ms: Date.parse("2026-03-24T08:06:20+08:00"),
        title: "",
        content: "澳大利亚总理：欢迎协议达成",
        important: 1,
        channels: [1, 3],
        source: "jin10",
      },
    ]);
  });

  it("skips invalid or contentless items", () => {
    expect(
      parseJin10Payload({
        data: [
          { id: "", time: "2026-03-24 08:06:20", data: { content: "x" } },
          { id: "1", time: "2026-03-24 08:06:20", data: { content: "" } },
        ],
      }),
    ).toEqual([]);
  });
});

describe("market-news-feeds buildClsRequestParams", () => {
  it("generates the expected cls sign", () => {
    expect(
      buildClsRequestParams({
        lastTime: 1_730_000_000,
        rn: 20,
      }).sign,
    ).toBe("c264de3de8b012b4ef3021e2e150ff74");
  });
});

describe("market-news-feeds parseClsPayload", () => {
  it("parses cls dictionary payloads and normalizes importance", () => {
    const result = parseClsPayload({
      l: {
        "2322275": {
          id: 2322275,
          title: "",
          content: "财联社3月24日电，MSCI亚太指数上涨1%至232.27点。",
          brief: "财联社3月24日电，MSCI亚太指数上涨1%至232.27点。",
          ctime: 1_774_310_443,
          level: "B",
        },
      },
    });

    expect(result).toEqual([
      {
        id: "2322275",
        time: "2026-03-24 08:00:43",
        timestamp_ms: 1_774_310_443_000,
        title: "",
        content: "财联社3月24日电，MSCI亚太指数上涨1%至232.27点。",
        important: 1,
        channels: [0],
        source: "cls",
      },
    ]);
  });

  it("supports nested roll_data payloads and skips placeholder rows", () => {
    const result = parseClsPayload({
      data: {
        roll_data: [
          { id: 1, ctime: 1_774_310_443 },
          {
            id: 2,
            title: "<b>标题</b>",
            content: "<p>正文&nbsp;</p>",
            ctime: 1_774_310_500,
            level: "C",
          },
        ],
      },
    });

    expect(result).toEqual([
      {
        id: "2",
        time: "2026-03-24 08:01:40",
        timestamp_ms: 1_774_310_500_000,
        title: "标题",
        content: "正文",
        important: 0,
        channels: [0],
        source: "cls",
      },
    ]);
  });
});

describe("market-news-feeds filterNewsItems", () => {
  const items = [
    {
      id: "1",
      time: "2026-03-24 08:01:40",
      timestamp_ms: 1_774_310_500_000,
      title: "",
      content: "A",
      important: 0,
      channels: [0],
      source: "cls",
    },
    {
      id: "2",
      time: "2026-03-24 08:02:40",
      timestamp_ms: 1_774_310_560_000,
      title: "",
      content: "B",
      important: 1,
      channels: [1],
      source: "jin10",
    },
  ];

  it("keeps only important items when requested", () => {
    expect(filterNewsItems(items, { importantOnly: true, limit: 20 })).toEqual([items[1]]);
  });

  it("sorts by newest first and respects limit", () => {
    expect(filterNewsItems(items, { importantOnly: false, limit: 1 })).toEqual([items[1]]);
  });
});

describe("market-news-feeds mergeNewsFeeds", () => {
  it("merges multiple feeds and keeps source counts", () => {
    const result = mergeNewsFeeds({
      jin10: [
        {
          id: "j1",
          time: "2026-03-24 08:02:40",
          timestamp_ms: 1_774_310_560_000,
          title: "",
          content: "J",
          important: 1,
          channels: [1],
          source: "jin10",
        },
      ],
      cls: [
        {
          id: "c1",
          time: "2026-03-24 08:01:40",
          timestamp_ms: 1_774_310_500_000,
          title: "",
          content: "C",
          important: 0,
          channels: [0],
          source: "cls",
        },
      ],
    });

    expect(result.count).toBe(2);
    expect(result.counts_by_source).toEqual({ jin10: 1, cls: 1 });
    expect(result.items.map((item) => item.id)).toEqual(["j1", "c1"]);
  });
});
