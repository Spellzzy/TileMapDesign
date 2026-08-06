import { reactive, computed } from 'vue';
import { v4 as uuid } from 'uuid';
import type {
  BuildingInstance,
  BuildingPreset,
  BuildingSnapMode,
  EditorTool,
  MapInfo,
  MapLayer,
  MapProject,
  MarkerInstance,
  Region,
  RegionPolygon,
  RegionRect,
  RegionTiles,
} from '@/types';
import { defaultBuildingPresets } from '@/data/buildingPresets';
import { pushHistory, pushHistoryIfNotCoalescing, clearHistory } from '@/editor/history';
import { regionToTiles, mergeTileSets } from '@/editor/regionMerge';

const DEFAULT_MAP: MapInfo = {
  width: 60,
  height: 60,
  tileWidth: 64,
  tileHeight: 32,
};

interface SelectionState {
  type: 'none' | 'building' | 'region' | 'marker';
  id: string | null;
}

export const store = reactive({
  /** 地图 */
  map: { ...DEFAULT_MAP } as MapInfo,

  /** 建筑库 */
  presets: [...defaultBuildingPresets] as BuildingPreset[],

  /** 已放置的建筑 */
  buildings: [] as BuildingInstance[],

  /** 图层 */
  layers: [
    {
      layerId: 'layer_default',
      name: '默认区域层',
      kind: 'region',
      visible: true,
      locked: false,
      color: '#5cb85c',
      opacity: 0.35,
    },
  ] as MapLayer[],

  /** 当前激活图层 ID */
  activeLayerId: 'layer_default' as string,

  /** 区域 */
  regions: [] as Region[],

  /** 点标记 */
  markers: [] as MarkerInstance[],

  /** 当前工具 */
  tool: 'select' as EditorTool,

  /** 建筑放置：当前选中的 preset */
  activePresetId: null as string | null,

  /** 建筑吸附模式 */
  buildingSnapMode: 'topLeft' as BuildingSnapMode,

  /** 多边形输出模式：'outline' = 存为多边形轮廓；'tiles' = 把内部覆盖的格子作为 tiles 区域 */
  polygonOutputMode: 'tiles' as 'outline' | 'tiles',

  /** 选中 */
  selection: { type: 'none', id: null } as SelectionState,

  /** 多选区域 id 列表（仅区域列表用；空数组表示无多选）。
   *  之所以放 store：让 PixiStage 也能监听并画上选中描边。 */
  multiSelectedRegionIds: [] as string[],

  /** 参考背景图 */
  bgImage: {
    url: null as string | null,
    opacity: 0.35,
    offsetX: 0,
    offsetY: 0,
    scale: 1,
    visible: true,
  },

  /** 显示网格 */
  showGrid: true,

  /** 显示坐标标记 */
  showCornerLabels: true,

  /** 显示视觉轴（屏幕水平/竖直参考线） */
  showVisualAxes: true,

  /** 显示格子轴（格坐标系 X/Y 参考线） */
  showGridAxes: true,
});

/* ============================================================
 * Getter
 * ========================================================== */

export function getActiveLayer(): MapLayer | undefined {
  return store.layers.find((l) => l.layerId === store.activeLayerId);
}

export function getPreset(id: string): BuildingPreset | undefined {
  return store.presets.find((p) => p.presetId === id);
}

export function getBuilding(id: string): BuildingInstance | undefined {
  return store.buildings.find((b) => b.uid === id);
}

export function getRegion(id: string): Region | undefined {
  return store.regions.find((r) => r.regionId === id);
}

export function getMarker(id: string): MarkerInstance | undefined {
  return store.markers.find((m) => m.markerId === id);
}

export function getSelected(): {
  type: SelectionState['type'];
  obj: BuildingInstance | Region | MarkerInstance | null;
} {
  const { type, id } = store.selection;
  if (!id) return { type: 'none', obj: null };
  switch (type) {
    case 'building':
      return { type, obj: getBuilding(id) ?? null };
    case 'region':
      return { type, obj: getRegion(id) ?? null };
    case 'marker':
      return { type, obj: getMarker(id) ?? null };
    default:
      return { type: 'none', obj: null };
  }
}

/* ============================================================
 * Action
 * ========================================================== */

export function setMapSize(w: number, h: number) {
  pushHistory('resize map');
  store.map.width = Math.max(1, Math.floor(w));
  store.map.height = Math.max(1, Math.floor(h));
}

