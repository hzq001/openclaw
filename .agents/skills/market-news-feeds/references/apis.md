# APIs

## 当前接口

- Jin10
  - 页面：`https://www.jin10.com/`
  - HTTP 快讯：`https://flash-api.jin10.com/get_flash_list?channel=-8200&vip=1`
  - 配置脚本：`https://www.jin10.com/new/config.js?t=1`

- CLS
  - 页面：`https://www.cls.cn/telegraph`
  - 增量接口：`https://www.cls.cn/nodeapi/refreshTelegraphList`
  - 关键参数：`app=CailianpressWeb`、`os=web`、`sv=8.4.6`、`lastTime`、`rn`、`sign`
  - 签名算法：`md5(sha1(sorted_query_string))`

## 已确认坑点

- 金十在 2026-03-24 实测，HTTP 快讯接口可直接访问并返回完整列表。
- 金十前端仍暴露 `news2` / `vip_news2` WS 地址，但第一版 skill 不依赖 WS。
- 财联社增量接口在 2026-03-24 实测可访问，但 `lastTime` 必须贴近当前时间窗口。
- 财联社当 `lastTime=0` 或窗口过旧时，可能只返回空 `l` 或占位数据，不适合作为“最新快讯”抓取方式。
