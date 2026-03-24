# APIs

## 当前接口

- `industry-ma20`
  - 页面：`https://sckd.dapanyuntu.com`
  - 接口：`https://sckd.dapanyuntu.com/api/api/industry_ma20_analysis_page?page=<n>`
- `dapanyuntu-map`
  - 页面：`https://dapanyuntu.com`
  - 页面公开 JS 当前使用：`https://data.dapanyuntu.com/dpyt/getMapData?code=<code>`
- `finviz-map`
  - 页面：`https://finviz.com/map.ashx`
  - 接口：`https://finviz.com/api/map_perf.ashx?t=<view>&st=<period>`

## 已确认坑点

- `https://www.dapanyuntu.com` 当前证书与主机名不匹配，直接访问可能触发 TLS 校验失败；优先使用 `https://dapanyuntu.com`。
- `https://auth.dapanyuntu.com/auth` 在 2026-03-24 实测返回 `502 Bad Gateway`。
- `https://data.dapanyuntu.com/dpyt/getMapData?code=global` 在无额外鉴权状态下，2026-03-24 实测返回 `403 Forbidden`。
- `sckd.dapanyuntu.com` 的行业 MA20 JSON 接口在 2026-03-24 实测可直接访问。
- `finviz.com/api/map_perf.ashx` 在 2026-03-24 实测可直接访问，但建议保留 `Referer: https://finviz.com/map.ashx`。