/**
 * 扩展地图边界：在四周各加指定宽度，已有内容整体位移
 * @param top    上方扩展格数
 * @param right  右侧扩展格数
 * @param bottom 下方扩展格数
 * @param left   左侧格数（正=扩展，负=缩减）
 */
export function expandMapBorders(top: number, right: number, bottom: number, left: number) {
  top = Math.floor(top);
  right = Math.floor(right);
  bottom = Math.floor(bottom);
  left = Math.floor(left);
  if (top + right + bottom + left === 0) return;

  const oldW = store.map.width;
  const oldH = store.map.height;
  const newW = Math.max(1, oldW + left + right);
  const newH = Math.max(1, oldH + top + bottom);

  pushHistory('resize map borders');
  const dx = left;
  const dy = top;

  // 更新尺寸
  store.map.width = newW;
  store.map.height = newH;

  // 偏移 + 修剪所有建筑
  for (let i = store.buildings.length - 1; i >= 0; i--) {
    const b = store.buildings[i];
    b.x += dx;
    b.y += dy;
    // 完全移出边界则删除
    if (b.x + b.width <= 0 || b.y + b.height <= 0 || b.x >= newW || b.y >= newH) {
      store.buildings.splice(i, 1);
      if (store.selection.id === b.uid) clearSelection();
    }
  }

  // 偏移 + 修剪所有区域
  for (let i = store.regions.length - 1; i >= 0; i--) {
    const r = store.regions[i];
    if (r.kind === 'rect') {
      r.minX += dx; r.maxX += dx;
      r.minY += dy; r.maxY += dy;
      if (r.maxX <= 0 || r.maxY <= 0 || r.minX >= newW || r.minY >= newH) {
        store.regions.splice(i, 1);
        if (store.selection.id === r.regionId) clearSelection();
      }
    } else if (r.kind === 'polygon') {
      for (const p of r.points) { p.x += dx; p.y += dy; }
      if (r.points.every((p) => p.x < 0 || p.y < 0 || p.x > newW || p.y > newH)) {
        store.regions.splice(i, 1);
        if (store.selection.id === r.regionId) clearSelection();
      }
    } else {
      const src = r.tiles;
      r.tiles = src.map((t) => ({ x: t.x + dx, y: t.y + dy }));
      // 过滤出界格子
      r.tiles = r.tiles.filter((t) => t.x >= 0 && t.y >= 0 && t.x < newW && t.y < newH);
      if (r.tiles.length === 0) {
        store.regions.splice(i, 1);
        if (store.selection.id === r.regionId) clearSelection();
      }
    }
  }

  // 偏移 + 修剪所有标记
  for (let i = store.markers.length - 1; i >= 0; i--) {
    const m = store.markers[i];
    m.x += dx;
    m.y += dy;
    if (m.x < 0 || m.y < 0 || m.x >= newW || m.y >= newH) {
      store.markers.splice(i, 1);
      if (store.selection.id === m.markerId) clearSelection();
    }
  }
}

export function setTool(t: EditorTool) {
  store.tool = t;
  if (t !== 'placeBuilding') store.activePresetId = null;
  clearSelection();
}

export function clearSelection() {
  store.selection.type = 'none';
  store.selection.id = null;
}

export function setMultiSelectedRegions(ids: string[]) {
  store.multiSelectedRegionIds = ids;
}
export function clearMultiSelectedRegions() {
  if (store.multiSelectedRegionIds.length) store.multiSelectedRegionIds = [];
}

export function selectBuilding(id: string) {
  store.selection.type = 'building';
  store.selection.id = id;
}

export function selectRegion(id: string) {
  store.selection.type = 'region';
  store.selection.id = id;
}

export function selectMarker(id: string) {
  store.selection.type = 'marker';
  store.selection.id = id;
}

/* --------- 建筑库 (preset) --------- */

export function addPreset(p: Omit<BuildingPreset, 'presetId'> & { presetId?: string }): BuildingPreset {
  pushHistory('add preset');
  const preset: BuildingPreset = {
    presetId: p.presetId || 'preset_' + uuid().slice(0, 6),
    name: p.name,
    configId: p.configId,
    width: p.width,
    height: p.height,
    color: p.color,
    textColor: p.textColor,
    res: p.res,
  };
  store.presets.push(preset);
  return preset;
}

