# 线条小狗图片素材

- 原始图片：本目录下 14 张 PNG，来自用户提供的 `D:\AI\public\assets\dogs`，完整保留、未改名、未覆盖。
- 透明图片：`assets/dogs/transparent/` 下 14 张同名 RGBA PNG。
- 对比图：项目 `docs/images/transparency/`；本地源目录同时保留在
  `D:\AI\public\assets\dogs\transparent-comparisons`。

## 透明化说明

- 输出为真正的 RGBA PNG，四角 Alpha = 0，中心主体 Alpha = 255，没有用白色填充透明区。
- 保留原始分辨率、姿势、表情、线条粗细、白狗身体、棕狗身体和原图道具。
- 使用本地 Python + OpenCV 处理：外缘背景连通区域移除 + 白色身体封闭区域保护 +
  外缘颜色重建；没有调用 AI、没有下载图片、没有生成新的狗狗图案。
- `our-home-2.png` 的大粉色爱心作为背景元素移除，两只狗和棕色狗的红项圈保留。
- 原图仍在 `assets/dogs/`，页面只引用 `assets/dogs/transparent/` 下的透明版本。

## 页面引用

页面使用相对路径：

```text
assets/dogs/transparent/文件名.png
```

在 GitHub Pages 项目子路径下解析为：

```text
/line-dog-ledger/assets/dogs/transparent/文件名.png
```
