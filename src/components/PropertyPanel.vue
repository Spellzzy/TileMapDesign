<template>
  <div class="panel">
    <div class="section-title">属性</div>
    <template v-if="!sel.obj">
      <div class="empty">未选中任何对象</div>
      <div class="hint">
        快捷键：
        <ul>
          <li>S - 选择</li>
          <li>B - 建筑</li>
          <li>R - 逻辑矩形</li>
          <li>Q - 框选（屏幕矩形）</li>
          <li>P - 多边形（绘制中 Ctrl+Z 撤回顶点 / 右键或 Enter 完成）</li>
          <li>T - 刷子</li>
          <li>E - 橡皮</li>
          <li>M - 点标记</li>
          <li>Del - 删除选中</li>
          <li>Esc - 取消</li>
          <li>Ctrl+Z - 撤销</li>
          <li>Ctrl+Y / Ctrl+Shift+Z - 重做</li>
          <li>F - 视口聚焦选中对象</li>
          <li>↑↓←→ - 选中区域时微调 1 格</li>
          <li>Ctrl+点击 - 多选 / 取消区域</li>
        </ul>
      </div>
    </template>

    <!-- 建筑 -->
    <template v-else-if="sel.type === 'building'">
      <div class="row">
        <label>名称</label>
        <input v-model="building.name" />
      </div>
      <div class="row">
        <label>配置 ID</label>
        <input type="number" v-model.number="building.configId" />
      </div>
      <div class="row two">
        <div>
          <label>格 X</label>
          <input type="number" v-model.number="building.x" />
        </div>
        <div>
          <label>格 Y</label>
          <input type="number" v-model.number="building.y" />
        </div>
      </div>
      <div class="row two">
        <div>
          <label>宽（格）</label>
          <input type="number" min="1" v-model.number="building.width" />
        </div>
        <div>
          <label>高（格）</label>
          <input type="number" min="1" v-model.number="building.height" />
        </div>
      </div>
      <div class="row">
        <label>颜色</label>
        <input type="color" v-model="building.color" />
      </div>
      <div class="row">
        <label>资源路径</label>
        <input v-model="building.res" placeholder="可选" />
      </div>
      <div class="row">
        <label>变换</label>
        <div class="transform-row">
          <button class="btn small" title="复制建筑" @click="onCopyBuilding">📋 复制</button>
          <button class="btn small" title="视觉水平翻转（对角 x↔y，宽高互换）" @click="onFlipBuildingDiag">↔ 视觉水平</button>
          <button class="btn small" title="视觉竖直翻转（屏幕上下镜像，宽高互换）" @click="onFlipBuildingVisualVert">↕ 视觉竖直</button>
          <button class="btn small" title="格轴水平翻转（格 X 轴）" @click="onFlipBuildingHoriz">⌥ 格轴X</button>
          <button class="btn small" title="格轴垂直翻转（格 Y 轴）" @click="onFlipBuildingVert">⌥ 格轴Y</button>
        </div>
      </div>
      <button class="btn danger" @click="onDel">删除</button>
    </template>

    <!-- 区域 -->
    <template v-else-if="sel.type === 'region'">
      <div class="row">
        <label>名称</label>
        <input v-model="region.name" />
      </div>
      <div class="row">
        <label>所属图层</label>
        <select v-model="region.layerId">
          <option v-for="l in store.layers" :key="l.layerId" :value="l.layerId">{{ l.name }}</option>
        </select>
      </div>
      <div class="row">
        <label>覆盖颜色（留空继承图层）</label>
        <input type="color" :value="region.color || layerColor" @input="onRegionColor" />
        <button class="btn small" @click="region.color = undefined">清除</button>
      </div>
      <div class="row" v-if="region.kind === 'rect'">
        <label>矩形（{{ region.minX }},{{ region.minY }}) ~ ({{ region.maxX }},{{ region.maxY }})</label>
      </div>
      <div class="row" v-if="region.kind === 'polygon'">
        <label>多边形顶点 {{ region.points?.length }} 个</label>
      </div>
      <div class="row" v-if="region.kind === 'tiles'">
        <label>覆盖格子 {{ region.tiles?.length }} 个</label>
      </div>
      <div class="row">
        <label>偏移</label>
        <div class="nudge-row">
          <button class="btn nudge" title="上移 1 格" @click="nudgeRegion(0, -1)">↑</button>
          <button class="btn nudge" title="左移 1 格" @click="nudgeRegion(-1, 0)">←</button>
          <button class="btn nudge" title="下移 1 格" @click="nudgeRegion(0, 1)">↓</button>
          <button class="btn nudge" title="右移 1 格" @click="nudgeRegion(1, 0)">→</button>
        </div>
      </div>
      <div class="row">
        <label>变换</label>
        <div class="transform-row">
          <select v-model="copyTargetLayerId" class="layer-sel" title="复制目标图层">
            <option v-for="l in store.layers" :key="l.layerId" :value="l.layerId">{{ l.name }}</option>
          </select>
          <button class="btn small" title="复制到所选图层" @click="onCopyRegion">📋 复制</button>
          <button class="btn small" title="视觉水平翻转（屏幕左右镜像 = x↔y）" @click="onFlipDiag">↔ 视觉水平</button>
          <button class="btn small" title="视觉竖直翻转（屏幕上下镜像）" @click="onFlipVisualVert">↕ 视觉竖直</button>
          <button class="btn small" title="格轴水平翻转（格 X 轴镜像）" @click="onFlipHoriz">⌥ 格轴X</button>
          <button class="btn small" title="格轴垂直翻转（格 Y 轴镜像）" @click="onFlipVert">⌥ 格轴Y</button>
        </div>
      </div>
      <button class="btn danger" @click="onDel">删除</button>
    </template>

    <!-- 点标记 -->
    <template v-else-if="sel.type === 'marker'">
      <div class="row">
        <label>名称</label>
        <input v-model="marker.name" />
      </div>
      <div class="row">
        <label>所属图层</label>
        <select v-model="marker.layerId">
          <option v-for="l in store.layers" :key="l.layerId" :value="l.layerId">{{ l.name }}</option>
        </select>
      </div>
      <div class="row two">
        <div>
          <label>格 X</label>
          <input type="number" v-model.number="marker.x" />
        </div>
        <div>
          <label>格 Y</label>
          <input type="number" v-model.number="marker.y" />
        </div>
      </div>
      <div class="row">
        <label>颜色</label>
        <input type="color" v-model="marker.color" />
      </div>
      <div class="row">
        <label>tag（导出附带）</label>
        <input v-model="marker.tag" />
      </div>
      <button class="btn" title="将此标记转为 tiles 区域（转换后可多选合并）" @click="onConvertMarker">🔄 转为区域</button>
      <button class="btn danger" @click="onDel">删除</button>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue';