export function updatePreset(presetId: string, patch: Partial<BuildingPreset>) {
  const p = store.presets.find((x) => x.presetId === presetId);
  if (!p) return;
  pushHistoryIfNotCoalescing('update preset');
  Object.assign(p, patch);
}

/**
 * 删除建筑库 preset
 * @param cascadeInstances 是否一并删除地图上已放置的对应建筑（false=保留它们成为孤儿）
 */
export function deletePreset(presetId: string, cascadeInstances = true) {
  const i = store.presets.findIndex((p) => p.presetId === presetId);
  if (i < 0) return;
  pushHistory('delete preset');
  store.presets.splice(i, 1);
  if (cascadeInstances) {
    for (let k = store.buildings.length - 1; k >= 0; k--) {
      if (store.buildings[k].presetId === presetId) store.buildings.splice(k, 1);
    }
  }
  if (store.activePresetId === presetId) store.activePresetId = null;
}

/** 统计某 preset 已放置的实例数 */
export function countInstancesOfPreset(presetId: string): number {
  let n = 0;
  for (const b of store.buildings) if (b.presetId === presetId) n++;
  return n;
}

/* --------- 建筑 --------- */

export function addBuilding(
  presetId: string,
  gridX: number,
  gridY: number,
  snapMode: BuildingSnapMode,
): BuildingInstance | null {
  const preset = getPreset(presetId);
  if (!preset) return null;
  pushHistory('add building');
  // 根据建筑尺寸调整记录坐标：
  // 1×1 → 当前格 | 2×2 → 右下角(+1,+1) | 3×3 → 中心(+1,+1)
  const offset = preset.width === 3 ? 1 : (preset.width === 2 ? 1 : 0);
  const inst: BuildingInstance = {
    uid: 'b_' + uuid().slice(0, 8),
    presetId,
    configId: preset.configId,
    name: preset.name,
    x: gridX + offset,
    y: gridY + offset,
    width: preset.width,
    height: preset.height,
    color: preset.color,
    res: preset.res,
    textColor: preset.textColor,
    snapMode,
  };
  store.buildings.push(inst);
  return inst;
}

export function updateBuilding(uid: string, patch: Partial<BuildingInstance>) {
  const b = getBuilding(uid);
  if (!b) return;
  pushHistoryIfNotCoalescing('update building');
  Object.assign(b, patch);
}

/** 建筑：格轴 X 水平翻转 */
export function flipBuildingHoriz(uid: string) {
  const b = getBuilding(uid);
  if (!b) return;
  pushHistory('flip building horizontal');
  b.x = Math.max(0, store.map.width - b.x - b.width);
}

/** 建筑：格轴 Y 垂直翻转 */
export function flipBuildingVert(uid: string) {
  const b = getBuilding(uid);
  if (!b) return;
  pushHistory('flip building vertical');
  b.y = Math.max(0, store.map.height - b.y - b.height);
}

/** 建筑：对角翻转（x↔y，width↔height） */
export function flipBuildingDiag(uid: string) {
  const b = getBuilding(uid);
  if (!b) return;
  pushHistory('flip building diagonal');
  const nx = b.y;
  const ny = b.x;
  const nw = b.height;
  const nh = b.width;
  // clamp 到地图内
  b.x = Math.max(0, Math.min(store.map.width - nw, nx));
  b.y = Math.max(0, Math.min(store.map.height - nh, ny));
  b.width = nw;
  b.height = nh;
}

/** 建筑：视觉竖直翻转（屏幕上下镜像，宽高互换） */
export function flipBuildingVisualVert(uid: string) {
  const b = getBuilding(uid);
  if (!b) return;
  pushHistory('flip building visual vertical');
  const cx = (store.map.width + store.map.height) / 2;
  let nx = Math.round(cx - b.y - b.height);
  let ny = Math.round(cx - b.x - b.width);
  const nw = b.height;
  const nh = b.width;
  // clamp
  b.x = Math.max(0, Math.min(store.map.width - nw, nx));
  b.y = Math.max(0, Math.min(store.map.height - nh, ny));
  b.width = nw;
  b.height = nh;
}

