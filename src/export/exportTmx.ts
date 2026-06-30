/**
 * 导出 TMX（TiledMap 兼容格式）
 *
 * 结构（全部用 ObjectGroup，不依赖任何 tileset 图像资源）：
 *   - <objectgroup name="Buildings">  每个建筑一个 Object
 *   - <objectgroup name="Markers">    每个点标记一个 Object
 *   - <objectgroup name="Regions">    区域：
 *       - rect    → 一个矩形 Object
 *       - polygon → 一个 <polygon> Object
 *       - tiles   → 一个汇总 Object（带完整 tiles JSON） + 每个格子一个 1×1 Object
 *
 * 这样 Tiled 打开即可直接看到所有元素的轮廓框，跟在我们编辑器里的视觉一致。
 *
 * 坐标约定（Tiled isometric 官方）：
 *   - x = gridX * tileHeight
 *   - y = gridY * tileHeight
 *   - width / height 同样按 grid 数 × tileHeight
 *   - 业务侧推荐直接读 properties 里的 gridX / gridY / occupyWidth / occupyHeight，
 *     不要解析像素 x/y。
 */

import type { MapInfo, MapProject } from '@/types';
import { exportProject } from '@/store';

export function exportTmx(): string {
  const p = exportProject();
  return buildTmx(p);
}

/** (gridX, gridY) → Tiled isometric object 像素坐标 */
function gridToTiledIsoPx(gx: number, gy: number, m: MapInfo) {
  return {
    x: gx * m.tileHeight,
    y: gy * m.tileHeight,
  };
}

