/* ============================================================
 * 区域栅格化 + 多区域合并工具
 *
 * 把任意 region（rect / polygon / tiles）转成它所覆盖的 tile 集合，
 * 用于"合并多个区域 → 单一 tiles 区域"功能。
 * ========================================================== */

import type { GridPos, MapInfo, Region } from '@/types';

/** 射线法判断点 (x,y) 是否在多边形内（顶点为格线交点，使用格子中心 +0.5 偏移调用） */
export function pointInPolygon(x: number, y: number, pts: GridPos[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x;
    const yi = pts[i].y;
    const xj = pts[j].x;
    const yj = pts[j].y;
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * 把一个区域栅格化成它覆盖的全部格子。
 * - rect    : 把 [minX,minY)~(maxX,maxY) 范围内所有格子枚举
 * - polygon : 对地图所有格子逐个用 pointInPolygon(中心点) 判定
 * - tiles   : 直接返回拷贝
 */
export function regionToTiles(r: Region, map: MapInfo): GridPos[] {
  if (r.kind === 'rect') {
    const out: GridPos[] = [];
    const x1 = Math.max(0, Math.min(map.width, Math.min(r.minX, r.maxX)));
    const x2 = Math.max(0, Math.min(map.width, Math.max(r.minX, r.maxX)));
    const y1 = Math.max(0, Math.min(map.height, Math.min(r.minY, r.maxY)));
    const y2 = Math.max(0, Math.min(map.height, Math.max(r.minY, r.maxY)));
    for (let y = y1; y < y2; y++) {
      for (let x = x1; x < x2; x++) {
        out.push({ x, y });
      }
    }
    return out;
  }
  if (r.kind === 'polygon') {
    const out: GridPos[] = [];
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        if (pointInPolygon(x + 0.5, y + 0.5, r.points)) {
          out.push({ x, y });
        }
      }
    }
    return out;
  }
  // tiles
  return r.tiles.map((t) => ({ x: t.x, y: t.y }));
}

/** 把多个 tile 数组合并去重 */
export function mergeTileSets(sets: GridPos[][]): GridPos[] {
  const seen = new Set<number>();
  const out: GridPos[] = [];
  for (const arr of sets) {
    for (const t of arr) {
      // 用 (x * 100003 + y) 作 key（地图远不会超过 10w，安全）
      const k = t.x * 100003 + t.y;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ x: t.x, y: t.y });
    }
  }
  return out;
}