/** 建筑：复制 */
export function copyBuilding(uid: string): BuildingInstance | null {
  const b = getBuilding(uid);
  if (!b) return null;
  pushHistory('copy building');
  const clone: BuildingInstance = {
    ...deepClone(b),
    uid: 'b_' + uuid().slice(0, 8),
    name: (b.name || '建筑') + ' 副本',
  };
  store.buildings.push(clone);
  store.selection = { type: 'building', id: clone.uid };
  return clone;
}

export function deleteBuilding(uid: string) {
  const i = store.buildings.findIndex((b) => b.uid === uid);
  if (i < 0) return;
  pushHistory('delete building');
  store.buildings.splice(i, 1);
  if (store.selection.id === uid) clearSelection();
}

/* --------- 图层 --------- */

export function addLayer(name = '新图层'): MapLayer {
  pushHistory('add layer');
  const layer: MapLayer = {
    layerId: 'layer_' + uuid().slice(0, 6),
    name,
    kind: 'region',
    visible: true,
    locked: false,
    color: randomLayerColor(),
    opacity: 0.35,
  };
  store.layers.push(layer);
  store.activeLayerId = layer.layerId;
  return layer;
}

export function deleteLayer(layerId: string) {
  const i = store.layers.findIndex((l) => l.layerId === layerId);
  if (i < 0) return;
  pushHistory('delete layer');
  store.layers.splice(i, 1);
  // 关联区域 / 标记一并删除
  for (let k = store.regions.length - 1; k >= 0; k--) {
    if (store.regions[k].layerId === layerId) store.regions.splice(k, 1);
  }
  for (let k = store.markers.length - 1; k >= 0; k--) {
    if (store.markers[k].layerId === layerId) store.markers.splice(k, 1);
  }
  if (store.activeLayerId === layerId) {
    store.activeLayerId = store.layers[0]?.layerId ?? '';
  }
}

export function updateLayer(layerId: string, patch: Partial<MapLayer>) {
  const l = store.layers.find((x) => x.layerId === layerId);
  if (!l) return;
  pushHistoryIfNotCoalescing('update layer');
  Object.assign(l, patch);
}

function randomLayerColor(): string {
  const palette = [
    '#5cb85c',
    '#f0ad4e',
    '#5bc0de',
    '#d9534f',
    '#9b59b6',
    '#16a085',
    '#e67e22',
    '#3498db',
    '#e74c3c',
    '#2ecc71',
  ];
  return palette[Math.floor(Math.random() * palette.length)];
}

/* --------- 区域 --------- */

export function addRegionRect(
  layerId: string,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): RegionRect {
  pushHistory('add rect region');
  const r: RegionRect = {
    regionId: 'r_' + uuid().slice(0, 8),
    layerId,
    name: '新矩形区域',
    kind: 'rect',
    minX: Math.min(minX, maxX),
    minY: Math.min(minY, maxY),
    maxX: Math.max(minX, maxX),
    maxY: Math.max(minY, maxY),
  };
  store.regions.push(r);
  return r;
}

export function addRegionPolygon(
  layerId: string,
  points: { x: number; y: number }[],
): RegionPolygon {
  pushHistory('add polygon region');
  const r: RegionPolygon = {
    regionId: 'r_' + uuid().slice(0, 8),
    layerId,
    name: '新多边形区域',
    kind: 'polygon',
    points: points.map((p) => ({ ...p })),
  };
  store.regions.push(r);
  return r;
}

export function addOrAppendTilesRegion(
  layerId: string,
  tile: { x: number; y: number },
): RegionTiles {
  // 同层只保留一个 tiles 区域，方便刷子模式连续追加
  let r = store.regions.find(
    (x): x is RegionTiles => x.kind === 'tiles' && x.layerId === layerId,
  );
  if (!r) {
    pushHistoryIfNotCoalescing('add tiles region');
    r = {
      regionId: 'r_' + uuid().slice(0, 8),
      layerId,
      name: '刷子区域',
      kind: 'tiles',
      tiles: [],
    };
    store.regions.push(r);
  }
  if (!r.tiles.some((t) => t.x === tile.x && t.y === tile.y)) {
    pushHistoryIfNotCoalescing('paint tile');
    r.tiles.push({ ...tile });
  }
  return r;
}

/**
 * 框选：把一批格子作为新的 tiles 区域加入（每次框选都新建一个独立的区域，方便单独命名/着色）
 */
