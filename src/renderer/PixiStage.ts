import {
  Application,
  Container,
  Graphics,
  RenderTexture,
  Sprite,
  Texture,
  Text,
  TextStyle,
  FederatedPointerEvent,
} from 'pixi.js';
import { watch, watchEffect } from 'vue';
import {
  store,
  getActiveLayer,
  addBuilding,
  addRegionRect,
  addRegionPolygon,
  addOrAppendTilesRegion,
  addMarqueeTilesRegion,
  eraseTilesRegion,
  addMarker,
  selectBuilding,
  selectRegion,
  selectMarker,
  clearSelection,
  setMultiSelectedRegions,
  clearMultiSelectedRegions,
  updateBuilding,
  moveRegion,
  getPreset,
  deleteBuilding,
  deleteRegion,
  deleteMarker,
} from '@/store';
import {
  beginCoalesce,
  endCoalesce,
} from '@/editor/history';
import { wouldSelfIntersect } from '@/editor/polygon';
import {
  mapBounds,
  mapCorners,
  tileToWorld,
  vertexToWorld,
  worldToTile,
  worldToVertex,
  clampTile,
  clampVertex,
} from '@/editor/coordinate';
import type { GridPos, Region } from '@/types';

/**
 * Pixi 渲染主控
 * 单实例，挂在某个 HTMLElement 上。
 */
export class PixiStage {
  app!: Application;
  /** 相机 Viewport（处理缩放/平移） */
  viewport!: Container;

  /** 各层 Graphics */
  gridLayer = new Graphics();
  cornerLabelLayer = new Container();
  regionLayer = new Container();
  axesLayer = new Graphics();
  buildingLayer = new Container();
  markerLayer = new Container();
  hoverLayer = new Graphics();
  toolPreviewLayer = new Graphics();
  selectionLayer = new Graphics();
  /** 屏幕级遮罩层（不受 viewport 影响，用于框选预览） */
  screenOverlay = new Graphics();
  /** 参考背景图 Sprite（位于 viewport 内，地图层之下） */
  bgImageContainer = new Container();
  private bgSprite: Sprite | null = null;
  private bgTexture: Texture | null = null;

  /** 状态 */
  private scale = 1;
  private offsetX = 0;
  private offsetY = 0;
  private isPanning = false;
  private panStart = { x: 0, y: 0, ox: 0, oy: 0 };
  private spaceDown = false;

  /** 工具临时状态 */
  private rectDragStart: GridPos | null = null;
  private rectDragEnd: GridPos | null = null;
  private polyPoints: GridPos[] = [];
  /** 上次落点的时间戳，用于判断双击完成 */
  private _lastPolyClickAt = 0;
  /** 闭合失败时间戳（用于闪烁提示，最近 500ms 内红色闪烁） */
  private _polyFinishRejected = 0;

  /** 框选（屏幕坐标系，单位 = 屏幕 CSS 像素） */
  private marqueeStart: { x: number; y: number } | null = null;
  private marqueeEnd: { x: number; y: number } | null = null;

  /** 鼠标当前格 */
  private hoverTile: GridPos | null = null;
  private hoverVertex: GridPos | null = null;

  /** 拖动建筑 */
  private dragBuildingUid: string | null = null;
  private dragBuildingOffset: GridPos = { x: 0, y: 0 };

  /** 拖动区域 */
  private dragRegionId: string | null = null;
  private dragRegionLastTile: GridPos = { x: 0, y: 0 };

  /** UI 回调 */
  onHoverChange?: (t: GridPos | null) => void;

  init(container: HTMLElement) {
    this.app = new Application({
      resizeTo: container,
      background: '#262626',
      antialias: true,
      autoDensity: true,
      resolution: window.devicePixelRatio || 1,
    });
    container.appendChild(this.app.view as HTMLCanvasElement);

    this.viewport = new Container();
    this.app.stage.addChild(this.viewport);

    this.viewport.addChild(this.bgImageContainer);
    this.viewport.addChild(this.gridLayer);
    this.viewport.addChild(this.regionLayer);
    this.viewport.addChild(this.axesLayer);
    this.viewport.addChild(this.buildingLayer);
    this.viewport.addChild(this.markerLayer);
    this.viewport.addChild(this.cornerLabelLayer);
    this.viewport.addChild(this.hoverLayer);
    this.viewport.addChild(this.toolPreviewLayer);
    this.viewport.addChild(this.selectionLayer);

    // 屏幕级遮罩层挂在 stage（不挂 viewport），不受缩放/平移影响
    this.app.stage.addChild(this.screenOverlay);

    this.app.stage.eventMode = 'static';
    this.app.stage.hitArea = this.app.screen;

    this.bindEvents();
    this.fitToScreen();

    // 监听 store 变化重绘
    watch(
      () => [
        store.map.width,
        store.map.height,
        store.map.tileWidth,
        store.map.tileHeight,
        store.showGrid,
        store.showVisualAxes,
        store.showGridAxes,
        store.showCornerLabels,
      ],
      () => {
        this.drawGrid();
        this.drawCornerLabels();
        this.drawAxes();
        this.drawRegions();
        this.drawBuildings();
        this.drawMarkers();
        this.drawSelection();
      },
      { immediate: false },
    );

    watch(
      () => store.buildings.length,
      () => this.drawBuildings(),
    );
    watch(
      () => store.regions.length,
      () => this.drawRegions(),
    );
    watch(
      () => store.markers.length,
      () => this.drawMarkers(),
    );
    watch(
      () => [store.selection.type, store.selection.id],
      () => this.drawSelection(),
    );
    // 多选区域变化时也要刷新选中描边
    watch(
      () => store.multiSelectedRegionIds.slice(),
      () => this.drawSelection(),
    );

    // 用 watchEffect 强保证 reactive 跟踪：
    // 在内部"读取"我们关心的属性，Vue 自动收集依赖，任何变化都会重跑
    watchEffect(() => {
      // 显式 touch 这些字段，确保依赖被收集
      for (const l of store.layers) {
        void l.color;
        void l.visible;
        void l.opacity;
        void l.locked;
        void l.name;
      }
      for (const r of store.regions) {
        void r.color;
        void r.opacity;
        void r.name;
        void r.layerId;
        void r.kind;
        void r.visible;
        if (r.kind === 'rect') {
          void r.minX; void r.minY; void r.maxX; void r.maxY;
        } else if (r.kind === 'polygon') {
          for (const p of r.points) { void p.x; void p.y; }
        } else {
          for (const t of r.tiles) { void t.x; void t.y; }
        }
      }
      this.drawRegions();
      this.drawMarkers();
    });

    watchEffect(() => {
      for (const b of store.buildings) {
        void b.x; void b.y; void b.width; void b.height;
        void b.name; void b.color; void b.configId; void b.res; void b.visible;
      }
      this.drawBuildings();
    });

    watchEffect(() => {
      for (const m of store.markers) {
        void m.x; void m.y; void m.color; void m.name; void m.layerId; void m.visible;
      }
      this.drawMarkers();
    });
    watch(
      () => store.tool,
      () => {
        this.rectDragStart = this.rectDragEnd = null;
        this.polyPoints = [];
        this.marqueeStart = this.marqueeEnd = null;
        this.drawToolPreview();
        this.drawMarqueeOverlay();
        this.drawHover();
      },
    );

    // 切换建筑预设 / 吸附模式 时实时刷新建筑落点预览
    watch(
      () => [store.activePresetId, store.buildingSnapMode],
      () => {
        if (store.tool === 'placeBuilding') this.drawToolPreview();
      },
    );

    // 参考背景图变化
    watchEffect(() => {
      const bg = store.bgImage;
      void bg.url;
      void bg.opacity;
      void bg.visible;
      void bg.offsetX;
      void bg.offsetY;
      void bg.scale;
      this.drawBgImage();
    });

    // 初始绘制
    this.drawGrid();
    this.drawCornerLabels();
    this.drawAxes();
    this.drawBuildings();
    this.drawRegions();
    this.drawMarkers();
    this.drawSelection();
  }

