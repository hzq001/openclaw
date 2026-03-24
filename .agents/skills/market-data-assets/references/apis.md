# Market Data Assets APIs

## Commodity Futures / Spot

- 运行层使用 `python3` + `akshare`
- 当前本机已验证函数存在：
  - `ak.futures_zh_realtime`
  - `ak.futures_spot_price_daily`
  - `ak.spot_quotations_sge`
- 当前本机 `akshare` 版本：`1.18.44`

已知点：

- `futures_spot_price_daily` 可能因为 AkShare 中文品种映射不全输出 `is not in list`，脚本内已做一次映射补丁重试。
- 商品支持列表当前只覆盖：
  - `沪铜`
  - `沪金`
  - `沪银`
  - `碳酸锂`
  - `沪锡`

## Tungsten

### 曲合期货

- URL：`https://www.quheqihuo.com/dz/js-c62.html`
- 当前现网页是静态表格，核心字段：
  - `名称`
  - `地区`
  - `规格`
  - `价格`
  - `单位`
  - `报价时间`

### 金投网

- 列表页：`https://jiage.cngold.org/jinshuwu/`
- 详情页模式：`https://jiage.cngold.org/c/YYYY-MM-DD/...`
- 当前列表页链接标题形态是：
  - `（2026年3月23日）今天钨价格行情查询`
- 详情页当前也是 HTML 表格，可直接抽 `table`

## Glyphosate

- URL：`https://www.baiinfo.com/chucaoji/otherherbicide`
- 当前站点是 Nuxt 页面，草甘膦快照文本嵌在页面 HTML 里，不适合依赖 `.content` 这类前端类名。
- 目前脚本按文本片段正则抽取：
  - `3月23日，草甘膦市场均价26789元/吨，较上一工作日持平。`

如果后续页面切成纯客户端渲染，应该把 `glyphosate-price` 升级为浏览器抓取，而不是继续硬堆正则。
