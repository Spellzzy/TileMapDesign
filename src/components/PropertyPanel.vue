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
          <li>M - 点标记</li>
          <li>Del - 删除选中</li>
          <li>Esc - 取消</li>
          <li>Ctrl+Z - 撤销</li>
          <li>Ctrl+Y / Ctrl+Shift+Z - 重做</li>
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
      <button class="btn danger" @click="onDel">删除</button>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount } from 'vue';
import {
  store,
  getSelected,
  deleteBuilding,
  deleteRegion,
  deleteMarker,
  clearSelection,
  setTool,
} from '@/store';
import { undo, redo } from '@/editor/history';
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
</style>
