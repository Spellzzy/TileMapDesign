/* ============================================================
 * 核心数据类型定义
 * ========================================================== */

/** 地图基本信息 */
export interface MapInfo {
  /** 地图宽度（格） */
  width: number;
  /** 地图高度（格） */
  height: number;
  /** 单格像素宽度（2:1 菱形：tileWidth = 2 * tileHeight） */
  tileWidth: number;
  /** 单格像素高度 */
  tileHeight: number;
}

/** 格子坐标 */
export interface GridPos {
  x: number;
  y: number;
}

/** 屏幕（世界）坐标 */
export interface ScreenPos {
  x: number;
  y: number;
}

/* ============================================================
 * 建筑
 * ========================================================== */

export type BuildingSnapMode = 'topLeft' | 'center';

/** 建筑预设（建筑库里的项） */
export interface BuildingPreset {
  presetId: string;
  /** 显示名称 */
  name: string;
  /** 配置 ID（导给游戏端用） */
  configId: number;
  /** 占地宽（格） */
  width: number;
  /** 占地高（格） */
  height: number;
  /** 颜色（无贴图时使用） */
  color: string;
  /** 资源路径（可选） */
  res?: string;
  /** 文字颜色 */
  textColor?: string;
}

/** 已放置的建筑实例 */
export interface BuildingInstance {
  uid: string;
  presetId: string;
  configId: number;
  name: string;
  /** 建筑左上角格子坐标（不论吸附模式如何，存储统一以左上角格为准） */
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  res?: string;
  textColor?: string;
  /** 该建筑放置时使用的吸附模式（影响显示但不影响存储） */
  snapMode: BuildingSnapMode;
  /** 单独控制该建筑是否可见（默认 true）；旧数据没有该字段视为 true */
  visible?: boolean;
}

/* ============================================================
 * 图层 / 区域
 * ========================================================== */

export type LayerKind = 'region' | 'marker';

/** 图层 */
export interface MapLayer {
  layerId: string;
  name: string;
  kind: LayerKind;
  visible: boolean;
  locked: boolean;
  /** 该层默认颜色（新建图形继承） */
  color: string;
  /** 该层默认透明度 0~1 */
  opacity: number;
}

export type RegionShapeKind = 'rect' | 'polygon' | 'tiles';

/** 区域基础属性 */
interface RegionBase {
  regionId: string;
  layerId: string;
  name: string;
  /** 该区域覆盖颜色（不填则继承图层颜色） */
  color?: string;
  /** 该区域透明度（不填则继承图层） */
  opacity?: number;
  /** 单独控制该区域是否可见（默认 true）；图层不可见时此项被覆盖 */
  visible?: boolean;
  kind: RegionShapeKind;
}

/** 矩形区域：[minX, minY, maxX, maxY]，边界即格线 */
export interface RegionRect extends RegionBase {
  kind: 'rect';
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** 多边形区域：顶点为格线交点 */
export interface RegionPolygon extends RegionBase {
  kind: 'polygon';
  points: GridPos[];
}

/** 单格集合（刷子）：tile 中心点 */
export interface RegionTiles extends RegionBase {
  kind: 'tiles';
  tiles: GridPos[];
}

export type Region = RegionRect | RegionPolygon | RegionTiles;

/** 点标记（出生点等） */
export interface MarkerInstance {
  markerId: string;
  layerId: string;
  name: string;
  /** 所在格子（中心） */
  x: number;
  y: number;
  color: string;
  /** 自定义标签字段（导出附带） */
  tag?: string;
  /** 单独控制该标记是否可见（默认 true） */
  visible?: boolean;
}

/* ============================================================
 * 工程文件（导出 / 加载）
 * ========================================================== */

export interface MapProject {
  version: number;
  map: MapInfo;
  buildings: BuildingInstance[];
  layers: MapLayer[];
  regions: Region[];
  markers: MarkerInstance[];
}

/* ============================================================
 * 工具状态机
 * ========================================================== */

export type EditorTool =
  | 'select'
  | 'placeBuilding'
  | 'regionRect'
  | 'regionPolygon'
  | 'regionMarquee'
  | 'regionTiles'
  | 'marker'
  | 'eraseTiles';