import {
  store,
  getSelected,
  deleteBuilding,
  deleteRegion,
  deleteMarker,
  flipBuildingHoriz,
  flipBuildingVert,
  flipBuildingDiag,
  flipBuildingVisualVert,
  copyBuilding,
  moveRegion,
  copyRegion,
  convertMarkerToRegion,
  flipRegionHoriz,
  flipRegionVert,
  flipRegionDiag,
  flipRegionVisualVert,
  clearSelection,
  setTool,
  focusFn,
} from '@/store';
import { undo, redo } from '@/editor/history';
import { tileToWorld, vertexToWorld } from '@/editor/coordinate';
import type {
  BuildingInstance,
  MarkerInstance,
  Region,
} from '@/types';

const sel = computed(() => getSelected());

const building = computed(() => sel.value.obj as BuildingInstance);
const region = computed(() => sel.value.obj as Region);
const marker = computed(() => sel.value.obj as MarkerInstance);

const layerColor = computed(() => {
  const r = region.value;
  if (!r) return '#5cb85c';
  return store.layers.find((l) => l.layerId === r.layerId)?.color || '#5cb85c';
});

function onRegionColor(e: Event) {
  const v = (e.target as HTMLInputElement).value;
  (region.value as any).color = v;
}

function onFlipBuildingHoriz() {
  const id = store.selection.id;
  if (!id || store.selection.type !== 'building') return;
  flipBuildingHoriz(id);
}

