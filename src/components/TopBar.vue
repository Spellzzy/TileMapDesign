<template>
  <div class="topbar">
    <div class="title">地图设计器</div>
    <div class="group">
      <label>地图宽</label>
      <input type="number" min="1" max="500" v-model.number="w" @change="apply" />
      <label>地图高</label>
      <input type="number" min="1" max="500" v-model.number="h" @change="apply" />
      <label>瓦片宽</label>
      <input type="number" min="8" max="256" v-model.number="tw" @change="applyTile" />
      <label>瓦片高</label>
      <input type="number" min="4" max="128" v-model.number="th" @change="applyTile" />
    </div>
    <div class="group">
      <label><input type="checkbox" v-model="store.showGrid" /> 网格</label>
      <label><input type="checkbox" v-model="store.showCornerLabels" /> 四角标</label>
      <label><input type="checkbox" v-model="store.showVisualAxes" /> 视觉轴</label>
      <label><input type="checkbox" v-model="store.showGridAxes" /> 格子轴</label>
      <label class="bg-label">
        <input type="checkbox" v-model="store.bgImage.visible" :disabled="!store.bgImage.url" /> 参考图
      </label>
      <button class="btn tiny" @click="triggerBgInput" title="导入参考背景图">📂</button>
      <button v-if="store.bgImage.url" class="btn tiny" @click="removeBg" title="移除参考图">✕</button>
      <input ref="bgInput" type="file" accept="image/*" style="display:none" @change="onBgFile" />
      <template v-if="store.bgImage.url && store.bgImage.visible">
        <input
          type="range"
          min="5" max="100"
          :value="Math.round(store.bgImage.opacity * 100)"
          class="bg-opacity"
          title="参考图透明度"
          @input="onBgOpacity"
        />
      </template>
    </div>
    <div class="spacer"></div>
    <div class="save-status" :title="saveTip">
      <span class="dot" :class="{ saving: saveStatus === 'saving', saved: saveStatus === 'saved' }"></span>
      {{ saveStatusText }}
    </div>
    <div class="group">
      <button class="btn" :disabled="!undoAvailable" @click="onUndo" title="撤销 (Ctrl+Z)">↶ 撤销</button>
      <button class="btn" :disabled="!redoAvailable" @click="onRedo" title="重做 (Ctrl+Y)">↷ 重做</button>
      <button class="btn" @click="onOpenExpand" title="在四周扩展地图边界，已有内容自动位移">⬚ 扩展边界</button>
      <button class="btn" @click="onNewProject" title="新建工程（会清空当前内容）">＋ 新建</button>
      <button class="btn" @click="onImport">导入</button>
      <button class="btn primary" @click="onExportJson">导出 JSON</button>
      <button class="btn primary" @click="onExportTmx">导出 TMX</button>
      <button class="btn primary" @click="onExportXml">导出 XML</button>
      <button class="btn primary" @click="onExportPng">导出 PNG</button>
    </div>
  </div>

  <!-- 扩展边界弹窗 -->
  <div v-if="expandOpen" class="modal-mask" @click.self="expandOpen = false">
    <div class="modal">
      <div class="modal-head">扩展地图边界</div>
      <div class="modal-body">
        <div class="expand-grid">
          <div class="expand-cell empty"></div>
          <div class="expand-cell">
            <label>上</label>
            <input type="number" min="-500" max="200" v-model.number="expandTop" />
          </div>
          <div class="expand-cell empty"></div>
          <div class="expand-cell">
            <label>左</label>
            <input type="number" min="-500" max="200" v-model.number="expandLeft" />
          </div>
          <div class="expand-cell center-label">地图<br/>{{ store.map.width }}×{{ store.map.height }}</div>
          <div class="expand-cell">
            <label>右</label>
            <input type="number" min="-500" max="200" v-model.number="expandRight" />
          </div>
          <div class="expand-cell empty"></div>
          <div class="expand-cell">
            <label>下</label>
            <input type="number" min="-500" max="200" v-model.number="expandBottom" />
          </div>
          <div class="expand-cell empty"></div>
        </div>
        <div class="expand-preview" v-if="previewSize">
          预览：{{ store.map.width }}×{{ store.map.height }} → {{ previewSize.w }}×{{ previewSize.h }}
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn" @click="expandOpen = false">取消</button>
        <button class="btn primary" @click="onExpand">确定扩展</button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, watch, computed, onMounted, onBeforeUnmount } from 'vue';
import { store, loadProject, newProject, expandMapBorders, pngExportFn } from '@/store';
import { downloadText, exportProjectJson } from '@/export/exportJson';
import { exportTmx } from '@/export/exportTmx';
import { exportXml } from '@/export/exportXml';
import { undo, redo, canUndo, canRedo } from '@/editor/history';
import { saveNow, clearLocal } from '@/editor/persistence';
import type { MapProject } from '@/types';

