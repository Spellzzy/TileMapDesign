# Map Designer

策划用 TiledMap 2:1 菱形等距地图布局工具。Web 版，浏览器打开即用。

## 功能

| 分类 | 功能 |
|------|------|
| 工具 | 选择/建筑放置/逻辑矩形/框选/多边形/刷子/橡皮/点标记 |
| 图层 | 多图层管理、显隐、锁定、透明度、自定义颜色 |
| 建筑 | 自定义建筑库、吸附模式、显隐 |
| 编辑 | 撤销/重做、多选合并、复制/翻转（视觉+格轴） |
| 变换 | 区域/建筑拖拽移动、方向键微调、扩展地图边界 |
| 导入 | JSON 导入自动按名称匹配建筑库属性 |
| 导出 | 项目 JSON、TMX（Tiled 兼容） |
| 参考 | 背景图导入、视觉轴/格子轴显示、网格/四角标 |
| 持久化 | localStorage 自动保存 |

## 给策划打包发布

```bash
npm run pack
```

这会：

1. 跑一次 `npm run build` 产出 `dist/`
2. 在仓库根目录生成 `dist-publish/`，里面包含：
   - `dist/`：前端构建产物
   - `start.bat`：策划双击启动（自动处理端口占用）
   - `serve.ps1`：零依赖本地静态服务器（Windows PowerShell 自带）
   - `使用手册.md`：策划用手册
   - `README.txt`：交付说明

把整个 `dist-publish/` 文件夹压缩发给策划，解压后**双击 `start.bat`** 即可使用。**策划机器无需安装 Node**，默认监听 `http://localhost:5273`，会自动打开浏览器；关掉黑色窗口即停止服务。

## 快速开始（开发）

```bash
npm install
npm run dev
```

`http://localhost:5173`。

```bash
npm run build       # 生产构建（dist/）
npm run preview     # 预览
```

## 技术栈

Vue 3 + TypeScript + Vite + PixiJS 7，localStorage 持久化。

## 目录结构

```
src/
  types/                        # 数据模型
  store/                        # 全局响应式状态 + actions
  editor/
    coordinate.ts               # 等距坐标转换
    history.ts                  # 撤销/重做（快照式）
    persistence.ts              # localStorage 自动保存
    polygon.ts                  # 多边形自相交检测
  renderer/PixiStage.ts         # Pixi 渲染层 + 画布交互
  components/                   # 顶栏 / 工具栏 / 建筑库 / 大纲 / 属性面板 / 画布
  export/
    exportJson.ts               # 项目 JSON
    exportTmx.ts                # TMX
  data/buildingPresets.ts       # 默认建筑库
```

## 数据存储

- `localStorage["mapdesigner_project_v1"]` — 当前工程
- `localStorage["mapdesigner_presets_v1"]` — 建筑库（跨工程共享）

均含 `schemaVersion`，便于后续迁移。

## 给策划的使用手册

参见 [`USER_GUIDE.md`](./USER_GUIDE.md)。

---

## 项目 JSON 数据格式（给业务侧）

```json
{
  "version": 1,
  "map": { "width": 60, "height": 60, "tileWidth": 64, "tileHeight": 32 },
  "buildings": [
    {
      "uid": "b_a1b2c3d4",
      "presetId": "main_center_red",
      "configId": 1001,
      "name": "红方中心",
      "x": 20, "y": 25,
      "width": 4, "height": 4,
      "color": "#ff3030",
      "snapMode": "topLeft",
      "visible": true
    }
  ],
  "layers": [
    { "layerId": "layer_default", "name": "默认区域层", "kind": "region",
      "visible": true, "locked": false, "color": "#5cb85c", "opacity": 0.35 }
  ],
  "regions": [
    { "regionId": "r_xx", "layerId": "layer_default", "name": "...",
      "kind": "rect", "minX": 5, "minY": 6, "maxX": 10, "maxY": 12 },
    { "regionId": "r_yy", "layerId": "layer_default", "name": "...",
      "kind": "polygon", "points": [{"x":0,"y":0},{"x":3,"y":2},{"x":2,"y":4}] },
    { "regionId": "r_zz", "layerId": "layer_default", "name": "...",
      "kind": "tiles", "tiles": [{"x":1,"y":1},{"x":1,"y":2}] }
  ],
  "markers": [
    { "markerId": "m_xx", "layerId": "layer_default", "name": "红方出生点",
      "x": 0, "y": 30, "color": "#ff0000" }
  ]
}
```

**约定**：

- `x / y` 一律是**格坐标**（不是像素），左上角为 0
- 建筑 `width / height` 单位是**格**
- 区域三种 `kind`：
  - `rect`：四角格线坐标
  - `polygon`：顶点格线坐标列表
  - `tiles`：覆盖的单格列表（刷子 / 框选 / 多边形覆盖模式都产出这种）
- `visible` 缺省视为 true
- 颜色统一 `#rrggbb`

## TMX 导出说明

为兼容 Tiled / TileMap 流水线导出。**业务侧推荐直接消费项目 JSON**；TMX 主要给 Tiled 工具链或现有 TileMap 渲染流程使用。

每个对象的 `<properties>` 包含完整业务字段：`gridX / gridY / occupyWidth / occupyHeight / configId` 等。**业务侧务必读 properties，不要解析 `x/y` 像素坐标**——那是 Tiled isometric 显示约定（`x = gridX * tileHeight`、`y = gridY * tileHeight`），不是逻辑坐标。