function onFlipBuildingVert() {
  const id = store.selection.id;
  if (!id || store.selection.type !== 'building') return;
  flipBuildingVert(id);
}

function onFlipBuildingDiag() {
  const id = store.selection.id;
  if (!id || store.selection.type !== 'building') return;
  flipBuildingDiag(id);
}

function onFlipBuildingVisualVert() {
  const id = store.selection.id;
  if (!id || store.selection.type !== 'building') return;
  flipBuildingVisualVert(id);
}

function onCopyBuilding() {
  const id = store.selection.id;
  if (!id || store.selection.type !== 'building') return;
  copyBuilding(id);
}

/** 复制目标图层：默认跟随区域所属图层，切换后保持用户选择 */
const copyTargetLayerId = ref(store.activeLayerId);
watch(
  () => [store.selection.type, store.selection.id],
  () => {
    if (store.selection.type === 'region') {
      const r = store.regions.find((x) => x.regionId === store.selection.id);
      copyTargetLayerId.value = r?.layerId ?? store.activeLayerId;
    }
  },
);

function nudgeRegion(dx: number, dy: number) {
  const id = store.selection.id;
  if (!id || store.selection.type !== 'region') return;
  moveRegion(id, dx, dy);
}

function onCopyRegion() {
  const id = store.selection.id;
  if (!id || store.selection.type !== 'region') return;
  copyRegion(id, copyTargetLayerId.value);
}

function onFlipHoriz() {
  const id = store.selection.id;
  if (!id || store.selection.type !== 'region') return;
  flipRegionHoriz(id);
}

function onFlipVert() {
  const id = store.selection.id;
  if (!id || store.selection.type !== 'region') return;
  flipRegionVert(id);
}

function onFlipDiag() {
  const id = store.selection.id;
  if (!id || store.selection.type !== 'region') return;
  flipRegionDiag(id);
}

function onFlipVisualVert() {
  const id = store.selection.id;
  if (!id || store.selection.type !== 'region') return;
  flipRegionVisualVert(id);
}

function onConvertMarker() {
  const id = store.selection.id;
  if (!id || store.selection.type !== 'marker') return;
  convertMarkerToRegion(id);
}

function onDel() {
  const { type, id } = store.selection;
  if (!id) return;
  if (type === 'building') deleteBuilding(id);
  else if (type === 'region') deleteRegion(id);
  else if (type === 'marker') deleteMarker(id);
  clearSelection();
}

