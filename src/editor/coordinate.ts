/* ============================================================
 * 坐标转换工具：等距菱形 2:1
 *
 * 约定：
 *   - 顶部角：(0, 0)
 *   - 右角：  (W, 0)
 *   - 左角：  (0, H)
 *   - 底部角：(W, H)
 *
 *   screenX = (x - y) * tileWidth  / 2
 *   screenY = (x + y) * tileHeight / 2
 *
 * 注意这里的 screen 指 PixiJS world 坐标系。
 * 实际相机平移 / 缩放由 Viewport 容器统一处理。
 * ========================================================== */

import type { GridPos, MapInfo, ScreenPos } from '@/types';

/** 格子中心 -> 世界坐标（菱形中心） */
export function tileToWorld(pos: GridPos, map: MapInfo): ScreenPos {
  const { tileWidth, tileHeight } = map;
  return {
    x: (pos.x - pos.y) * (tileWidth / 2),
    // 让格子中心位于其菱形几何中心
    y: (pos.x + pos.y) * (tileHeight / 2) + tileHeight / 2,
  };
}

/** 格线交点（顶点）-> 世界坐标 */
export function vertexToWorld(pos: GridPos, map: MapInfo): ScreenPos {
  const { tileWidth, tileHeight } = map;
  return {
    x: (pos.x - pos.y) * (tileWidth / 2),
    y: (pos.x + pos.y) * (tileHeight / 2),
  };
}

/** 世界坐标 -> 格子坐标（向下取整，得到格子整数索引） */
export function worldToTile(pt: ScreenPos, map: MapInfo): GridPos {
  const { tileWidth, tileHeight } = map;
  // 反解：x = (sx / (tw/2) + sy / (th/2)) / 2
  //       y = (sy / (th/2) - sx / (tw/2)) / 2
  const fx = pt.x / (tileWidth / 2);
  const fy = pt.y / (tileHeight / 2);
  const gx = (fx + fy) / 2;
  const gy = (fy - fx) / 2;
  return {
    x: Math.floor(gx),
    y: Math.floor(gy),
  };
}

/** 世界坐标 -> 格线顶点（四舍五入到最近顶点） */
export function worldToVertex(pt: ScreenPos, map: MapInfo): GridPos {
  const { tileWidth, tileHeight } = map;
  const fx = pt.x / (tileWidth / 2);
  const fy = pt.y / (tileHeight / 2);
  const gx = (fx + fy) / 2;
  const gy = (fy - fx) / 2;
  return {
    x: Math.round(gx),
    y: Math.round(gy),
  };
}

/** 限制在地图范围内 */
export function clampTile(pos: GridPos, map: MapInfo): GridPos {
  return {
    x: Math.max(0, Math.min(map.width - 1, pos.x)),
    y: Math.max(0, Math.min(map.height - 1, pos.y)),
  };
}

/** 顶点限制（允许等于宽/高） */
export function clampVertex(pos: GridPos, map: MapInfo): GridPos {
  return {
    x: Math.max(0, Math.min(map.width, pos.x)),
    y: Math.max(0, Math.min(map.height, pos.y)),
  };
}

/** 计算地图四角的世界坐标 */
export function mapCorners(map: MapInfo) {
  return {
    top: vertexToWorld({ x: 0, y: 0 }, map),
    right: vertexToWorld({ x: map.width, y: 0 }, map),
    left: vertexToWorld({ x: 0, y: map.height }, map),
    bottom: vertexToWorld({ x: map.width, y: map.height }, map),
  };
}

/** 计算地图包围盒（世界坐标） */
export function mapBounds(map: MapInfo) {
  const c = mapCorners(map);
  return {
    minX: Math.min(c.top.x, c.right.x, c.left.x, c.bottom.x),
    maxX: Math.max(c.top.x, c.right.x, c.left.x, c.bottom.x),
    minY: Math.min(c.top.y, c.right.y, c.left.y, c.bottom.y),
    maxY: Math.max(c.top.y, c.right.y, c.left.y, c.bottom.y),
  };
}

/** 检查格子是否在地图内 */
export function isTileInside(pos: GridPos, map: MapInfo): boolean {
  return pos.x >= 0 && pos.y >= 0 && pos.x < map.width && pos.y < map.height;
}

/** 检查矩形（占地）是否完全在地图内 */
export function isRectInside(
  origin: GridPos,
  w: number,
  h: number,
  map: MapInfo,
): boolean {
  return (
    origin.x >= 0 &&
    origin.y >= 0 &&
    origin.x + w <= map.width &&
    origin.y + h <= map.height
  );
}