export function addMarqueeTilesRegion(
  layerId: string,
  tiles: { x: number; y: number }[],
  name = '框选区域',
): RegionTiles | null {
  if (!tiles.length) return null;
  pushHistory('marquee region');
  const r: RegionTiles = {
    regionId: 'r_' + uuid().slice(0, 8),
    layerId,
    name,
    kind: 'tiles',
    tiles: tiles.map((t) => ({ ...t })),
  };
  store.regions.push(r);
  return r;
}

/**
 * 橡皮：擦掉指定图层下，覆盖了 tile 的所有区域中该格。
 *
 * - tiles 区域：直接 splice 掉那个格
 * - rect / polygon 区域：擦中时把它原地栅格化为 tiles 区域，再擦掉该格
 *   （rect/polygon 不再保留为矢量；如果用户想保留可以 Ctrl+Z 撤销）
 * - 同图层多个 tiles 区域都会被检查（不再只看第一个）
 */
export function eraseTilesRegion(
  layerId: string,
  tile: { x: number; y: number },
) {
  const map = store.map;
  // 倒序遍历以便 splice 不影响索引
  for (let i = store.regions.length - 1; i >= 0; i--) {
    const r = store.regions[i];
    if (r.layerId !== layerId) continue;

    if (r.kind === 'tiles') {
      const j = r.tiles.findIndex((t) => t.x === tile.x && t.y === tile.y);
      if (j >= 0) {
        pushHistoryIfNotCoalescing('erase tile');
        r.tiles.splice(j, 1);
        // 擦空了就移除该区域
        if (r.tiles.length === 0) {
          store.regions.splice(i, 1);
          if (store.selection.id === r.regionId) clearSelection();
        }
      }
      continue;
    }

    if (r.kind === 'rect') {
      // 检查 tile 是否落在 rect 内 [minX,maxX) × [minY,maxY)
      const minX = Math.min(r.minX, r.maxX);
      const maxX = Math.max(r.minX, r.maxX);
      const minY = Math.min(r.minY, r.maxY);
      const maxY = Math.max(r.minY, r.maxY);
      if (tile.x < minX || tile.x >= maxX || tile.y < minY || tile.y >= maxY) {
        continue;
      }
      // 栅格化为 tiles 区域
      const tiles: { x: number; y: number }[] = [];
      for (let y = minY; y < maxY; y++) {
        for (let x = minX; x < maxX; x++) {
          if (x === tile.x && y === tile.y) continue;
          tiles.push({ x, y });
        }
      }
      pushHistoryIfNotCoalescing('erase tile');
      const converted: RegionTiles = {
        regionId: r.regionId,
        layerId: r.layerId,
        name: r.name,
        color: r.color,
        opacity: r.opacity,
        visible: r.visible,
        kind: 'tiles',
        tiles,
      };
      store.regions.splice(i, 1, converted);
      if (tiles.length === 0) {
        store.regions.splice(i, 1);
        if (store.selection.id === r.regionId) clearSelection();
      }
      continue;
    }

    if (r.kind === 'polygon') {
      // 栅格化判定 + 转换
      const all: { x: number; y: number }[] = regionToTiles(r, map);
      const j = all.findIndex((t) => t.x === tile.x && t.y === tile.y);
      if (j < 0) continue;
      all.splice(j, 1);
      pushHistoryIfNotCoalescing('erase tile');
      const converted: RegionTiles = {
        regionId: r.regionId,
        layerId: r.layerId,
        name: r.name,
        color: r.color,
        opacity: r.opacity,
        visible: r.visible,
        kind: 'tiles',
        tiles: all,
      };
      store.regions.splice(i, 1, converted);
      if (all.length === 0) {
        store.regions.splice(i, 1);
        if (store.selection.id === r.regionId) clearSelection();
      }
    }
  }
}

/**
 * 把多个区域合并成一个 tiles 类型的区域：
 * - 必须属于同一图层（不同图层直接拒绝）
 * - 把每个区域栅格化为格子集合，再合并去重
 * - 删掉原区域，加入新区域，选中新区域
 * - 颜色继承第一个区域的自定义颜色（如果有），否则不设（继承图层）
 *
 * 返回新区域；非法/不足两个时返回 null。
 */