// 全局快捷键
function onKey(e: KeyboardEvent) {
  // Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z：撤销 / 重做（输入框内也允许）
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && (e.code === 'KeyZ' || e.key === 'z' || e.key === 'Z')) {
    if (e.shiftKey) {
      if (redo()) e.preventDefault();
    } else {
      if (undo()) e.preventDefault();
    }
    return;
  }
  if (ctrl && (e.code === 'KeyY' || e.key === 'y' || e.key === 'Y')) {
    if (redo()) e.preventDefault();
    return;
  }

  // 工具切换：输入框内不响应
  const tag = (e.target as HTMLElement)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

  // 选中区域时：方向键微调 1 格
  if (store.selection.type === 'region' && store.selection.id) {
    if (e.code === 'ArrowUp')    { e.preventDefault(); moveRegion(store.selection.id, 0, -1); return; }
    if (e.code === 'ArrowDown')  { e.preventDefault(); moveRegion(store.selection.id, 0, 1); return; }
    if (e.code === 'ArrowLeft')  { e.preventDefault(); moveRegion(store.selection.id, -1, 0); return; }
    if (e.code === 'ArrowRight') { e.preventDefault(); moveRegion(store.selection.id, 1, 0); return; }
  }

  // F 键：视口聚焦选中对象
  if (e.code === 'KeyF' && store.selection.id && focusFn) {
    e.preventDefault();
    const { type, id } = store.selection;
    let wx = 0, wy = 0;
    const map = store.map;
    if (type === 'building') {
      const b = store.buildings.find((x) => x.uid === id);
      if (b) {
        const p = tileToWorld({ x: b.x + b.width / 2 - 0.5, y: b.y + b.height / 2 - 0.5 }, map);
        wx = p.x; wy = p.y;
      }
    } else if (type === 'region') {
      const r = store.regions.find((x) => x.regionId === id);
      if (r) {
        if (r.kind === 'rect') {
          const p = vertexToWorld({ x: (r.minX + r.maxX) / 2, y: (r.minY + r.maxY) / 2 }, map);
          wx = p.x; wy = p.y;
        } else if (r.kind === 'polygon' && r.points.length) {
          let sx = 0, sy = 0;
          for (const pt of r.points) { sx += pt.x; sy += pt.y; }
          const p = vertexToWorld({ x: sx / r.points.length, y: sy / r.points.length }, map);
          wx = p.x; wy = p.y;
        } else if (r.kind === 'tiles' && r.tiles.length) {
          const t = r.tiles[0];
          const p = tileToWorld(t, map);
          wx = p.x; wy = p.y;
        }
      }
    } else if (type === 'marker') {
      const m = store.markers.find((x) => x.markerId === id);
      if (m) {
        const p = tileToWorld({ x: m.x, y: m.y }, map);
        wx = p.x; wy = p.y;
      }
    }
    if (wx !== 0 || wy !== 0) focusFn(wx, wy);
    return;
  }

  if (e.code === 'KeyS') setTool('select');
  else if (e.code === 'KeyB') setTool('placeBuilding');
  else if (e.code === 'KeyR') setTool('regionRect');
  else if (e.code === 'KeyQ') setTool('regionMarquee');
  else if (e.code === 'KeyP') setTool('regionPolygon');
  else if (e.code === 'KeyT') setTool('regionTiles');
  else if (e.code === 'KeyE') setTool('eraseTiles');
  else if (e.code === 'KeyM') setTool('marker');
}

onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<style scoped>
.panel {
  padding: 10px;
}
.section-title {
  font-size: 11px;
  color: #888;
  margin-bottom: 8px;
}
.empty {
  color: #888;
  font-size: 12px;
  margin-bottom: 12px;
}
.hint {
  font-size: 11px;
  color: #777;
}
.hint ul {
  list-style: none;
  padding: 0;
  margin: 6px 0 0 0;
}
.hint li {
  padding: 2px 0;
}
.row {
  margin-bottom: 8px;
}
.row label {
  display: block;
  font-size: 11px;
  color: #aaa;
  margin-bottom: 3px;
}
.row input,
.row select {
  width: 100%;
  padding: 4px 6px;
  background: #2a2a2a;
  border: 1px solid #444;
  border-radius: 3px;
}
.row.two {
  display: flex;
  gap: 8px;
}
.row.two > div {
  flex: 1;
}
.btn {
  padding: 6px 10px;
  background: #3a3a3a;
  border: 1px solid #444;
  border-radius: 3px;
  margin-top: 8px;
}
.btn.small {
  padding: 2px 8px;
  font-size: 11px;
  margin-left: 6px;
  margin-top: 0;
}
.btn:hover {
  background: #4a4a4a;
}
.btn.danger {
  background: #7a2a2a;
  border-color: #7a2a2a;
  width: 100%;
}
.btn.danger:hover {
  background: #9a3a3a;
}
.nudge-row {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 4px;
}
.btn.nudge {
  padding: 4px 0;
  font-size: 14px;
  min-width: 0;
  margin-top: 0;
  cursor: pointer;
  background: #333;
  border: 1px solid #555;
  border-radius: 3px;
  color: #ccc;
  text-align: center;
}
.btn.nudge:hover {
  background: #2d6cdf;
  color: #fff;
}
.transform-row {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.transform-row .layer-sel {
  flex: 0 0 100%;
  padding: 3px 4px;
  font-size: 11px;
  background: #2a2a2a;
  border: 1px solid #444;
  border-radius: 3px;
  color: #ccc;
}
.transform-row .btn.small {
  flex: 1;
  min-width: 0;
  padding: 4px 2px;
  font-size: 11px;
  margin-top: 0;
}
</style>
