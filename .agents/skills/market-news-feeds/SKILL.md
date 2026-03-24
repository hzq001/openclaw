---
name: market-news-feeds
description: Use when fetching latest market news flashes from Jin10 or CLS, especially for normalized Jin10 fast news, CLS telegraph updates, or combined latest market news feeds.
---

# Market News Feeds

## Overview

用仓库内脚本抓取并标准化两类快讯源：

- `jin10-latest`：金十最新快讯
- `cls-latest`：财联社电报快讯
- `all-latest`：聚合两路快讯

脚本入口：

```bash
node .agents/skills/market-news-feeds/scripts/fetch-market-news-feeds.mjs <command> [options]
```

## Commands

### 金十

```bash
node .agents/skills/market-news-feeds/scripts/fetch-market-news-feeds.mjs jin10-latest --limit 20
node .agents/skills/market-news-feeds/scripts/fetch-market-news-feeds.mjs jin10-latest --limit 20 --important-only
```

### 财联社

```bash
node .agents/skills/market-news-feeds/scripts/fetch-market-news-feeds.mjs cls-latest --limit 20
node .agents/skills/market-news-feeds/scripts/fetch-market-news-feeds.mjs cls-latest --lookback-seconds 600 --important-only
```

### 聚合

```bash
node .agents/skills/market-news-feeds/scripts/fetch-market-news-feeds.mjs all-latest --limit 20
```

## Output

- 默认输出 JSON 到标准输出。
- 追加 `--output <path>` 会同时写文件。
- 每条消息统一为：
  - `id`
  - `time`
  - `timestamp_ms`
  - `title`
  - `content`
  - `important`
  - `channels`
  - `source`

## Notes

- 金十第一版只走 HTTP 最新快讯接口，不接 WebSocket。
- 财联社使用签名增量接口，`lastTime` 需要贴近当前时间窗口；若窗口过大，上游可能只返回占位结构或空集。
- 需要查看接口现状和已确认坑点时，再读 `references/apis.md`。