const w = ref(store.map.width);
const h = ref(store.map.height);
const tw = ref(store.map.tileWidth);
const th = ref(store.map.tileHeight);

// 扩展边界弹窗
const expandOpen = ref(false);
const expandTop = ref(0);
const expandRight = ref(0);
const expandBottom = ref(0);
const expandLeft = ref(0);
const previewSize = computed(() => {
  const t = expandTop.value, r = expandRight.value, b = expandBottom.value, l = expandLeft.value;
  const nw = Math.max(1, store.map.width + l + r);
  const nh = Math.max(1, store.map.height + t + b);
  if (nw === store.map.width && nh === store.map.height) return null;
  return { w: nw, h: nh };
});
function onOpenExpand() {
  expandTop.value = 0;
  expandRight.value = 0;
  expandBottom.value = 0;
  expandLeft.value = 0;
  expandOpen.value = true;
}
function onExpand() {
  expandMapBorders(expandTop.value, expandRight.value, expandBottom.value, expandLeft.value);
  expandOpen.value = false;
  w.value = store.map.width;
  h.value = store.map.height;
}

// 用 store 的某个会随每次操作变化的标志触发重算（这里偷懒：用 buildings/regions/markers 长度 + 内容序列化）
const undoAvailable = computed(() => {
  // 触发依赖
  void store.buildings.length;
  void store.regions.length;
  void store.markers.length;
  void store.layers.length;
  void store.map.width;
  void store.map.height;
  return canUndo();
});
const redoAvailable = computed(() => {
  void store.buildings.length;
  void store.regions.length;
  void store.markers.length;
  void store.layers.length;
  void store.map.width;
  void store.map.height;
  return canRedo();
});

function onUndo() {
  undo();
}
function onRedo() {
  redo();
}

/* ============================================================
 * 保存状态指示
 * ========================================================== */

type SaveStatus = 'idle' | 'saving' | 'saved';
const saveStatus = ref<SaveStatus>('idle');
const lastSavedAtRef = ref(0);
let savedHideTimer: number | null = null;

const saveStatusText = computed(() => {
  if (saveStatus.value === 'saving') return '保存中…';
  if (saveStatus.value === 'saved') return '已自动保存';
  if (lastSavedAtRef.value) return `上次保存 ${formatTime(lastSavedAtRef.value)}`;
  return '本地未保存';
});

const saveTip = computed(() => {
  if (lastSavedAtRef.value) {
    return `工程数据已自动持久化到浏览器 localStorage\n最近保存：${new Date(lastSavedAtRef.value).toLocaleString()}`;
  }
  return '工程数据将自动持久化到浏览器 localStorage';
});

function formatTime(ts: number) {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

// 监听 store 关键字段变化 → 显示"保存中"，下一个 tick 显示"已保存"
let saveDebounce: number | null = null;
watch(
  () => [store.map, store.buildings, store.layers, store.regions, store.markers, store.presets],
  () => {
    saveStatus.value = 'saving';
    if (saveDebounce !== null) window.clearTimeout(saveDebounce);
    saveDebounce = window.setTimeout(() => {
      saveDebounce = null;
      lastSavedAtRef.value = Date.now();
      saveStatus.value = 'saved';
      if (savedHideTimer !== null) window.clearTimeout(savedHideTimer);
      savedHideTimer = window.setTimeout(() => {
        saveStatus.value = 'idle';
        savedHideTimer = null;
      }, 1500);
    }, 600); // 比 persistence 内部 500ms 稍慢，确保它先写入
  },
  { deep: true },
);

onMounted(() => {
  // 初始如果 localStorage 已有数据，认为是"已保存"状态
  try {
    const raw = localStorage.getItem('mapdesigner_project_v1');
    if (raw) {
      const p = JSON.parse(raw);
      if (p?.savedAt) lastSavedAtRef.value = p.savedAt;
    }
  } catch {
    /* ignore */
  }
});

onBeforeUnmount(() => {
  if (saveDebounce !== null) window.clearTimeout(saveDebounce);
  if (savedHideTimer !== null) window.clearTimeout(savedHideTimer);
});

watch(
  () => [store.map.width, store.map.height, store.map.tileWidth, store.map.tileHeight],
  ([a, b, c, d]) => {
    w.value = a;
    h.value = b;
    tw.value = c;
    th.value = d;
  },
);

function apply() {
  store.map.width = Math.max(1, Math.min(500, Math.floor(w.value || 1)));
  store.map.height = Math.max(1, Math.min(500, Math.floor(h.value || 1)));
}
function applyTile() {
  store.map.tileWidth = Math.max(8, Math.min(256, Math.floor(tw.value || 64)));
  store.map.tileHeight = Math.max(4, Math.min(128, Math.floor(th.value || 32)));
}

function onExportJson() {
  const txt = exportProjectJson();
  downloadText('map_project.json', txt, 'application/json');
}

function onExportTmx() {
  const txt = exportTmx();
  downloadText('map.tmx', txt, 'application/xml');
}

function onExportXml() {
  const txt = exportXml();
  downloadText('map_data.xml', txt, 'application/xml');
}

async function onExportPng() {
  if (!pngExportFn) return;
  const blob = await pngExportFn();
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'map.png';
  a.click();
  URL.revokeObjectURL(url);
}

/* ---------- 参考背景图 ---------- */
const bgInput = ref<HTMLInputElement | null>(null);
function triggerBgInput() {
  bgInput.value?.click();
}
function onBgFile(e: Event) {
  const file = (e.target as HTMLInputElement)?.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    store.bgImage.url = reader.result as string;
    store.bgImage.visible = true;
    store.bgImage.opacity = 0.35;
    store.bgImage.offsetX = 0;
    store.bgImage.offsetY = 0;
    store.bgImage.scale = 1;
  };
  reader.readAsDataURL(file);
}
function removeBg() {
  store.bgImage.url = null;
  store.bgImage.visible = false;
}
function onBgOpacity(e: Event) {
  store.bgImage.opacity = Number((e.target as HTMLInputElement).value) / 100;
}

