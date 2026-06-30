/* ============================================================
 * 多边形几何辅助：自相交检测
 * ========================================================== */

import type { GridPos } from '@/types';

/** 判断 p 是否在线段 a-b 上（端点除外） */
function onSegment(a: GridPos, b: GridPos, p: GridPos): boolean {
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);
  if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) return false;
  // 三点共线
  const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  return cross === 0;
}

function cross(o: GridPos, a: GridPos, b: GridPos): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

/**
 * 两条线段 (a1, a2) 与 (b1, b2) 是否真正相交（端点共享不算）。
 * 共端点的情况返回 false（相邻边天然共点）。
 */
export function segmentsIntersect(
  a1: GridPos,
  a2: GridPos,
  b1: GridPos,
  b2: GridPos,
): boolean {
  // 共端点不算相交（这是相邻边的正常情况）
  const sharedEndpoint =
    (a1.x === b1.x && a1.y === b1.y) ||
    (a1.x === b2.x && a1.y === b2.y) ||
    (a2.x === b1.x && a2.y === b1.y) ||
    (a2.x === b2.x && a2.y === b2.y);
  if (sharedEndpoint) return false;

  const d1 = cross(b1, b2, a1);
  const d2 = cross(b1, b2, a2);
  const d3 = cross(a1, a2, b1);
  const d4 = cross(a1, a2, b2);

  // 严格异侧
  if (
    ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) &&
    ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
  ) {
    return true;
  }

  // 共线时端点落在另一段中间也算相交
  if (d1 === 0 && onSegment(b1, b2, a1)) return true;
  if (d2 === 0 && onSegment(b1, b2, a2)) return true;
  if (d3 === 0 && onSegment(a1, a2, b1)) return true;
  if (d4 === 0 && onSegment(a1, a2, b2)) return true;

  return false;
}

/**
 * 检测在已确定顶点列表 `points` 后追加候选 `candidate` 是否会让多边形自相交。
 *
 * - `isFinal=false`（进行中）：只检查新边 [last → candidate] 与 [0~last-1] 之间所有已存在边
 * - `isFinal=true`（要闭合）：同时检查闭合边 [candidate → start] 是否与其他边相交
 */
export function wouldSelfIntersect(
  points: GridPos[],
  candidate: GridPos,
  isFinal: boolean,
): boolean {
  // 顶点数 < 2 → 还没有"已存在边"，不可能相交
  if (points.length < 2) return false;

  const last = points[points.length - 1];
  // 新边 = [last → candidate]
  // 已有边 = [p0→p1], [p1→p2], ..., [p_{n-2}→p_{n-1}]
  // 跳过相邻边（即和 last 共端点的那一条 [p_{n-2}→last]），因为共端点不算
  for (let i = 0; i < points.length - 2; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (segmentsIntersect(last, candidate, a, b)) return true;
  }

  if (isFinal) {
    // 闭合边 = [candidate → start]
    const start = points[0];
    // 不能和已有边相交（跳过和 start 共端点的 [p0→p1]，以及和 candidate 共端点的 [last→candidate]）
    for (let i = 1; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      if (segmentsIntersect(candidate, start, a, b)) return true;
    }
    // 闭合边 vs 新边自身（只有 last !== candidate 时存在新边）
    // 这种情况其实在上面已检查
  }

  return false;
}