function buildTmx(p: MapProject): string {
  const m = p.map;
  const lines: string[] = [];

  lines.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  lines.push(
    `<map version="1.10" tiledversion="1.10.0" orientation="isometric" renderorder="right-down" ` +
      `width="${m.width}" height="${m.height}" tilewidth="${m.tileWidth}" tileheight="${m.tileHeight}" ` +
      `infinite="0" nextlayerid="10" nextobjectid="1000">`,
  );

  let oid = 1;

  // ===== Buildings =====
  lines.push(`  <objectgroup id="3" name="Buildings">`);
  for (const b of p.buildings) {
    const pos = gridToTiledIsoPx(b.x, b.y, m);
    const objW = b.width * m.tileHeight;
    const objH = b.height * m.tileHeight;
    lines.push(
      `    <object id="${oid++}" name="${esc(b.name)}" x="${pos.x.toFixed(2)}" y="${pos.y.toFixed(2)}" width="${objW}" height="${objH}">`,
    );
    lines.push(`      <properties>`);
    lines.push(prop('uid', b.uid));
    lines.push(prop('presetId', b.presetId));
    lines.push(prop('configId', b.configId, 'int'));
    lines.push(prop('gridX', b.x, 'int'));
    lines.push(prop('gridY', b.y, 'int'));
    lines.push(prop('occupyWidth', b.width, 'int'));
    lines.push(prop('occupyHeight', b.height, 'int'));
    if (b.res) lines.push(prop('res', b.res));
    lines.push(prop('snapMode', b.snapMode));
    lines.push(prop('color', b.color, 'color'));
    lines.push(`      </properties>`);
    lines.push(`    </object>`);
  }
  lines.push(`  </objectgroup>`);

  // ===== Markers =====
  lines.push(`  <objectgroup id="4" name="Markers">`);
  for (const mk of p.markers) {
    const pos = gridToTiledIsoPx(mk.x, mk.y, m);
    lines.push(
      `    <object id="${oid++}" name="${esc(mk.name)}" x="${pos.x.toFixed(2)}" y="${pos.y.toFixed(2)}" width="${m.tileHeight}" height="${m.tileHeight}">`,
    );
    lines.push(`      <properties>`);
    lines.push(prop('markerId', mk.markerId));
    lines.push(prop('gridX', mk.x, 'int'));
    lines.push(prop('gridY', mk.y, 'int'));
    lines.push(prop('layerId', mk.layerId));
    lines.push(prop('color', mk.color, 'color'));
    if (mk.tag) lines.push(prop('tag', mk.tag));
    lines.push(`      </properties>`);
    lines.push(`    </object>`);
  }
  lines.push(`  </objectgroup>`);

  // ===== Regions =====
  lines.push(`  <objectgroup id="5" name="Regions">`);
  for (const r of p.regions) {
    const layer = p.layers.find((l) => l.layerId === r.layerId);
    const color = r.color ?? layer?.color ?? '#ffffff';

    if (r.kind === 'rect') {
      const o = gridToTiledIsoPx(r.minX, r.minY, m);
      const w = (r.maxX - r.minX) * m.tileHeight;
      const h = (r.maxY - r.minY) * m.tileHeight;
      lines.push(
        `    <object id="${oid++}" name="${esc(r.name)}" x="${o.x.toFixed(2)}" y="${o.y.toFixed(2)}" width="${w}" height="${h}">`,
      );
      lines.push(`      <properties>`);
      lines.push(prop('regionId', r.regionId));
      lines.push(prop('kind', 'rect'));
      lines.push(prop('layerId', r.layerId));
      lines.push(prop('minX', r.minX, 'int'));
      lines.push(prop('minY', r.minY, 'int'));
      lines.push(prop('maxX', r.maxX, 'int'));
      lines.push(prop('maxY', r.maxY, 'int'));
      lines.push(prop('color', color, 'color'));
      lines.push(`      </properties>`);
      lines.push(`    </object>`);
    } else if (r.kind === 'polygon') {
      const first = gridToTiledIsoPx(r.points[0].x, r.points[0].y, m);
      const polyStr = r.points
        .map((pt) => {
          const wp = gridToTiledIsoPx(pt.x, pt.y, m);
          return `${(wp.x - first.x).toFixed(2)},${(wp.y - first.y).toFixed(2)}`;
        })
        .join(' ');
      lines.push(
        `    <object id="${oid++}" name="${esc(r.name)}" x="${first.x.toFixed(2)}" y="${first.y.toFixed(2)}">`,
      );
      lines.push(`      <polygon points="${polyStr}"/>`);
      lines.push(`      <properties>`);
      lines.push(prop('regionId', r.regionId));
      lines.push(prop('kind', 'polygon'));
      lines.push(prop('layerId', r.layerId));
      lines.push(prop('vertices', JSON.stringify(r.points)));
      lines.push(prop('color', color, 'color'));
      lines.push(`      </properties>`);
      lines.push(`    </object>`);
    } else {
      // tiles 区域
      // 1) 汇总 Object：携带完整 tiles JSON（业务侧推荐读这个）
      lines.push(`    <object id="${oid++}" name="${esc(r.name)}" x="0" y="0">`);
      lines.push(`      <properties>`);
      lines.push(prop('regionId', r.regionId));
      lines.push(prop('kind', 'tiles'));
      lines.push(prop('layerId', r.layerId));
      lines.push(prop('tiles', JSON.stringify(r.tiles)));
      lines.push(prop('color', color, 'color'));
      lines.push(prop('tileCount', r.tiles.length, 'int'));
      lines.push(prop('isAggregate', 'true', 'bool'));
      lines.push(`      </properties>`);
      lines.push(`    </object>`);

      // 2) 每个格子一个 1×1 矩形 Object，Tiled 直接画框可见
      //    注意：不写 name，避免 Tiled 在每个小格上都绘制文字标签把格子挡住
      for (const t of r.tiles) {
        const o = gridToTiledIsoPx(t.x, t.y, m);
        lines.push(
          `    <object id="${oid++}" x="${o.x.toFixed(2)}" y="${o.y.toFixed(2)}" width="${m.tileHeight}" height="${m.tileHeight}">`,
        );
        lines.push(`      <properties>`);
        lines.push(prop('regionId', r.regionId));
        lines.push(prop('kind', 'tile'));
        lines.push(prop('layerId', r.layerId));
        lines.push(prop('gridX', t.x, 'int'));
        lines.push(prop('gridY', t.y, 'int'));
        lines.push(prop('color', color, 'color'));
        lines.push(`      </properties>`);
        lines.push(`    </object>`);
      }
    }
  }
  lines.push(`  </objectgroup>`);

  lines.push(`</map>`);
  return lines.join('\n');
}

function prop(name: string, value: unknown, type?: string): string {
  const t = type ? ` type="${type}"` : '';
  return `        <property name="${name}"${t} value="${esc(String(value))}"/>`;
}

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