export function mergeRegions(regionIds: string[]): RegionTiles | null {
  if (!regionIds || regionIds.length < 2) return null;
  const regions = regionIds
    .map((id) => store.regions.find((r) => r.regionId === id))
    .filter((r): r is Region => !!r);
  if (regions.length < 2) return null;

  // 校验：必须同一图层
  const layerId = regions[0].layerId;
  if (regions.some((r) => r.layerId !== layerId)) return null;

  // 栅格化 + 合并
  const sets = regions.map((r) => regionToTiles(r, store.map));
  const merged = mergeTileSets(sets);
  if (!merged.length) return null;

  pushHistory('merge regions');

  // 删旧
  for (const id of regionIds) {
    const i = store.regions.findIndex((r) => r.regionId === id);
    if (i >= 0) store.regions.splice(i, 1);
  }

  // 加新
  const first = regions[0];
  const r: RegionTiles = {
    regionId: 'r_' + uuid().slice(0, 8),
    layerId,
    name: '合并区域',
    kind: 'tiles',
    tiles: merged,
    color: first.color, // 继承首个区域的自定义颜色（undefined 表示继承图层）
  };
  store.regions.push(r);
  store.selection = { type: 'region', id: r.regionId };
  return r;
}

export function updateRegion(id: string, patch: Partial<Region>) {
  const r = getRegion(id);
  if (!r) return;
  pushHistoryIfNotCoalescing('update region');
  // 简化：直接 assign
  Object.assign(r, patch);
}

/**
 * 移动区域：对 rect/polygon/tiles 统一偏移 dx,dy 格
 * - rect: 偏移 minX/minY/maxX/maxY，clamp 到地图边界
 * - polygon: 偏移所有顶点，clamp 各顶点
 * - tiles: 偏移所有格子，移出地图的格子丢弃
 */
export function moveRegion(id: string, dx: number, dy: number) {
  const r = getRegion(id);
  if (!r) return;
  if (dx === 0 && dy === 0) return;
  pushHistoryIfNotCoalescing('move region');
  const map = store.map;

  if (r.kind === 'rect') {
    const w = r.maxX - r.minX;
    const h = r.maxY - r.minY;
    const nx = Math.max(0, Math.min(map.width - w, r.minX + dx));
    const ny = Math.max(0, Math.min(map.height - h, r.minY + dy));
    Object.assign(r, { minX: nx, minY: ny, maxX: nx + w, maxY: ny + h });
  } else if (r.kind === 'polygon') {
    for (const p of r.points) {
      p.x = Math.max(0, Math.min(map.width, p.x + dx));
      p.y = Math.max(0, Math.min(map.height, p.y + dy));
    }
  } else {
    // tiles
    const filtered = r.tiles
      .map((t) => ({ x: t.x + dx, y: t.y + dy }))
      .filter((t) => t.x >= 0 && t.y >= 0 && t.x < map.width && t.y < map.height);
    if (filtered.length > 0) {
      r.tiles = filtered;
    }
  }
}

/**
 * 复制区域：深克隆原区域到当前图层，名称追加「 副本」
 */
export function copyRegion(id: string, targetLayerId?: string): Region | null {
  const r = getRegion(id);
  if (!r) return null;
  pushHistory('copy region');
  const clone = deepClone(r) as Region;
  clone.regionId = 'r_' + uuid().slice(0, 8);
  clone.name = (clone.name || '区域') + ' 副本';
  clone.layerId = targetLayerId ?? store.activeLayerId ?? clone.layerId;
  store.regions.push(clone);
  store.selection = { type: 'region', id: clone.regionId };
  return clone;
}

/**
 * 水平翻转：以地图 X 中轴为镜像线
 * - rect: 左右互换 minX/maxX
 * - polygon: 每个顶点 x = map.width - x
 * - tiles: 每个格子 x = map.width - 1 - x
 */
export function flipRegionHoriz(id: string) {
  const r = getRegion(id);
  if (!r) return;
  pushHistory('flip region horizontal');
  const map = store.map;
  if (r.kind === 'rect') {
    const nx1 = map.width - r.maxX;
    const nx2 = map.width - r.minX;
    Object.assign(r, { minX: nx1, maxX: nx2 });
  } else if (r.kind === 'polygon') {
    for (const p of r.points) p.x = map.width - p.x;
  } else {
    for (const t of r.tiles) t.x = map.width - 1 - t.x;
  }
}

/**
 * 垂直翻转：以地图 Y 中轴为镜像线
 */
