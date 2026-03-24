import { describe, expect, it } from "vitest";
import {
  parseCngoldCandidates,
  parseGlyphosateSnapshotText,
  parseQuheqihuoEntries,
  parseSymbolsList,
  validateCommodityType,
} from "../../.agents/skills/market-data-assets/scripts/fetch-market-data-assets.mjs";

describe("market-data-assets validateCommodityType", () => {
  it("accepts supported commodity data types and normalizes case", () => {
    expect(validateCommodityType("ALL")).toBe("all");
    expect(validateCommodityType("spot")).toBe("spot");
  });

  it("rejects unsupported commodity data types", () => {
    expect(() => validateCommodityType("history")).toThrow(/type/i);
  });
});

describe("market-data-assets parseSymbolsList", () => {
  it("splits comma-separated symbols and trims blanks", () => {
    expect(parseSymbolsList(" 沪锡, 碳酸锂 ,沪金 ")).toEqual(["沪锡", "碳酸锂", "沪金"]);
  });

  it("returns an empty list for blank input", () => {
    expect(parseSymbolsList("  ,  ")).toEqual([]);
  });
});

describe("market-data-assets parseGlyphosateSnapshotText", () => {
  it("parses the baiinfo glyphosate snapshot into a normalized record", () => {
    const result = parseGlyphosateSnapshotText(
      "3月24日，草甘膦市场均价24500元/吨，较上一工作日上涨200元/吨。",
      {
        today: new Date("2026-03-24T08:00:00+08:00"),
        sourceUrl: "https://www.baiinfo.com/chucaoji/otherherbicide",
      },
    );

    expect(result).toEqual({
      quote_date: "2026-03-24",
      title: "百川盈孚草甘膦市场快照",
      product_name: "草甘膦",
      metric_name: "市场均价",
      price: 24500,
      price_unit: "元/吨",
      change_type: "up",
      change_value: 200,
      commentary: "3月24日，草甘膦市场均价24500元/吨，较上一工作日上涨200元/吨。",
      source_url: "https://www.baiinfo.com/chucaoji/otherherbicide",
    });
  });

  it("supports flat day text", () => {
    expect(
      parseGlyphosateSnapshotText("3月24日，草甘膦市场均价24500元/吨，较上一工作日持平。", {
        today: new Date("2026-03-24T08:00:00+08:00"),
        sourceUrl: "https://www.baiinfo.com/chucaoji/otherherbicide",
      }).change_type,
    ).toBe("flat");
  });
});

describe("market-data-assets parseCngoldCandidates", () => {
  it("extracts tungsten article links and sorts them by date descending", () => {
    const result = parseCngoldCandidates(`
      <html>
        <body>
          <a href="/c/2026-03-23/c1010101.html">钨价格行情（2026年3月23日）</a>
          <a href="/c/2026-03-24/c2020202.html">钨价格行情（2026年3月24日）</a>
          <a href="/c/2026-03-21/c3030303.html">其他金属行情（2026年3月21日）</a>
        </body>
      </html>
    `);

    expect(result).toEqual([
      {
        quote_date: "2026-03-24",
        title: "钨价格行情（2026年3月24日）",
        source_url: "https://jiage.cngold.org/c/2026-03-24/c2020202.html",
      },
      {
        quote_date: "2026-03-23",
        title: "钨价格行情（2026年3月23日）",
        source_url: "https://jiage.cngold.org/c/2026-03-23/c1010101.html",
      },
    ]);
  });
});

describe("market-data-assets parseQuheqihuoEntries", () => {
  it("extracts the tungsten table title and rows from the page", () => {
    const result = parseQuheqihuoEntries(
      `
      <html>
        <head><title>钨价格行情_曲合期货网</title></head>
        <body>
          <div class="data-box">
            <table>
              <tr><th>品名</th><th>价格</th></tr>
              <tr><td>APT</td><td>178000</td></tr>
              <tr><td>黑钨精矿</td><td>121500</td></tr>
            </table>
          </div>
        </body>
      </html>
      `,
      {
        fetchDate: "2026-03-24",
        sourceUrl: "https://www.quheqihuo.com/dz/js-c62.html",
      },
    );

    expect(result).toEqual([
      {
        quote_date: "2026-03-24",
        title: "钨价格行情_曲合期货网",
        source_url: "https://www.quheqihuo.com/dz/js-c62.html",
        table_headers: ["品名", "价格"],
        table_rows: [
          ["APT", "178000"],
          ["黑钨精矿", "121500"],
        ],
      },
    ]);
  });
});