function onNewProject() {
  if (!confirm('新建工程会清空当前地图、建筑、图层、区域和标记，且会清除本地自动保存。\n\n确定继续？')) {
    return;
  }
  newProject();
  clearLocal();
  saveNow();
  lastSavedAtRef.value = Date.now();
}

function onImport() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json';
  input.onchange = () => {
    const f = input.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result as string) as MapProject;
        loadProject(data);
      } catch (e) {
        alert('工程文件解析失败');
      }
    };
    reader.readAsText(f, 'utf-8');
  };
  input.click();
}
</script>

<style scoped>
.topbar {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 12px;
  background: #232323;
  border-bottom: 1px solid #1a1a1a;
}
.title {
  font-weight: bold;
  font-size: 14px;
  margin-right: 12px;
}
.group {
  display: flex;
  align-items: center;
  gap: 6px;
}
.group label {
  color: #aaa;
}
.spacer {
  flex: 1;
}
input[type='number'] {
  width: 60px;
  padding: 3px 5px;
  background: #333;
  border: 1px solid #444;
  border-radius: 3px;
}
.btn {
  padding: 5px 10px;
  background: #3a3a3a;
  border: 1px solid #444;
  border-radius: 3px;
}
.btn:hover {
  background: #4a4a4a;
}
.btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.btn:disabled:hover {
  background: #3a3a3a;
}
.btn.primary {
  background: #2d6cdf;
  border-color: #2d6cdf;
}
.btn.primary:hover {
  background: #3a7cf0;
}
.save-status {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: #888;
  margin-right: 10px;
}
.save-status .dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #555;
  transition: background 0.2s;
}
.save-status .dot.saving {
  background: #f0ad4e;
  animation: pulse 0.8s infinite alternate;
}
.save-status .dot.saved {
  background: #5cb85c;
}
@keyframes pulse {
  from { opacity: 0.4; }
  to { opacity: 1; }
}
.btn.tiny {
  padding: 1px 5px;
  font-size: 12px;
  min-width: auto;
}
.bg-opacity {
  width: 60px;
}

/* 扩展边界弹窗 */
.modal-mask {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.5);
  z-index: 999;
  display: flex;
  align-items: center;
  justify-content: center;
}
.modal {
  width: 340px;
  background: #2a2a2a;
  border: 1px solid #1a1a1a;
  border-radius: 6px;
  box-shadow: 0 10px 40px rgba(0, 0, 0, 0.6);
}
.modal-head {
  padding: 10px 14px;
  font-weight: bold;
  border-bottom: 1px solid #1a1a1a;
}
.modal-body {
  padding: 12px 14px;
}
.modal-foot {
  padding: 10px 14px;
  border-top: 1px solid #1a1a1a;
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.expand-grid {
  display: grid;
  grid-template-columns: 80px 80px 80px;
  grid-template-rows: auto auto auto;
  gap: 8px;
  justify-content: center;
}
.expand-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}
.expand-cell.empty {
  visibility: hidden;
}
.expand-cell.center-label {
  font-size: 12px;
  color: #aaa;
  text-align: center;
  line-height: 1.5;
  justify-content: center;
}
.expand-cell label {
  font-size: 11px;
  color: #aaa;
}
.expand-cell input {
  width: 60px;
  padding: 3px 5px;
  background: #333;
  border: 1px solid #444;
  border-radius: 3px;
  font-size: 13px;
  text-align: center;
}
.expand-preview {
  margin-top: 10px;
  font-size: 12px;
  color: #5bc0de;
  text-align: center;
}
</style>