export function flipRegionVert(id: string) {
  const r = getRegion(id);
  if (!r) return;
  pushHistory('flip region vertical');
  const map = store.map;
  if (r.kind === 'rect') {
    const ny1 = map.height - r.maxY;
    const ny2 = map.height - r.minY;
    Object.assign(r, { minY: ny1, maxY: ny2 });
  } else if (r.kind === 'polygon') {
    for (const p of r.points) p.y = map.height - p.y;
  } else {
    for (const t of r.tiles) t.y = map.height - 1 - t.y;
  }
}

/**
 * 对角翻转（= 视觉水平翻转）：关于 y=x 对角线镜像，交换 x↔y
 * 在等距视图中表现为屏幕左右镜像
 */
export function flipRegionDiag(id: string) {
  const r = getRegion(id);
  if (!r) return;
  pushHistory('flip region diagonal');
  if (r.kind === 'rect') {
    const x1 = r.minY, x2 = r.maxY;
    const y1 = r.minX, y2 = r.maxX;
    Object.assign(r, { minX: x1, maxX: x2, minY: y1, maxY: y2 });
  } else if (r.kind === 'polygon') {
    for (const p of r.points) {
      const tmp = p.x; p.x = p.y; p.y = tmp;
    }
  } else {
    for (const t of r.tiles) {
      const tmp = t.x; t.x = t.y; t.y = tmp;
    }
  }
}

/**
 * 视觉竖直翻转：以屏幕 Y 中轴镜像（等距视图中的上下翻转）
 * - rect: 顶点 (x,y) → (W+H)/2 - y, (W+H)/2 - x
 * - polygon: 同上
 * - tiles: 格中心变换后 clamp
 */
export function flipRegionVisualVert(id: string) {
  const r = getRegion(id);
  if (!r) return;
  pushHistory('flip region visual vertical');
  const map = store.map;
  const cx = (map.width + map.height) / 2;

  if (r.kind === 'rect') {
    let nx1 = cx - r.maxY, ny1 = cx - r.maxX;
    let nx2 = cx - r.minY, ny2 = cx - r.minX;
    const mnx = Math.max(0, Math.round(Math.min(nx1, nx2)));
    const mxx = Math.min(map.width, Math.round(Math.max(nx1, nx2)));
    const mny = Math.max(0, Math.round(Math.min(ny1, ny2)));
    const mxy = Math.min(map.height, Math.round(Math.max(ny1, ny2)));
    if (mxx > mnx && mxy > mny) {
      Object.assign(r, { minX: mnx, maxX: mxx, minY: mny, maxY: mxy });
    }
  } else if (r.kind === 'polygon') {
    for (const p of r.points) {
      const nx = Math.round(cx - p.y);
      const ny = Math.round(cx - p.x);
      p.x = Math.max(0, Math.min(map.width, nx));
      p.y = Math.max(0, Math.min(map.height, ny));
    }
  } else {
    const tc = (map.width - 1 + map.height - 1) / 2;
    const filtered = r.tiles
      .map((t) => ({
        x: Math.round(tc - t.y),
        y: Math.round(tc - t.x),
      }))
      .filter((t) => t.x >= 0 && t.y >= 0 && t.x < map.width && t.y < map.height);
    if (filtered.length > 0) {
      r.tiles = filtered;
    }
  }
}

export function deleteRegion(id: string) {
  const i = store.regions.findIndex((r) => r.regionId === id);
  if (i < 0) return;
  pushHistory('delete region');
  store.regions.splice(i, 1);
  if (store.selection.id === id) clearSelection();
}

/* --------- 点标记 --------- */

export function addMarker(
  layerId: string,
  x: number,
  y: number,
  name = '标记',
  color = '#ff0000',
): MarkerInstance {
  pushHistory('add marker');
  const m: MarkerInstance = {
    markerId: 'm_' + uuid().slice(0, 8),
    layerId,
    name,
    x,
    y,
    color,
  };
  store.markers.push(m);
  return m;
}

export function updateMarker(id: string, patch: Partial<MarkerInstance>) {
  const m = getMarker(id);
  if (!m) return;
  pushHistoryIfNotCoalescing('update marker');
  Object.assign(m, patch);
}

export function deleteMarker(id: string) {
  const i = store.markers.findIndex((m) => m.markerId === id);
  if (i < 0) return;
  pushHistory('delete marker');
  store.markers.splice(i, 1);
  if (store.selection.id === id) clearSelection();
}

/**
 * 将点标记原地转换为 tiles 区域（1x1），删除原标记
 */
