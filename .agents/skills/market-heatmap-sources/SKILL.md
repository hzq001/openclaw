---
name: market-heatmap-sources
description: Use when extracting market heatmap snapshots from dapanyuntu or Finviz, especially for A-share industry MA20, dapanyuntu market maps, or Finviz heatmap gainers and losers.
---

# Market Heatmap Sources

## Overview

用仓库内脚本抓 3 类热力图数据：

- `industry-ma20`：`sckd.dapanyuntu.com` 行业 MA20 占比
- `dapanyuntu-map`：`dapanyuntu.com` 当前云图树摘要
- `finviz-map`：`finviz.com` 热力图涨跌分布

脚本入口：

```bash
node .agents/skills/market-heatmap-sources/scripts/fetch-market-heatmaps.mjs <command> [options]
```

## Commands

### 行业 MA20

```bash
node .agents/skills/market-heatmap-sources/scripts/fetch-market-heatmaps.mjs industry-ma20 --page 0
node .agents/skills/market-heatmap-sources/scripts/fetch-market-heatmaps.mjs industry-ma20 --page 0 --no-matrix
```

### Finviz 云图

```bash
node .agents/skills/market-heatmap-sources/scripts/fetch-market-heatmaps.mjs finviz-map --view sp500 --period 1d
node .agents/skills/market-heatmap-sources/scripts/fetch-market-heatmaps.mjs finviz-map --view nasdaq --period 1w --limit 30
```

### 大盘云图

```bash
node .agents/skills/market-heatmap-sources/scripts/fetch-market-heatmaps.mjs dapanyuntu-map --code global
```

## Notes

- 默认输出 JSON 到标准输出；加 `--output <path>` 会同时写文件。
- `dapanyuntu-map` 依赖主站当前匿名访问链路，现网可能返回 `403`。脚本会保留上游错误并提示可能需要手工 cookie 或等待上游恢复。
- 需要查看接口现状和已确认坑点时，再读 `references/apis.md`。
