# 线条小狗图片素材

本目录的 14 张 PNG 来自用户提供的 `D:\AI\public\assets\dogs`，按原文件名复制，
未改名、未裁剪、未抠图、未改色、未压缩重编码。

## 文件与页面位置

| 文件 | 页面位置 |
| --- | --- |
| `nav-home-normal.png` / `nav-home-active.png` | 底部导航「首页」未选中 / 选中 |
| `nav-diary-normal.png` / `nav-diary-active.png` | 底部导航「每日记账」未选中 / 选中 |
| `nav-statistics-normal.png` / `nav-statistics-active.png` | 底部导航「月度统计」未选中 / 选中 |
| `nav-settings-normal.png` / `nav-settings-active.png` | 底部导航「家庭设置」未选中 / 选中 |
| `recent-expense.png` | 首页「最近消费」 |
| `daily-detail.png` | 每日记账「今天的明细」 |
| `category-statistics.png` | 月度统计「消费分类」 |
| `family-settings.png` | 家庭设置页家庭卡片 |
| `our-home-1.png` / `our-home-2.png` | 首页「我们的小家」两张照片位 |

## 背景与尺寸说明

- 14 张原图实际都是 RGB PNG（无 alpha 透明通道），部分图自带白色底，部分图自带浅灰棋盘格底。
- 页面没有对图片做抠图、裁剪或混合模式处理；统一放进浅色圆角相框/容器，并用
  `object-fit: contain` 保持原始宽高比和完整内容。
- 导航与模块图片使用独立容器和独立缩放，避免把不同比例的图片强行拉伸。

## 路径

页面使用相对路径 `assets/dogs/文件名.png`，因此在
`https://<owner>.github.io/line-dog-ledger/` 下会正确解析到
`/line-dog-ledger/assets/dogs/文件名.png`，不依赖 `/public/` 前缀。