  destroy() {
    this.app?.destroy(true, { children: true });
  }

  /** 视口聚焦：将指定世界坐标移到屏幕中心 */
  focusOn(worldX: number, worldY: number) {
    this.offsetX = this.app.screen.width / 2 - worldX * this.scale;
    this.offsetY = this.app.screen.height / 2 - worldY * this.scale;
    this.applyTransform();
  }

  /** 导出地图为去背景 PNG 图片 */
  async exportMapToPNG(): Promise<Blob | null> {
    const app = this.app;
    const map = store.map;
    const bounds = mapBounds(map);
    const bw = Math.ceil(bounds.maxX - bounds.minX);
    const bh = Math.ceil(bounds.maxY - bounds.minY);
    if (bw <= 0 || bh <= 0) return null;

    const padding = 4;
    const outW = bw + padding * 2;
    const outH = bh + padding * 2;

    // 保存当前状态
    const prevScale = this.scale;
    const prevOffsetX = this.offsetX;
    const prevOffsetY = this.offsetY;
    const restore = () => {
      this.scale = prevScale;
      this.offsetX = prevOffsetX;
      this.offsetY = prevOffsetY;
      this.applyTransform();
      app.render();
    };

    // 调视口：scale=1，地图内切偏移
    this.scale = 1;
    this.offsetX = -bounds.minX + padding;
    this.offsetY = -bounds.minY + padding;
    this.applyTransform();

    // 用 RenderTexture 离屏渲染，不受 app canvas 尺寸限制
    try {
      const rt = RenderTexture.create({ width: outW, height: outH });
      app.renderer.render(this.viewport, { renderTexture: rt });

      const extract = (app.renderer as any).extract;
      const canvas = extract?.canvas?.(rt) as HTMLCanvasElement | undefined;
      rt.destroy();

      restore();

      if (canvas && canvas.width > 0 && canvas.height > 0) {
        return new Promise<Blob>((resolve) => {
          canvas.toBlob((blob) => {
            if (blob) resolve(blob);
          }, 'image/png');
        });
      }
      return null;
    } catch {
      restore();
      return null;
    }
  }

  /* ============================================================
   * 视图：缩放 / 平移
   * ========================================================== */

  applyTransform() {
    this.viewport.scale.set(this.scale);
    this.viewport.position.set(this.offsetX, this.offsetY);
  }

  fitToScreen() {
    const bounds = mapBounds(store.map);
    const padding = 80;
    const w = bounds.maxX - bounds.minX;
    const h = bounds.maxY - bounds.minY;
    const sx = (this.app.screen.width - padding * 2) / w;
    const sy = (this.app.screen.height - padding * 2) / h;
    this.scale = Math.min(sx, sy);
    // 将地图中心放到屏幕中心
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cy = (bounds.minY + bounds.maxY) / 2;
    this.offsetX = this.app.screen.width / 2 - cx * this.scale;
    this.offsetY = this.app.screen.height / 2 - cy * this.scale;
    this.applyTransform();
  }

  /* ============================================================
   * 事件
   * ========================================================== */

