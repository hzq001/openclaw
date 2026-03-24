---
name: market-data-assets
description: Use when fetching commodity futures, spot price snapshots, tungsten price tables, or glyphosate market price text for market analysis.
---

# Market Data Assets

## Overview

用仓库内脚本抓 4 类资产与产业价格数据：

- `commodity-futures`：单个商品期货/现货快照
- `commodity-multi`：多个商品批量快照
- `tungsten-price`：钨价表格
- `glyphosate-price`：草甘膦市场均价快照

脚本入口：

```bash
node .agents/skills/market-data-assets/scripts/fetch-market-data-assets.mjs <command> [options]
```

## Commands

### 商品快照

```bash
node .agents/skills/market-data-assets/scripts/fetch-market-data-assets.mjs commodity-futures --symbol 沪锡 --type all
node .agents/skills/market-data-assets/scripts/fetch-market-data-assets.mjs commodity-futures --symbol 沪金 --type spot --include-sge
node .agents/skills/market-data-assets/scripts/fetch-market-data-assets.mjs commodity-multi --symbols 沪锡,碳酸锂 --type futures
```

### 钨价

```bash
node .agents/skills/market-data-assets/scripts/fetch-market-data-assets.mjs tungsten-price --source quheqihuo
node .agents/skills/market-data-assets/scripts/fetch-market-data-assets.mjs tungsten-price --source cngold --days 3
```

### 草甘膦

```bash
node .agents/skills/market-data-assets/scripts/fetch-market-data-assets.mjs glyphosate-price
```

## Output

- 默认输出 JSON 到标准输出。
- 追加 `--output <path>` 会同时写文件。
- 商品快照输出包含：
  - `requested_symbols`
  - `data_type`
  - `commodities`
- 钨价和草甘膦输出包含：
  - `source`
  - `fetch_time`
  - `count`
  - `list`

## Notes

- 商品快照依赖本机可用的 `python3` 和 `akshare`。
- `glyphosate-price` 当前走百川盈孚页面内嵌文本抽取，不依赖页面可见 DOM 结构。
- 需要查看上游接口现状和已确认坑点时，再读 `references/apis.md`。