export function convertMarkerToRegion(id: string): RegionTiles | null {
  const m = getMarker(id);
  if (!m) return null;
  pushHistory('convert marker to region');
  const r: RegionTiles = {
    regionId: 'r_' + uuid().slice(0, 8),
    layerId: m.layerId,
    name: m.name,
    kind: 'tiles',
    tiles: [{ x: m.x, y: m.y }],
    color: m.color,
  };
  store.regions.push(r);
  deleteMarker(id);
  store.selection = { type: 'region', id: r.regionId };
  return r;
}

/* --------- 工程 加载/导出 --------- */

export function exportProject(): MapProject {
  return {
    version: 2,
    map: { ...store.map },
    buildings: store.buildings.map((b) => ({ ...b })),
    layers: store.layers.map((l) => ({ ...l })),
    regions: store.regions.map((r) => deepClone(r)),
    markers: store.markers.map((m) => ({ ...m })),
  };
}

export function loadProject(p: MapProject) {
  store.map = { ...p.map };

  // 用导入 JSON 里的建筑信息更新本地建筑库（导入工程是权威数据）
  for (const b of p.buildings) {
    const existing = store.presets.find((preset) => preset.name === b.name);
    if (existing) {
      // 同名：更新本地预设为导入版本的属性
      existing.configId = b.configId;
      existing.width = b.width;
      existing.height = b.height;
      existing.color = b.color;
      if (b.textColor !== undefined) existing.textColor = b.textColor;
      if (b.res !== undefined) existing.res = b.res;
    } else {
      // 本地没有：新增预设
      const newPreset: BuildingPreset = {
        presetId: 'preset_' + uuid().slice(0, 6),
        name: b.name,
        configId: b.configId,
        width: b.width,
        height: b.height,
        color: b.color,
        textColor: b.textColor,
        res: b.res,
      };
      store.presets.push(newPreset);
    }
  }

  // 加载建筑时匹配本地 presetId，version<2 的旧版左上角坐标自动转为新版
  const isOldVersion = (p.version ?? 1) < 2;
  store.buildings = p.buildings.map((b) => {
    const clone = { ...b };
    const matched = store.presets.find((preset) => preset.name === b.name);
    if (matched) {
      clone.presetId = matched.presetId;
    }
    if (isOldVersion) {
      // 旧版：左上角坐标 → 新版：右下角/中心
      const w = clone.width || 1;
      const h = clone.height || 1;
      const offsetX = w >= 3 ? 1 : (w === 2 ? 1 : 0);
      const offsetY = h >= 3 ? 1 : (h === 2 ? 1 : 0);
      clone.x += offsetX;
      clone.y += offsetY;
    }
    return clone;
  });
  store.layers = p.layers.map((l) => ({ ...l }));
  store.regions = p.regions.map((r) => deepClone(r));
  store.markers = p.markers.map((m) => ({ ...m }));
  store.activeLayerId = store.layers[0]?.layerId ?? '';
  clearSelection();
  store.tool = 'select';
  // 加载新工程后清空历史栈，避免 undo 退回到旧工程
  clearHistory();
}

/** 新建工程：重置为初始空地图（保留 preset 库） */
export function newProject() {
  loadProject({
    version: 2,
    map: { ...DEFAULT_MAP },
    buildings: [],
    layers: [
      {
        layerId: 'layer_default',
        name: '默认区域层',
        kind: 'region',
        visible: true,
        locked: false,
        color: '#5cb85c',
        opacity: 0.35,
      },
    ],
    regions: [],
    markers: [],
  });
}

function deepClone<T>(o: T): T {
  return JSON.parse(JSON.stringify(o)) as T;
}

/* ============================================================
 * 一些导出给组件用的 computed helper
 * ========================================================== */

export const layerCount = computed(() => store.layers.length);

/** PNG 导出钩子：MapCanvas 挂载时注入，TopBar 调用 */
export let pngExportFn: (() => Promise<Blob | null>) | null = null;
export function setPngExportFn(fn: (() => Promise<Blob | null>) | null) {
  pngExportFn = fn;
}

/** 视口聚焦钩子：MapCanvas 挂载时注入，PropertyPanel 按 F 调用 */
export let focusFn: ((wx: number, wy: number) => void) | null = null;
export function setFocusFn(fn: ((wx: number, wy: number) => void) | null) {
  focusFn = fn;
}