  private bindEvents() {
    const view = this.app.view as HTMLCanvasElement;

    // 滚轮缩放
    view.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const rect = view.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const wx = (mx - this.offsetX) / this.scale;
        const wy = (my - this.offsetY) / this.scale;
        const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
        this.scale = Math.max(0.1, Math.min(8, this.scale * factor));
        this.offsetX = mx - wx * this.scale;
        this.offsetY = my - wy * this.scale;
        this.applyTransform();
      },
      { passive: false },
    );

    // 空格平移
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space') this.spaceDown = true;
      if (e.code === 'Escape') {
        this.polyPoints = [];
        this.rectDragStart = this.rectDragEnd = null;
        this.marqueeStart = this.marqueeEnd = null;
        this.drawToolPreview();
        this.drawMarqueeOverlay();
        clearSelection();
      }
      // 多边形绘制中：
      //   - Enter: 完成
      //   - Ctrl+Z: 撤回上一个顶点（拦截，不走全局 undo）
      //   - Backspace（无选中时）：撤回上一个顶点
      if (store.tool === 'regionPolygon' && this.polyPoints.length > 0) {
        if (e.code === 'Enter' || e.code === 'NumpadEnter') {
          e.preventDefault();
          this.finishPolygon();
          return;
        }
        const isCtrlZ = (e.ctrlKey || e.metaKey) && !e.shiftKey && (e.code === 'KeyZ' || e.key === 'z' || e.key === 'Z');
        if (isCtrlZ) {
          e.preventDefault();
          e.stopPropagation();
          this.polyPoints.pop();
          this.drawToolPreview();
          return;
        }
        if (e.code === 'Backspace' && store.selection.type === 'none') {
          e.preventDefault();
          this.polyPoints.pop();
          this.drawToolPreview();
          return;
        }
      }
      if (e.code === 'Delete' || e.code === 'Backspace') {
        this.deleteSelected();
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') this.spaceDown = false;
    });

    // 指针
    this.app.stage.on('pointerdown', this.onPointerDown.bind(this));
    this.app.stage.on('pointermove', this.onPointerMove.bind(this));
    this.app.stage.on('pointerup', this.onPointerUp.bind(this));
    this.app.stage.on('pointerupoutside', this.onPointerUp.bind(this));
  }

  /** 屏幕 -> 世界坐标 */
  private screenToWorld(e: FederatedPointerEvent) {
    const p = e.global;
    return {
      x: (p.x - this.offsetX) / this.scale,
      y: (p.y - this.offsetY) / this.scale,
    };
  }

  private onPointerDown(e: FederatedPointerEvent) {
    const world = this.screenToWorld(e);
    const isMiddle = (e.button ?? 0) === 1;
    const isRight = (e.button ?? 0) === 2;

    if (this.spaceDown || isMiddle) {
      this.isPanning = true;
      this.panStart = {
        x: e.global.x,
        y: e.global.y,
        ox: this.offsetX,
        oy: this.offsetY,
      };
      return;
    }

    if (isRight) {
      // 右键：多边形完成 / 选择退出
      if (store.tool === 'regionPolygon' && this.polyPoints.length >= 3) {
        this.finishPolygon();
      } else {
        clearSelection();
      }
      return;
    }

    const tile = clampTile(worldToTile(world, store.map), store.map);
    const vert = clampVertex(worldToVertex(world, store.map), store.map);

    switch (store.tool) {
      case 'select': {
        const hit = this.hitTest(world);
        if (hit) {
          if (hit.type === 'building') {
            selectBuilding(hit.id);
            const b = store.buildings.find((x) => x.uid === hit.id);
            if (b) {
              this.dragBuildingUid = b.uid;
              // 拖拽偏移量基于存储坐标（右下角/中心），不是显示用左上角
              this.dragBuildingOffset = { x: tile.x - b.x, y: tile.y - b.y };
              // 拖动期间合并为单步撤销
              beginCoalesce('move building');
            }
          } else if (hit.type === 'region') {
            const native = (e.nativeEvent as PointerEvent | undefined);
            const multi = (native?.ctrlKey || native?.metaKey || native?.shiftKey) ?? false;
            if (multi) {
              // Ctrl/Shift+点击：加入/移出多选集合
              const ids = [...store.multiSelectedRegionIds];
              // 首次进入多选：把当前已单选区域种进集合
              if (ids.length === 0 && store.selection.type === 'region' && store.selection.id && store.selection.id !== hit.id) {
                ids.push(store.selection.id);
              }
              // 跨图层检查
              if (ids.length > 0) {
                const any = store.regions.find((r) => r.regionId === ids[0]);
                const target = store.regions.find((r) => r.regionId === hit.id);
                if (any && target && target.layerId !== any.layerId) {
                  // 跨图层，忽略
                } else {
                  const idx = ids.indexOf(hit.id);
                  if (idx >= 0) ids.splice(idx, 1);
                  else ids.push(hit.id);
                }
              } else {
                ids.push(hit.id);
              }
              // 退化处理
              if (ids.length === 0) {
                clearMultiSelectedRegions();
                clearSelection();
              } else if (ids.length === 1) {
                clearMultiSelectedRegions();
                selectRegion(ids[0]);
              } else {
                clearSelection();
                setMultiSelectedRegions(ids);
              }
            } else {
              // 普通点击：单选
              clearMultiSelectedRegions();
              selectRegion(hit.id);
              this.dragRegionId = hit.id;
              this.dragRegionLastTile = tile;
              beginCoalesce('move region');
            }
          } else if (hit.type === 'marker') {
            selectMarker(hit.id);
          }
        } else {
          clearSelection();
        }
        break;
      }

      case 'placeBuilding': {
        if (!store.activePresetId) break;
        const preset = getPreset(store.activePresetId);
        if (!preset) break;
        // 建筑比地图还大，无法放置
        if (preset.width > store.map.width || preset.height > store.map.height) {
          break;
        }
        const origin = this.computeBuildingOrigin(
          tile,
          preset.width,
          preset.height,
          store.buildingSnapMode,
        );
        // 若超出地图边界，clamp 到能完整放下的位置（贴边）
        const clamped = {
          x: Math.max(0, Math.min(store.map.width - preset.width, origin.x)),
          y: Math.max(0, Math.min(store.map.height - preset.height, origin.y)),
        };
        addBuilding(preset.presetId, clamped.x, clamped.y, store.buildingSnapMode);
        break;
      }

      case 'regionRect': {
        this.rectDragStart = vert;
        this.rectDragEnd = vert;
        this.drawToolPreview();
        break;
      }

      case 'regionMarquee': {
        // 用屏幕坐标存框选起点（CSS 像素，与 e.global 一致）
        this.marqueeStart = { x: e.global.x, y: e.global.y };
        this.marqueeEnd = { x: e.global.x, y: e.global.y };
        this.drawMarqueeOverlay();
        break;
      }

      case 'regionPolygon': {
        // 双击同一顶点 = 完成
        const last = this.polyPoints[this.polyPoints.length - 1];
        const now = performance.now();
        if (
          last &&
          last.x === vert.x &&
          last.y === vert.y &&
          now - this._lastPolyClickAt < 350 &&
          this.polyPoints.length >= 3
        ) {
          this.finishPolygon();
          this._lastPolyClickAt = 0;
          break;
        }
        // 自相交检测：新边会和已有边相交 → 拒绝落点
        if (wouldSelfIntersect(this.polyPoints, vert, false)) {
          // 给点视觉反馈：闪一下红色（仅刷新预览，预览里会检测到 hover 与候选一致并染红）
          this.drawToolPreview();
          break;
        }
        this.polyPoints.push(vert);
        this._lastPolyClickAt = now;
        this.drawToolPreview();
        break;
      }

      case 'regionTiles': {
        const layer = getActiveLayer();
        if (layer && !layer.locked) {
          beginCoalesce('paint tiles');
          addOrAppendTilesRegion(layer.layerId, tile);
        }
        this._brushing = true;
        break;
      }

      case 'eraseTiles': {
        const layer = getActiveLayer();
        if (layer && !layer.locked) {
          beginCoalesce('erase tiles');
          eraseTilesRegion(layer.layerId, tile);
        }
        this._erasing = true;
        break;
      }

      case 'marker': {
        const layer = getActiveLayer();
        if (layer && !layer.locked)
          addMarker(layer.layerId, tile.x, tile.y, layer.name, layer.color);
        break;
      }
    }
  }

  private _brushing = false;
  private _erasing = false;

  private onPointerMove(e: FederatedPointerEvent) {
    const world = this.screenToWorld(e);

    if (this.isPanning) {
      this.offsetX = this.panStart.ox + (e.global.x - this.panStart.x);
      this.offsetY = this.panStart.oy + (e.global.y - this.panStart.y);
      this.applyTransform();
      return;
    }

    const tile = clampTile(worldToTile(world, store.map), store.map);
    const vert = clampVertex(worldToVertex(world, store.map), store.map);
    this.hoverTile = tile;
    this.hoverVertex = vert;
    this.onHoverChange?.(tile);
    this.drawHover();

    if (this.dragBuildingUid) {
      const b = store.buildings.find((x) => x.uid === this.dragBuildingUid);
      if (b) {
        const nx = tile.x - this.dragBuildingOffset.x;
        const ny = tile.y - this.dragBuildingOffset.y;
        // 拖到边缘自动 clamp 而不是卡住
        const cx = Math.max(0, Math.min(store.map.width - b.width, nx));
        const cy = Math.max(0, Math.min(store.map.height - b.height, ny));
        if (cx !== b.x || cy !== b.y) {
          updateBuilding(b.uid, { x: cx, y: cy });
        }
      }
      return;
    }

    if (this.dragRegionId) {
      const dx = tile.x - this.dragRegionLastTile.x;
      const dy = tile.y - this.dragRegionLastTile.y;
      if (dx !== 0 || dy !== 0) {
        moveRegion(this.dragRegionId, dx, dy);
        this.dragRegionLastTile = tile;
      }
      return;
    }

    if (store.tool === 'regionRect' && this.rectDragStart) {
      this.rectDragEnd = vert;
      this.drawToolPreview();
    } else if (store.tool === 'regionMarquee' && this.marqueeStart) {
      this.marqueeEnd = { x: e.global.x, y: e.global.y };
      this.drawMarqueeOverlay();
    } else if (store.tool === 'regionPolygon') {
      this.drawToolPreview();
    } else if (store.tool === 'regionTiles' && this._brushing) {
      const layer = getActiveLayer();
      if (layer && !layer.locked) addOrAppendTilesRegion(layer.layerId, tile);
    } else if (store.tool === 'eraseTiles' && this._erasing) {
      const layer = getActiveLayer();
      if (layer && !layer.locked) eraseTilesRegion(layer.layerId, tile);
    } else if (store.tool === 'placeBuilding') {
      this.drawToolPreview();
    }
  }

  private onPointerUp(_e: FederatedPointerEvent) {
    this.isPanning = false;

    // 结束所有可能开启的合并
    if (this._brushing) {
      endCoalesce();
      this._brushing = false;
    }
    if (this._erasing) {
      endCoalesce();
      this._erasing = false;
    }
    if (this.dragBuildingUid) {
      endCoalesce();
      this.dragBuildingUid = null;
    }
    if (this.dragRegionId) {
      endCoalesce();
      this.dragRegionId = null;
    }

    if (store.tool === 'regionRect' && this.rectDragStart && this.rectDragEnd) {
      const layer = getActiveLayer();
      if (
        layer &&
        !layer.locked &&
        (this.rectDragStart.x !== this.rectDragEnd.x ||
          this.rectDragStart.y !== this.rectDragEnd.y)
      ) {
        addRegionRect(
          layer.layerId,
          this.rectDragStart.x,
          this.rectDragStart.y,
          this.rectDragEnd.x,
          this.rectDragEnd.y,
        );
      }
      this.rectDragStart = this.rectDragEnd = null;
      this.drawToolPreview();
    }

    // 框选结束：把屏幕矩形内的格子收集成 tiles 区域
    if (store.tool === 'regionMarquee' && this.marqueeStart && this.marqueeEnd) {
      this.commitMarquee();
      this.marqueeStart = this.marqueeEnd = null;
      this.drawMarqueeOverlay();
    }
  }

  /** 完成多边形绘制（写入 store，清空预览） */
  private finishPolygon() {
    if (this.polyPoints.length < 3) return;
    // 检查闭合边（最后一个顶点 → 起点）是否与已有边自相交
    const start = this.polyPoints[0];
    if (wouldSelfIntersect(this.polyPoints, start, true)) {
      // 拒绝完成；保留当前顶点，让用户继续调整或撤回
      this._polyFinishRejected = performance.now();
      this.drawToolPreview();
      // 500ms 后清除闪烁
      window.setTimeout(() => {
        this._polyFinishRejected = 0;
        this.drawToolPreview();
      }, 520);
      return;
    }
    const layer = getActiveLayer();
    if (layer && !layer.locked) {
      if (store.polygonOutputMode === 'tiles') {
        // 把内部覆盖的格子收集为 tiles 区域
        const tiles: GridPos[] = [];
        for (let gy = 0; gy < store.map.height; gy++) {
          for (let gx = 0; gx < store.map.width; gx++) {
            // 用格子中心点做点-多边形测试（多边形顶点在格线交点，刚好不在格子中心）
            if (pointInPolygon(gx + 0.5, gy + 0.5, this.polyPoints)) {
              tiles.push({ x: gx, y: gy });
            }
          }
        }
        if (tiles.length) {
          addMarqueeTilesRegion(layer.layerId, tiles, '多边形覆盖区域');
        }
      } else {
        addRegionPolygon(layer.layerId, this.polyPoints);
      }
    }
    this.polyPoints = [];
    this._lastPolyClickAt = 0;
    this._polyFinishRejected = 0;
    this.drawToolPreview();
  }

  /** 把屏幕矩形覆盖到的格子收集成一个 tiles 区域 */
  private commitMarquee() {
    if (!this.marqueeStart || !this.marqueeEnd) return;
    const layer = getActiveLayer();
    if (!layer || layer.locked) return;

    const x1 = Math.min(this.marqueeStart.x, this.marqueeEnd.x);
    const x2 = Math.max(this.marqueeStart.x, this.marqueeEnd.x);
    const y1 = Math.min(this.marqueeStart.y, this.marqueeEnd.y);
    const y2 = Math.max(this.marqueeStart.y, this.marqueeEnd.y);

    // 小于 3px 视作误触
    if (x2 - x1 < 3 || y2 - y1 < 3) return;

    const tiles: GridPos[] = [];
    const map = store.map;
    for (let gy = 0; gy < map.height; gy++) {
      for (let gx = 0; gx < map.width; gx++) {
        // 格子中心的世界坐标
        const wp = tileToWorld({ x: gx, y: gy }, map);
        // 世界 → 屏幕（应用 viewport 变换）
        const sx = wp.x * this.scale + this.offsetX;
        const sy = wp.y * this.scale + this.offsetY;
        if (sx >= x1 && sx <= x2 && sy >= y1 && sy <= y2) {
          tiles.push({ x: gx, y: gy });
        }
      }
    }
    if (tiles.length) {
      addMarqueeTilesRegion(layer.layerId, tiles);
    }
  }

  /** 屏幕级框选预览（虚线矩形） */
  private drawMarqueeOverlay() {
    const g = this.screenOverlay;
    g.clear();
    if (store.tool !== 'regionMarquee' || !this.marqueeStart || !this.marqueeEnd) {
      return;
    }
    const x1 = Math.min(this.marqueeStart.x, this.marqueeEnd.x);
    const x2 = Math.max(this.marqueeStart.x, this.marqueeEnd.x);
    const y1 = Math.min(this.marqueeStart.y, this.marqueeEnd.y);
    const y2 = Math.max(this.marqueeStart.y, this.marqueeEnd.y);
    const w = x2 - x1;
    const h = y2 - y1;

    const layer = getActiveLayer();
    const color = layer ? parseColor(layer.color) : 0x5cb85c;

    // 半透明填充
    g.beginFill(color, 0.18);
    g.drawRect(x1, y1, w, h);
    g.endFill();

    // 实线边框
    g.lineStyle({ width: 1.5, color: 0xffffff, alpha: 1 });
    g.drawRect(x1, y1, w, h);
  }

  /** 删除当前选中 */
  private deleteSelected() {
    const { type, id } = store.selection;
    if (!id) return;
    if (type === 'building') deleteBuilding(id);
    else if (type === 'region') deleteRegion(id);
    else if (type === 'marker') deleteMarker(id);
    clearSelection();
  }

  /* ============================================================
   * 命中检测
   * ========================================================== */

  private hitTest(world: { x: number; y: number }):
    | { type: 'building' | 'region' | 'marker'; id: string }
    | null {
    // 建筑（顶层优先）
    for (let i = store.buildings.length - 1; i >= 0; i--) {
      const b = store.buildings[i];
      if (b.visible === false) continue;
      // 命中检测也需用显示用的左上角坐标
      const hox = b.width >= 3 ? b.x - 1 : (b.width === 2 ? b.x - 1 : b.x);
      const hoy = b.height >= 3 ? b.y - 1 : (b.height === 2 ? b.y - 1 : b.y);
      if (this.pointInTileRect(world, hox, hoy, b.width, b.height))
        return { type: 'building', id: b.uid };
    }
    // 区域
    for (let i = store.regions.length - 1; i >= 0; i--) {
      const r = store.regions[i];
      const layer = store.layers.find((l) => l.layerId === r.layerId);
      if (!layer || !layer.visible) continue;
      if (r.visible === false) continue;
      if (this.pointInRegion(world, r)) return { type: 'region', id: r.regionId };
    }
    // 标记
    for (let i = store.markers.length - 1; i >= 0; i--) {
      const m = store.markers[i];
      const layer = store.layers.find((l) => l.layerId === m.layerId);
      if (!layer || !layer.visible) continue;
      if (m.visible === false) continue;
      if (this.pointInTileRect(world, m.x, m.y, 1, 1))
        return { type: 'marker', id: m.markerId };
    }
    return null;
  }

  private pointInTileRect(
    world: { x: number; y: number },
    ox: number,
    oy: number,
    w: number,
    h: number,
  ) {
    // 把世界坐标反解成连续格坐标，看是否落在 [ox, ox+w) × [oy, oy+h)
    const fx = world.x / (store.map.tileWidth / 2);
    const fy = world.y / (store.map.tileHeight / 2);
    const gx = (fx + fy) / 2;
    const gy = (fy - fx) / 2;
    return gx >= ox && gx < ox + w && gy >= oy && gy < oy + h;
  }

  private pointInRegion(world: { x: number; y: number }, r: Region): boolean {
    if (r.kind === 'rect') {
      const fx = world.x / (store.map.tileWidth / 2);
      const fy = world.y / (store.map.tileHeight / 2);
      const gx = (fx + fy) / 2;
      const gy = (fy - fx) / 2;
      return gx >= r.minX && gx <= r.maxX && gy >= r.minY && gy <= r.maxY;
    }
    if (r.kind === 'polygon') {
      // 直接在格坐标空间做奇偶判定
      const fx = world.x / (store.map.tileWidth / 2);
      const fy = world.y / (store.map.tileHeight / 2);
      const gx = (fx + fy) / 2;
      const gy = (fy - fx) / 2;
      return pointInPolygon(gx, gy, r.points);
    }
    if (r.kind === 'tiles') {
      const fx = world.x / (store.map.tileWidth / 2);
      const fy = world.y / (store.map.tileHeight / 2);
      const tx = Math.floor((fx + fy) / 2);
      const ty = Math.floor((fy - fx) / 2);
      return r.tiles.some((t) => t.x === tx && t.y === ty);
    }
    return false;
  }

  /* ============================================================
   * 计算放置建筑左上角
   * ========================================================== */

  computeBuildingOrigin(
    cursorTile: GridPos,
    w: number,
    h: number,
    mode: 'topLeft' | 'center',
  ): GridPos {
    if (mode === 'topLeft') return { x: cursorTile.x, y: cursorTile.y };
    return {
      x: cursorTile.x - Math.floor(w / 2),
      y: cursorTile.y - Math.floor(h / 2),
    };
  }

  /* ============================================================
   * 绘制：网格
   * ========================================================== */

  drawGrid() {
    const g = this.gridLayer;
    g.clear();
    if (!store.showGrid) return;

    const map = store.map;
    // 1. 地图外框（菱形）
    const corners = mapCorners(map);
    g.lineStyle({ width: 2, color: 0xffffff, alpha: 0.9 });
    g.beginFill(0x3a5a3a, 0.5);
    g.moveTo(corners.top.x, corners.top.y);
    g.lineTo(corners.right.x, corners.right.y);
    g.lineTo(corners.bottom.x, corners.bottom.y);
    g.lineTo(corners.left.x, corners.left.y);
    g.closePath();
    g.endFill();

    // 2. 内部格线
    g.lineStyle({ width: 1, color: 0xffffff, alpha: 0.15 });
    // 平行 y 轴（x = const）线
    for (let i = 1; i < map.width; i++) {
      const a = vertexToWorld({ x: i, y: 0 }, map);
      const b = vertexToWorld({ x: i, y: map.height }, map);
      g.moveTo(a.x, a.y);
      g.lineTo(b.x, b.y);
    }
    // 平行 x 轴（y = const）线
    for (let j = 1; j < map.height; j++) {
      const a = vertexToWorld({ x: 0, y: j }, map);
      const b = vertexToWorld({ x: map.width, y: j }, map);
      g.moveTo(a.x, a.y);
      g.lineTo(b.x, b.y);
    }
  }

  /* ============================================================
   * 绘制：四角坐标标签
   * ========================================================== */

  drawCornerLabels() {
    this.cornerLabelLayer.removeChildren();
    if (!store.showCornerLabels) return;

    const map = store.map;
    const corners = mapCorners(map);
    const style = new TextStyle({
      fill: '#ffffff',
      fontSize: 16,
      fontWeight: 'bold',
      stroke: '#000000',
      strokeThickness: 3,
    });
    const midStyle = new TextStyle({
      fill: '#ffe17a',
      fontSize: 14,
      fontWeight: 'bold',
      stroke: '#000000',
      strokeThickness: 3,
    });
    const centerStyle = new TextStyle({
      fill: '#7ad4ff',
      fontSize: 14,
      fontWeight: 'bold',
      stroke: '#000000',
      strokeThickness: 3,
    });

    const mk = (text: string, x: number, y: number, ax: number, ay: number, s: TextStyle = style) => {
      const t = new Text(text, s);
      t.anchor.set(ax, ay);
      t.position.set(x, y);
      this.cornerLabelLayer.addChild(t);
    };

    // 四个顶角
    mk(`上 (0, 0)`, corners.top.x, corners.top.y - 6, 0.5, 1);
    mk(`右 (${map.width}, 0)`, corners.right.x + 6, corners.right.y, 0, 0.5);
    mk(`左 (0, ${map.height})`, corners.left.x - 6, corners.left.y, 1, 0.5);
    mk(`下 (${map.width}, ${map.height})`, corners.bottom.x, corners.bottom.y + 6, 0.5, 0);

    // 四条边的中点（顶点坐标系下）
    const halfW = map.width / 2;
    const halfH = map.height / 2;
    const fmt = (v: number) => (Number.isInteger(v) ? `${v}` : v.toFixed(1));
    // 上边中点：顶点 (W/2, 0) → 位于 top↗right 边的中点
    const mTR = vertexToWorld({ x: halfW, y: 0 }, map);
    // 右边中点：顶点 (W, H/2) → 位于 right↘bottom 边的中点
    const mRB = vertexToWorld({ x: map.width, y: halfH }, map);
    // 下边中点：顶点 (W/2, H)
    const mBL = vertexToWorld({ x: halfW, y: map.height }, map);
    // 左边中点：顶点 (0, H/2)
    const mLT = vertexToWorld({ x: 0, y: halfH }, map);

    // 上-右 边中点（label 放在外侧偏上）
    mk(`(${fmt(halfW)}, 0)`, mTR.x + 6, mTR.y - 6, 0, 1, midStyle);
    // 右-下 边中点（外侧偏右下）
    mk(`(${map.width}, ${fmt(halfH)})`, mRB.x + 6, mRB.y + 4, 0, 0.5, midStyle);
    // 下-左 边中点（外侧偏下）
    mk(`(${fmt(halfW)}, ${map.height})`, mBL.x - 6, mBL.y + 6, 1, 0, midStyle);
    // 左-上 边中点（外侧偏左上）
    mk(`(0, ${fmt(halfH)})`, mLT.x - 6, mLT.y - 6, 1, 1, midStyle);

    // 中心
    const center = vertexToWorld({ x: halfW, y: halfH }, map);
    mk(`中心 (${fmt(halfW)}, ${fmt(halfH)})`, center.x, center.y, 0.5, 0.5, centerStyle);
  }

  /* ============================================================
   * 绘制：参考轴线（视觉轴 / 格子轴）
   * ========================================================== */

  drawAxes() {
    const g = this.axesLayer;
    g.clear();
    const map = store.map;

    // --- 视觉轴（蓝色虚线）---
    if (store.showVisualAxes) {
      const center = vertexToWorld({ x: map.width / 2, y: map.height / 2 }, map);
      const bounds = mapBounds(map);

      // 水平线（屏幕X方向）：通过地图中心，从地图左边界到右边界
      g.lineStyle({ width: 1.5, color: 0x4da6ff, alpha: 0.8 });
      g.moveTo(bounds.minX, center.y);
      g.lineTo(bounds.maxX, center.y);

      // 竖直线（屏幕Y方向）：通过地图中心，从地图上边界到下边界
      g.lineStyle({ width: 1.5, color: 0x4da6ff, alpha: 0.8 });
      g.moveTo(center.x, bounds.minY);
      g.lineTo(center.x, bounds.maxY);

      // 视觉轴标签
      const labelStyle = new TextStyle({
        fill: '#4da6ff',
        fontSize: 12,
        fontWeight: 'bold',
        stroke: '#000000',
        strokeThickness: 2,
      });
      const hLabel = new Text('视Y', labelStyle);
      hLabel.anchor.set(0, 0.5);
      hLabel.position.set(center.x + 6, bounds.minY + 10);
      this.axesLayer.addChild(hLabel);
      const vLabel = new Text('视X', labelStyle);
      vLabel.anchor.set(0.5, 0);
      vLabel.position.set(bounds.minX + 20, center.y + 4);
      this.axesLayer.addChild(vLabel);
    }

    // --- 格子轴（橙色虚线）---
    if (store.showGridAxes) {
      const origin = vertexToWorld({ x: 0, y: 0 }, map);
      const xEnd = vertexToWorld({ x: map.width, y: 0 }, map);
      const yEnd = vertexToWorld({ x: 0, y: map.height }, map);

      // X轴（格坐标 x 方向，y=0）：从原点(0,0)到(W,0)
      g.lineStyle({ width: 1.5, color: 0xff9a3c, alpha: 0.8 });
      g.moveTo(origin.x, origin.y);
      g.lineTo(xEnd.x, xEnd.y);

      // Y轴（格坐标 y 方向，x=0）：从原点(0,0)到(0,H)
      g.lineStyle({ width: 1.5, color: 0xff9a3c, alpha: 0.8 });
      g.moveTo(origin.x, origin.y);
      g.lineTo(yEnd.x, yEnd.y);

      // 格子轴标签
      const labelStyle = new TextStyle({
        fill: '#ff9a3c',
        fontSize: 12,
        fontWeight: 'bold',
        stroke: '#000000',
        strokeThickness: 2,
      });
      const xLabel = new Text('格X', labelStyle);
      xLabel.anchor.set(0, 1);
      xLabel.position.set(xEnd.x + 8, xEnd.y - 4);
      this.axesLayer.addChild(xLabel);
      const yLabel = new Text('格Y', labelStyle);
      yLabel.anchor.set(1, 0);
      yLabel.position.set(yEnd.x - 8, yEnd.y + 4);
      this.axesLayer.addChild(yLabel);
    }
  }

  /* ============================================================
   * 绘制：参考背景图
   * ========================================================== */

  drawBgImage() {
    const bg = store.bgImage;
    this.bgImageContainer.removeChildren();
    if (this.bgSprite) {
      this.bgSprite.destroy();
      this.bgSprite = null;
    }
    if (this.bgTexture) {
      this.bgTexture.destroy(true);
      this.bgTexture = null;
    }
    if (!bg.url || !bg.visible) return;

    // 从 dataURL 创建纹理
    const img = new Image();
    img.onload = () => {
      this.bgTexture = Texture.from(img);
      this.bgSprite = new Sprite(this.bgTexture);
      this.bgSprite.alpha = bg.opacity;

      // 定位：相对 map 地图中心的偏移 + 图片自身缩放
      const mapW = store.map.width;
      const mapH = store.map.height;
      const centerWorld = vertexToWorld({ x: mapW / 2, y: mapH / 2 }, store.map);

      // 计算图片需要缩放到地图等大（以宽为准）
      const mapBoundsW = mapW * store.map.tileWidth / 2 + mapH * store.map.tileWidth / 2;
      const mapBoundsH = mapW * store.map.tileHeight / 2 + mapH * store.map.tileHeight / 2;
      const fitScale = Math.min(mapBoundsW / img.width, mapBoundsH / img.height) * bg.scale;
      this.bgSprite.scale.set(fitScale);

      // 图片中心对齐地图中心 + 偏移
      this.bgSprite.anchor.set(0.5);
      this.bgSprite.position.set(
        centerWorld.x + bg.offsetX,
        centerWorld.y + bg.offsetY,
      );

      this.bgImageContainer.addChild(this.bgSprite);
    };
    img.onerror = () => {
      console.warn('[PixiStage] bgImage load failed');
    };
    img.src = bg.url;
  }

  /* ============================================================
   * 绘制：建筑
   * ========================================================== */

  drawBuildings() {
    this.buildingLayer.removeChildren();
    for (const b of store.buildings) {
      if (b.visible === false) continue;
      const node = new Container();
      const g = new Graphics();
      // 显示始终以建筑左上角顶点为绘制原点
      const displayOx = b.width >= 3 ? b.x - 1 : (b.width === 2 ? b.x - 1 : b.x);
      const displayOy = b.height >= 3 ? b.y - 1 : (b.height === 2 ? b.y - 1 : b.y);
      this.drawTileRect(g, displayOx, displayOy, b.width, b.height, b.color, 0.9);
      node.addChild(g);

      const center = tileToWorld(
        { x: displayOx + b.width / 2 - 0.5, y: displayOy + b.height / 2 - 0.5 },
        store.map,
      );
      const label = new Text(b.name, {
        fill: b.textColor || '#ffffff',
        fontSize: 14,
        fontWeight: 'bold',
        stroke: '#000000',
        strokeThickness: 2,
        align: 'center',
      });
      label.anchor.set(0.5);
      label.position.set(center.x, center.y);
      node.addChild(label);

      this.buildingLayer.addChild(node);
    }
  }

  /* ============================================================
   * 绘制：区域
   * ========================================================== */

  drawRegions() {
    this.regionLayer.removeChildren();
    for (const r of store.regions) {
      const layer = store.layers.find((l) => l.layerId === r.layerId);
      if (!layer || !layer.visible) continue;
      if (r.visible === false) continue;
      const color = parseColor(r.color ?? layer.color);
      const alpha = r.opacity ?? layer.opacity;

      const g = new Graphics();
      if (r.kind === 'rect') {
        this.drawTileRect(g, r.minX, r.minY, r.maxX - r.minX, r.maxY - r.minY, '#' + color.toString(16).padStart(6, '0'), alpha);
      } else if (r.kind === 'polygon') {
        this.drawTilePolygon(g, r.points, color, alpha);
      } else {
        // tiles
        for (const t of r.tiles) {
          this.drawTileRect(g, t.x, t.y, 1, 1, '#' + color.toString(16).padStart(6, '0'), alpha);
        }
      }

      this.regionLayer.addChild(g);

      // 名称标签
      const labelPos = this.regionLabelPos(r);
      if (labelPos) {
        const label = new Text(r.name, {
          fill: '#000000',
          fontSize: 12,
          fontWeight: 'bold',
          stroke: '#ffffff',
          strokeThickness: 3,
        });
        label.anchor.set(0.5);
        label.position.set(labelPos.x, labelPos.y);
        this.regionLayer.addChild(label);
      }
    }
  }

  private regionLabelPos(r: Region): { x: number; y: number } | null {
    if (r.kind === 'rect') {
      const cx = (r.minX + r.maxX) / 2;
      const cy = (r.minY + r.maxY) / 2;
      return vertexToWorld({ x: cx, y: cy }, store.map);
    }
    if (r.kind === 'polygon' && r.points.length) {
      let sx = 0;
      let sy = 0;
      for (const p of r.points) {
        sx += p.x;
        sy += p.y;
      }
      return vertexToWorld(
        { x: sx / r.points.length, y: sy / r.points.length },
        store.map,
      );
    }
    if (r.kind === 'tiles' && r.tiles.length) {
      const t = r.tiles[0];
      return tileToWorld(t, store.map);
    }
    return null;
  }

  /* ============================================================
   * 绘制：点标记
   * ========================================================== */

  drawMarkers() {
    this.markerLayer.removeChildren();
    for (const m of store.markers) {
      const layer = store.layers.find((l) => l.layerId === m.layerId);
      if (!layer || !layer.visible) continue;
      if (m.visible === false) continue;
      const g = new Graphics();
      this.drawTileRect(g, m.x, m.y, 1, 1, m.color, 0.9);
      this.markerLayer.addChild(g);

      const center = tileToWorld({ x: m.x, y: m.y }, store.map);
      const label = new Text(m.name, {
        fill: '#ffffff',
        fontSize: 12,
        fontWeight: 'bold',
        stroke: '#000000',
        strokeThickness: 2,
      });
      label.anchor.set(0.5);
      label.position.set(center.x, center.y);
      this.markerLayer.addChild(label);
    }
  }

  /* ============================================================
   * 绘制：选中框
   * ========================================================== */

  drawSelection() {
    const g = this.selectionLayer;
    g.clear();

    // 1) 多选区域：橙色描边
    if (store.multiSelectedRegionIds.length >= 2) {
      g.lineStyle({ width: 2.5, color: 0xff9a3c, alpha: 1 });
      for (const rid of store.multiSelectedRegionIds) {
        const r = store.regions.find((x) => x.regionId === rid);
        if (!r) continue;
        if (r.kind === 'rect')
          this.strokeTileRect(g, r.minX, r.minY, r.maxX - r.minX, r.maxY - r.minY);
        else if (r.kind === 'polygon') this.strokePolygon(g, r.points);
        else for (const t of r.tiles) this.strokeTileRect(g, t.x, t.y, 1, 1);
      }
    }

    // 2) 单选对象：黄色描边
    const { type, id } = store.selection;
    if (!id) return;
    g.lineStyle({ width: 3, color: 0xffff00, alpha: 1 });
    if (type === 'building') {
      const b = store.buildings.find((x) => x.uid === id);
      if (b) {
        const sox = b.width >= 3 ? b.x - 1 : (b.width === 2 ? b.x - 1 : b.x);
        const soy = b.height >= 3 ? b.y - 1 : (b.height === 2 ? b.y - 1 : b.y);
        this.strokeTileRect(g, sox, soy, b.width, b.height);
      }
    } else if (type === 'region') {
      const r = store.regions.find((x) => x.regionId === id);
      if (!r) return;
      if (r.kind === 'rect')
        this.strokeTileRect(g, r.minX, r.minY, r.maxX - r.minX, r.maxY - r.minY);
      else if (r.kind === 'polygon') this.strokePolygon(g, r.points);
      else for (const t of r.tiles) this.strokeTileRect(g, t.x, t.y, 1, 1);
    } else if (type === 'marker') {
      const m = store.markers.find((x) => x.markerId === id);
      if (m) this.strokeTileRect(g, m.x, m.y, 1, 1);
    }
  }

  /* ============================================================
   * 绘制：悬停 + 工具预览
   * ========================================================== */

  drawHover() {
    const g = this.hoverLayer;
    g.clear();
    if (!this.hoverTile) return;
    // 建筑放置工具下，hover 框由 drawToolPreview 用建筑尺寸绘制，
    // 这里不再画 1×1 黄框，避免视觉重叠。
    if (store.tool === 'placeBuilding') return;
    g.lineStyle({ width: 2, color: 0xffff66, alpha: 0.9 });
    this.strokeTileRect(g, this.hoverTile.x, this.hoverTile.y, 1, 1);
  }

  drawToolPreview() {
    const g = this.toolPreviewLayer;
    g.clear();

    // 建筑放置：按建筑实际占地大小高亮覆盖区域
    if (store.tool === 'placeBuilding' && this.hoverTile && store.activePresetId) {
      const preset = getPreset(store.activePresetId);
      if (preset) {
        const w = preset.width;
        const h = preset.height;
        // 建筑比地图还大：整张地图变红警告
        const tooBig = w > store.map.width || h > store.map.height;
        if (tooBig) {
          g.lineStyle({ width: 2, color: 0xff3030, alpha: 1 });
          g.beginFill(0xff3030, 0.15);
          this.fillVertexRect(g, 0, 0, store.map.width, store.map.height);
          g.endFill();
        } else {
          const origin = this.computeBuildingOrigin(
            this.hoverTile,
            w,
            h,
            store.buildingSnapMode,
          );
          // 贴边时 clamp（与实际落点一致）
          const ox = Math.max(0, Math.min(store.map.width - w, origin.x));
          const oy = Math.max(0, Math.min(store.map.height - h, origin.y));

          const color = parseColor(preset.color || '#4a90e2');
          // 半透明填充覆盖区域
          g.lineStyle({ width: 0, alpha: 0 });
          g.beginFill(color, 0.35);
          this.fillVertexRect(g, ox, oy, ox + w, oy + h);
          g.endFill();
          // 黄色描边
          g.lineStyle({ width: 2, color: 0xffff66, alpha: 1 });
          this.strokeTileRect(g, ox, oy, w, h);
        }
      }
    }

    if (store.tool === 'regionRect' && this.rectDragStart && this.rectDragEnd) {
      const x1 = Math.min(this.rectDragStart.x, this.rectDragEnd.x);
      const y1 = Math.min(this.rectDragStart.y, this.rectDragEnd.y);
      const x2 = Math.max(this.rectDragStart.x, this.rectDragEnd.x);
      const y2 = Math.max(this.rectDragStart.y, this.rectDragEnd.y);
      const layer = getActiveLayer();
      const color = parseColor(layer?.color || '#5cb85c');
      g.lineStyle({ width: 2, color: 0xffffff, alpha: 1 });
      g.beginFill(color, (layer?.opacity ?? 0.35) * 0.7);
      this.fillVertexRect(g, x1, y1, x2, y2);
      g.endFill();
    }

    if (store.tool === 'regionPolygon' && this.polyPoints.length) {
      const layer = getActiveLayer();
      const color = parseColor(layer?.color || '#5cb85c');
      const fillAlpha = (layer?.opacity ?? 0.35) * 0.5;

      // 判断是否会自相交（用于把牵引线染红）
      const hover = this.hoverVertex;
      const newEdgeBad =
        !!hover && wouldSelfIntersect(this.polyPoints, hover, false);
      const closingBad =
        this.polyPoints.length >= 3 &&
        wouldSelfIntersect(this.polyPoints, this.polyPoints[0], true);

      // 最近 500ms 内闭合失败：所有线条闪红
      const recentlyRejected =
        this._polyFinishRejected > 0 &&
        performance.now() - this._polyFinishRejected < 500;
      const showError = newEdgeBad || closingBad || recentlyRejected;

      // 预览路径顶点（包含 hoverVertex 作为"下一段会画到这里"的预览）
      const previewPts = [...this.polyPoints];
      if (hover && !newEdgeBad) previewPts.push(hover);
      const worldPts = previewPts.map((v) => vertexToWorld(v, store.map));

      // 1) 预览填充：当顶点+hover >= 3 时才填
      if (worldPts.length >= 3 && !newEdgeBad && !closingBad) {
        g.lineStyle({ width: 0, alpha: 0 });
        g.beginFill(color, fillAlpha);
        g.moveTo(worldPts[0].x, worldPts[0].y);
        for (let i = 1; i < worldPts.length; i++) {
          g.lineTo(worldPts[i].x, worldPts[i].y);
        }
        g.closePath();
        g.endFill();
      }

      // 2) 已确定的边：白色实线（不闭合到起点）；如果出错则染红
      if (this.polyPoints.length >= 2) {
        const confirmedPts = this.polyPoints.map((v) => vertexToWorld(v, store.map));
        g.lineStyle({ width: 2, color: showError ? 0xff5555 : 0xffffff, alpha: 1 });
        g.moveTo(confirmedPts[0].x, confirmedPts[0].y);
        for (let i = 1; i < confirmedPts.length; i++) {
          g.lineTo(confirmedPts[i].x, confirmedPts[i].y);
        }
      }

      // 3) 牵引线
      if (hover) {
        const lastV = this.polyPoints[this.polyPoints.length - 1];
        const lastP = vertexToWorld(lastV, store.map);
        const hoverP = vertexToWorld(hover, store.map);
        if (newEdgeBad) {
          // 自相交：粗红线 + 禁止图标提示
          g.lineStyle({ width: 2.5, color: 0xff3030, alpha: 1 });
        } else {
          g.lineStyle({ width: 1.5, color: 0xffff66, alpha: 0.95 });
        }
        g.moveTo(lastP.x, lastP.y);
        g.lineTo(hoverP.x, hoverP.y);

        if (newEdgeBad) {
          // 红色禁止 X
          const cxp = (lastP.x + hoverP.x) / 2;
          const cyp = (lastP.y + hoverP.y) / 2;
          g.lineStyle({ width: 3, color: 0xff3030, alpha: 1 });
          g.moveTo(cxp - 6, cyp - 6);
          g.lineTo(cxp + 6, cyp + 6);
          g.moveTo(cxp + 6, cyp - 6);
          g.lineTo(cxp - 6, cyp + 6);
        } else if (this.polyPoints.length >= 2) {
          // 闭合提示线：鼠标 → 起点
          const firstP = vertexToWorld(this.polyPoints[0], store.map);
          g.lineStyle({
            width: 1,
            color: closingBad ? 0xff5555 : 0xffff66,
            alpha: closingBad ? 0.7 : 0.35,
          });
          g.moveTo(hoverP.x, hoverP.y);
          g.lineTo(firstP.x, firstP.y);
        }
      }

      // 4) 已确定的顶点：白色小方块
      for (const v of this.polyPoints) {
        const p = vertexToWorld(v, store.map);
        g.lineStyle({ width: 1, color: 0x000000, alpha: 1 });
        g.beginFill(0xffffff, 1);
        g.drawRect(p.x - 3, p.y - 3, 6, 6);
        g.endFill();
      }

      // 5) 起点：能闭合时橙色，闭合自相交时红色
      const first = vertexToWorld(this.polyPoints[0], store.map);
      g.lineStyle({ width: 1.5, color: 0x000000, alpha: 1 });
      g.beginFill(closingBad ? 0xff3030 : 0xff9a3c, 1);
      g.drawCircle(first.x, first.y, 5);
      g.endFill();
    }
  }

  /* ============================================================
   * 几何辅助
   * ========================================================== */

  /** 按 tile 范围画填充菱形矩形 */
  private drawTileRect(
    g: Graphics,
    ox: number,
    oy: number,
    w: number,
    h: number,
    colorHex: string,
    alpha: number,
    onlyStroke = false,
  ) {
    const c = parseColor(colorHex);
    const p0 = vertexToWorld({ x: ox, y: oy }, store.map);
    const p1 = vertexToWorld({ x: ox + w, y: oy }, store.map);
    const p2 = vertexToWorld({ x: ox + w, y: oy + h }, store.map);
    const p3 = vertexToWorld({ x: ox, y: oy + h }, store.map);

    if (!onlyStroke) {
      g.beginFill(c, alpha);
      g.moveTo(p0.x, p0.y);
      g.lineTo(p1.x, p1.y);
      g.lineTo(p2.x, p2.y);
      g.lineTo(p3.x, p3.y);
      g.closePath();
      g.endFill();
    }

    g.lineStyle({ width: 1.5, color: 0x000000, alpha: 0.7 });
    g.moveTo(p0.x, p0.y);
    g.lineTo(p1.x, p1.y);
    g.lineTo(p2.x, p2.y);
    g.lineTo(p3.x, p3.y);
    g.closePath();
  }

  private strokeTileRect(g: Graphics, ox: number, oy: number, w: number, h: number) {
    const p0 = vertexToWorld({ x: ox, y: oy }, store.map);
    const p1 = vertexToWorld({ x: ox + w, y: oy }, store.map);
    const p2 = vertexToWorld({ x: ox + w, y: oy + h }, store.map);
    const p3 = vertexToWorld({ x: ox, y: oy + h }, store.map);
    g.moveTo(p0.x, p0.y);
    g.lineTo(p1.x, p1.y);
    g.lineTo(p2.x, p2.y);
    g.lineTo(p3.x, p3.y);
    g.closePath();
  }

  private fillVertexRect(
    g: Graphics,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
  ) {
    const p0 = vertexToWorld({ x: x1, y: y1 }, store.map);
    const p1 = vertexToWorld({ x: x2, y: y1 }, store.map);
    const p2 = vertexToWorld({ x: x2, y: y2 }, store.map);
    const p3 = vertexToWorld({ x: x1, y: y2 }, store.map);
    g.moveTo(p0.x, p0.y);
    g.lineTo(p1.x, p1.y);
    g.lineTo(p2.x, p2.y);
    g.lineTo(p3.x, p3.y);
    g.closePath();
  }

  private drawTilePolygon(
    g: Graphics,
    points: GridPos[],
    color: number,
    alpha: number,
  ) {
    if (points.length < 2) return;
    g.beginFill(color, alpha);
    g.lineStyle({ width: 2, color: 0x000000, alpha: 0.7 });
    const first = vertexToWorld(points[0], store.map);
    g.moveTo(first.x, first.y);
    for (let i = 1; i < points.length; i++) {
      const p = vertexToWorld(points[i], store.map);
      g.lineTo(p.x, p.y);
    }
    g.closePath();
    g.endFill();
  }

  private strokePolygon(g: Graphics, points: GridPos[]) {
    if (points.length < 2) return;
    const first = vertexToWorld(points[0], store.map);
    g.moveTo(first.x, first.y);
    for (let i = 1; i < points.length; i++) {
      const p = vertexToWorld(points[i], store.map);
      g.lineTo(p.x, p.y);
    }
    g.closePath();
  }
}

function pointInPolygon(x: number, y: number, pts: GridPos[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x;
    const yi = pts[i].y;
    const xj = pts[j].x;
    const yj = pts[j].y;
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function parseColor(s: string): number {
  const m = s.trim().replace('#', '');
  return parseInt(m.length === 3
    ? m.split('').map((c) => c + c).join('')
    : m, 16);
}
