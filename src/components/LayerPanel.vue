<template>
  <div class="panel">
    <!-- ===== 搜索 & 过滤 ===== -->
    <div class="search-bar">
      <input
        v-model="searchQuery"
        class="search-input"
        placeholder="搜索名称…"
        @keydown.escape="searchQuery = ''"
      />
      <button v-if="searchQuery" class="search-clear" @click="searchQuery = ''">✕</button>
    </div>
    <div class="filter-tags">
      <label :class="{ on: filterBuilding }"><input type="checkbox" v-model="filterBuilding" /> 建筑</label>
      <label :class="{ on: filterRect }"><input type="checkbox" v-model="filterRect" /> ▭</label>
      <label :class="{ on: filterPolygon }"><input type="checkbox" v-model="filterPolygon" /> ⬠</label>
      <label :class="{ on: filterTiles }"><input type="checkbox" v-model="filterTiles" /> 🖌</label>
      <label :class="{ on: filterMarker }"><input type="checkbox" v-model="filterMarker" /> 📍</label>
    </div>

    <!-- ===== 建筑列表（独立分组） ===== -->
    <div class="group buildings-group">
      <div class="group-head" @click="buildingsOpen = !buildingsOpen">
        <span class="caret">{{ buildingsOpen ? '▼' : '▶' }}</span>
        <button
          class="ico"
          :title="allBuildingsVisible ? '隐藏全部建筑' : '显示全部建筑'"
          @click.stop="toggleAllBuildingsVis"
        >
          {{ allBuildingsVisible ? '👁' : '🚫' }}
        </button>
        <span class="group-title">建筑</span>
        <span class="count">{{ store.buildings.length }}</span>
      </div>
      <div v-show="buildingsOpen" class="group-body scroll">
        <div v-if="!filteredBuildings.length" class="empty">（暂无匹配）</div>
        <div
          v-for="b in filteredBuildings"
          :key="b.uid"
          class="obj-item"
          :class="{ selected: isSelected('building', b.uid), hidden: b.visible === false }"
          @click="onPick('building', b.uid)"
        >
          <button class="ico small eye" :title="b.visible === false ? '显示' : '隐藏'" @click.stop="toggleBuildingVis(b.uid)">
            {{ b.visible === false ? '🚫' : '👁' }}
          </button>
          <span class="swatch" :style="{ background: b.color }" />
          <span class="obj-name" :title="b.name">{{ b.name }}</span>
          <span class="obj-meta">({{ b.x }},{{ b.y }}) {{ b.width }}×{{ b.height }}</span>
          <button class="ico danger small" title="删除" @click.stop="onDeleteBuilding(b.uid)">×</button>
        </div>
      </div>
    </div>

    <!-- ===== 图层列表 ===== -->
    <div class="group flex-1">
      <div class="group-head static">
        <span class="group-title">图层（区域 / 标记）</span>
        <button class="add-btn" @click.stop="onAdd" title="新建图层">＋</button>
      </div>

      <!-- 多选工具条：仅在选择 2+ 区域时出现 -->
      <div v-if="multiCount >= 2" class="multi-bar" :title="mergeHint">
        <span class="multi-info">已选 {{ multiCount }} 个区域</span>
        <button
          class="btn primary"
          :disabled="!canMerge"
          @click="doMerge"
        >合并</button>
        <button class="btn" @click="clearMulti">取消</button>
      </div>
      <!-- 跨图层警告：闪烁短提示 -->
      <div v-if="multiCrossLayerWarn" class="warn-bar">
        ⚠ 只能合并同一图层下的区域
      </div>

      <div class="group-body scroll">
        <div
          v-for="l in store.layers"
          :key="l.layerId"
          class="layer-block"
          :class="{ active: store.activeLayerId === l.layerId }"
        >
          <!-- 图层头 -->
          <div class="layer-head" @click="onSelectLayer(l.layerId)">
            <span class="caret" @click.stop="toggleOpen(l.layerId)">
              {{ openedSet[l.layerId] ? '▼' : '▶' }}
            </span>
            <button class="ico" :title="l.visible ? '隐藏' : '显示'" @click.stop="toggleVis(l.layerId)">
              {{ l.visible ? '👁' : '🚫' }}
            </button>
            <button class="ico" :title="l.locked ? '解锁' : '锁定'" @click.stop="toggleLock(l.layerId)">
              {{ l.locked ? '🔒' : '🔓' }}
            </button>
            <input
              type="color"
              :value="l.color"
              class="color"
              @click.stop
              @input="(e) => onColor(l.layerId, (e.target as HTMLInputElement).value)"
            />
            <input
              class="name-input"
              :value="l.name"
              @click.stop
              @change="(e) => onRename(l.layerId, (e.target as HTMLInputElement).value)"
            />
            <span class="layer-count">{{ countOfLayer(l.layerId) }}</span>
            <button class="ico danger" title="删除图层" @click.stop="onDeleteLayer(l.layerId)">×</button>
          </div>

          <!-- 图层下的对象 -->
          <div v-show="openedSet[l.layerId]" class="layer-body">
            <div
              v-if="!filteredRegions(l.layerId).length && !filteredMarkers(l.layerId).length"
              class="empty"
            >
              （此图层暂无内容）
            </div>
            <div
              v-for="r in filteredRegions(l.layerId)"
              :key="r.regionId"
              class="obj-item"
              :class="{
                selected: isSelected('region', r.regionId),
                multi: isMulti(r.regionId),
                hidden: r.visible === false,
              }"
              @click="(e) => onPickRegion(r.regionId, e)"
            >
              <span v-if="isMulti(r.regionId)" class="check-mark">✓</span>
              <button class="ico small eye" :title="r.visible === false ? '显示' : '隐藏'" @click.stop="toggleRegionVis(r.regionId)">
                {{ r.visible === false ? '🚫' : '👁' }}
              </button>
              <span class="kind-tag">{{ kindLabel(r.kind) }}</span>
              <input
                type="color"
                class="color small"
                :title="r.color ? '该区域自定义颜色（点击修改 / 右侧按钮清除继承图层）' : '继承图层颜色（点击设为自定义颜色）'"
                :value="effectiveColor(r, l.color)"
                :class="{ inherit: !r.color }"
                @click.stop
                @input="(e) => onRegionColor(r.regionId, (e.target as HTMLInputElement).value)"
              />
              <button
                v-if="r.color"
                class="ico small"
                title="清除自定义颜色（恢复继承图层）"
                @click.stop="onClearRegionColor(r.regionId)"
              >↺</button>
              <span class="obj-name" :title="r.name">{{ r.name }}</span>
              <span class="obj-meta">{{ regionMeta(r) }}</span>
              <button class="ico danger small" title="删除" @click.stop="onDeleteRegion(r.regionId)">×</button>
            </div>
            <div
              v-for="mk in filteredMarkers(l.layerId)"
              :key="mk.markerId"
              class="obj-item"
              :class="{ selected: isSelected('marker', mk.markerId), hidden: mk.visible === false }"
              @click="onPick('marker', mk.markerId)"
            >
              <button class="ico small eye" :title="mk.visible === false ? '显示' : '隐藏'" @click.stop="toggleMarkerVis(mk.markerId)">
                {{ mk.visible === false ? '🚫' : '👁' }}
              </button>
              <span class="kind-tag">📍</span>
              <input
                type="color"
                class="color small"
                title="标记颜色"
                :value="mk.color"
                @click.stop
                @input="(e) => onMarkerColor(mk.markerId, (e.target as HTMLInputElement).value)"
              />
              <span class="obj-name" :title="mk.name">{{ mk.name }}</span>
              <span class="obj-meta">({{ mk.x }},{{ mk.y }})</span>
              <button class="ico danger small" title="删除" @click.stop="onDeleteMarker(mk.markerId)">×</button>
            </div>
          </div>
        </div>
      </div>

      <!-- 透明度 -->
      <div class="opacity-row" v-if="active">
        <label>当前图层透明度 {{ Math.round((active.opacity ?? 0) * 100) }}%</label>
        <input
          type="range"
          min="0"
          max="100"
          :value="Math.round((active.opacity ?? 0) * 100)"
          @input="(e) => onOpacity(Number((e.target as HTMLInputElement).value))"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import {
  store,
  addLayer,
  deleteLayer,
  updateLayer,
  getActiveLayer,
  deleteBuilding,
  deleteRegion,
  deleteMarker,
  selectBuilding,
  selectRegion,
  selectMarker,
  updateRegion,
  updateMarker,
  updateBuilding,
  mergeRegions,
  clearSelection,
  setMultiSelectedRegions,
  clearMultiSelectedRegions,
} from '@/store';
import type { Region } from '@/types';
import { beginCoalesce, endCoalesce } from '@/editor/history';

const buildingsOpen = ref(true);

/** 搜索过滤 */
const searchQuery = ref('');
const filterBuilding = ref(true);
const filterRect = ref(true);
const filterPolygon = ref(true);
const filterTiles = ref(true);
const filterMarker = ref(true);

function matchName(name: string): boolean {
  if (!searchQuery.value) return true;
  return name.toLowerCase().includes(searchQuery.value.toLowerCase());
}

const filteredBuildings = computed(() => {
  if (!filterBuilding.value) return [];
  return store.buildings.filter((b) => matchName(b.name));
});

function filteredRegions(layerId: string): Region[] {
  if (!searchQuery.value && filterRect.value && filterPolygon.value && filterTiles.value) {
    return regionsOf(layerId);
  }
  return regionsOf(layerId).filter((r) => {
    if (!matchName(r.name)) return false;
    if (r.kind === 'rect' && !filterRect.value) return false;
    if (r.kind === 'polygon' && !filterPolygon.value) return false;
    if (r.kind === 'tiles' && !filterTiles.value) return false;
    return true;
  });
}

function filteredMarkers(layerId: string) {
  if (!filterMarker.value) return [];
  return markersOf(layerId).filter((m) => matchName(m.name));
}

/** 多选区域（用于"合并区域"功能）。仅区域条目参与；标记/建筑无多选语义。
 *  注意：用 ref<Set> + new Set(...) 替换的写法，避开 reactive(Set) 在
 *  某些情况下 .size / .has 模板依赖收集不可靠的问题。 */
const multiRegionIds = ref<Set<string>>(new Set());
const multiCount = computed(() => multiRegionIds.value.size);
function isMulti(id: string) {
  return multiRegionIds.value.has(id);
}

// 把多选集合同步到 store，让 PixiStage 能监听并在画布上画选中描边
let _syncGuard = false;
watch(
  multiRegionIds,
  (set) => {
    if (_syncGuard) return;
    _syncGuard = true;
    if (set.size >= 2) setMultiSelectedRegions(Array.from(set));
    else clearMultiSelectedRegions();
    _syncGuard = false;
  },
  { immediate: true },
);

// 反向同步：画布 Ctrl+点击 → store.multiSelectedRegionIds 变化 → 更新 multiregionIds
watch(
  () => store.multiSelectedRegionIds.slice(),
  (ids) => {
    if (_syncGuard) return;
    const set = new Set(ids);
    if (JSON.stringify([...set].sort()) !== JSON.stringify([...multiRegionIds.value].sort())) {
      multiRegionIds.value = set;
    }
  },
);

/** 跨图层多选警告（短时闪烁提示用） */
const multiCrossLayerWarn = ref(false);
let multiHintTimer: number | null = null;

const canMerge = computed(() => {
  if (multiRegionIds.value.size < 2) return false;
  // 校验同图层
  const ids = Array.from(multiRegionIds.value);
  const layerSet = new Set(
    ids
      .map((id) => store.regions.find((r) => r.regionId === id)?.layerId)
      .filter(Boolean),
  );
  return layerSet.size === 1;
});

const mergeHint = computed(() => {
  if (multiRegionIds.value.size < 2) return '';
  return canMerge.value
    ? `合并选中的 ${multiRegionIds.value.size} 个区域（覆盖格子取并集）`
    : '只能合并同一图层下的区域';
});

const active = computed(() => getActiveLayer());

/** 每个图层的展开状态（默认全部展开） */
const openedSet = reactive<Record<string, boolean>>({});
watch(
  () => store.layers.map((l) => l.layerId),
  (ids) => {
    for (const id of ids) {
      if (openedSet[id] === undefined) openedSet[id] = true;
    }
    // 清掉已被删除的图层
    for (const k of Object.keys(openedSet)) {
      if (!ids.includes(k)) delete openedSet[k];
    }
  },
  { immediate: true },
);

function toggleOpen(id: string) {
  openedSet[id] = !openedSet[id];
}

function regionsOf(layerId: string) {
  return store.regions.filter((r) => r.layerId === layerId);
}
function markersOf(layerId: string) {
  return store.markers.filter((m) => m.layerId === layerId);
}
function countOfLayer(layerId: string) {
  return filteredRegions(layerId).length + filteredMarkers(layerId).length;
}

function kindLabel(k: Region['kind']) {
  if (k === 'rect') return '▭';
  if (k === 'polygon') return '⬠';
  return '🖌';
}
function regionMeta(r: Region) {
  if (r.kind === 'rect') return `(${r.minX},${r.minY})~(${r.maxX},${r.maxY})`;
  if (r.kind === 'polygon') return `${r.points.length} 顶点`;
  return `${r.tiles.length} 格`;
}

function isSelected(type: 'building' | 'region' | 'marker', id: string) {
  return store.selection.type === type && store.selection.id === id;
}

function onPick(type: 'building' | 'region' | 'marker', id: string) {
  if (type === 'building') {
    multiRegionIds.value = new Set(); // 切到其它类型对象时退出多选
    selectBuilding(id);
  } else if (type === 'region') {
    selectRegion(id);
  } else if (type === 'marker') {
    multiRegionIds.value = new Set();
    selectMarker(id);
  }
}

/**
 * 区域点击。
 * - 普通点击：清空多选集合，单选该区域
 * - Ctrl/Cmd/Shift 点击：把该区域加入/移出多选集合
 *   - 首次进入多选：把当前已单选的区域种进集合
 *   - 跨图层点击：拒绝并提示
 *   - 集合剩 1 个：自动退化为单选（保证 "multi 永远是 ≥2"）
 */
function onPickRegion(id: string, e: MouseEvent) {
  const multi = e.ctrlKey || e.metaKey || e.shiftKey;
  if (!multi) {
    multiRegionIds.value = new Set();
    selectRegion(id);
    return;
  }

  const target = store.regions.find((r) => r.regionId === id);
  if (!target) return;

  // 复制旧集合做修改
  const next = new Set(multiRegionIds.value);

  // 首次进入多选：把当前已单选区域种进来
  if (
    next.size === 0 &&
    store.selection.type === 'region' &&
    store.selection.id &&
    store.selection.id !== id
  ) {
    next.add(store.selection.id);
    clearSelection();
  }

  // 跨图层校验：集合非空时，新区域必须和已有项同图层
  if (next.size > 0) {
    const anyId = next.values().next().value;
    const anyLayer = store.regions.find((r) => r.regionId === anyId)?.layerId;
    if (anyLayer && target.layerId !== anyLayer && !next.has(id)) {
      // toast 替代：用 alert 太重，这里只做闪烁/提示
      multiHintTimer && clearTimeout(multiHintTimer);
      multiCrossLayerWarn.value = true;
      multiHintTimer = window.setTimeout(() => {
        multiCrossLayerWarn.value = false;
      }, 1200);
      return;
    }
  }

  // 加入 / 移出
  if (next.has(id)) next.delete(id);
  else next.add(id);

  // 集合退化处理
  if (next.size === 0) {
    multiRegionIds.value = new Set();
    clearSelection();
    return;
  }
  if (next.size === 1) {
    const only = next.values().next().value as string;
    multiRegionIds.value = new Set();
    selectRegion(only);
    return;
  }

  multiRegionIds.value = next;
}

function clearMulti() {
  multiRegionIds.value = new Set();
}

function doMerge() {
  if (!canMerge.value) return;
  const ids = Array.from(multiRegionIds.value);
  const r = mergeRegions(ids);
  multiRegionIds.value = new Set();
  if (!r) {
    alert('合并失败：请确认所选区域属于同一图层');
  }
}

function onSelectLayer(id: string) {
  store.activeLayerId = id;
}

function onAdd() {
  addLayer('图层' + (store.layers.length + 1));
}
function onDeleteLayer(id: string) {
  if (!confirm('确定删除此图层？所属区域和标记会一并删除')) return;
  deleteLayer(id);
}
function toggleVis(id: string) {
  const l = store.layers.find((x) => x.layerId === id);
  if (l) updateLayer(id, { visible: !l.visible });
}
function toggleLock(id: string) {
  const l = store.layers.find((x) => x.layerId === id);
  if (l) updateLayer(id, { locked: !l.locked });
}
function onColor(id: string, c: string) {
  updateLayer(id, { color: c });
}
function onRename(id: string, n: string) {
  updateLayer(id, { name: n });
}
function onOpacity(v: number) {
  if (active.value) updateLayer(active.value.layerId, { opacity: v / 100 });
}

function onDeleteBuilding(id: string) {
  deleteBuilding(id);
}
function onDeleteRegion(id: string) {
  deleteRegion(id);
}
function onDeleteMarker(id: string) {
  deleteMarker(id);
}

/** 区域：染色（写入 region.color，不影响图层默认色） */
function onRegionColor(id: string, c: string) {
  updateRegion(id, { color: c });
}
function onClearRegionColor(id: string) {
  updateRegion(id, { color: undefined });
}
/** 标记：染色 */
function onMarkerColor(id: string, c: string) {
  updateMarker(id, { color: c });
}

/** 区域实际显示颜色（继承图层 或 自定义） */
function effectiveColor(r: Region, layerColor: string): string {
  return r.color || layerColor;
}

/* ---------- 单对象显隐切换 ---------- */
function toggleBuildingVis(id: string) {
  const b = store.buildings.find((x) => x.uid === id);
  if (!b) return;
  const cur = b.visible !== false; // undefined 视为 true
  updateBuilding(id, { visible: !cur });
}

/** 全部建筑是否都可见（没有建筑也算 true） */
const allBuildingsVisible = computed(() =>
  store.buildings.every((b) => b.visible !== false),
);

/** 一键显隐所有建筑：如果当前全显，则全部隐藏；否则全部显示 */
function toggleAllBuildingsVis() {
  const target = !allBuildingsVisible.value;
  beginCoalesce('toggle all buildings visibility');
  try {
    for (const b of store.buildings) {
      const cur = b.visible !== false;
      if (cur !== target) updateBuilding(b.uid, { visible: target });
    }
  } finally {
    endCoalesce();
  }
}
function toggleRegionVis(id: string) {
  const r = store.regions.find((x) => x.regionId === id);
  if (!r) return;
  const cur = r.visible !== false;
  updateRegion(id, { visible: !cur });
}
function toggleMarkerVis(id: string) {
  const m = store.markers.find((x) => x.markerId === id);
  if (!m) return;
  const cur = m.visible !== false;
  updateMarker(id, { visible: !cur });
}

/* ---------- Esc 取消多选 ---------- */
function onEsc(e: KeyboardEvent) {
  if (e.key === 'Escape' && multiRegionIds.value.size > 0) {
    multiRegionIds.value = new Set();
  }
}
onMounted(() => window.addEventListener('keydown', onEsc));
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onEsc);
  if (multiHintTimer) clearTimeout(multiHintTimer);
});
</script>

<style scoped>
.panel {
  flex: 1;
  padding: 10px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  min-height: 0;
  gap: 8px;
}

/* 搜索 */
.search-bar {
  display: flex;
  gap: 4px;
  position: relative;
  flex: 0 0 auto;
}
.search-input {
  flex: 1;
  padding: 4px 8px;
  background: #1f1f1f;
  border: 1px solid #444;
  border-radius: 3px;
  font-size: 12px;
  color: #ddd;
}
.search-input:focus {
  outline: none;
  border-color: #2d6cdf;
}
.search-clear {
  position: absolute;
  right: 4px;
  top: 50%;
  transform: translateY(-50%);
  background: transparent;
  border: none;
  color: #888;
  font-size: 12px;
  cursor: pointer;
  padding: 0 4px;
}
.search-clear:hover {
  color: #fff;
}
/* 类型筛选标签 */
.filter-tags {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
  flex: 0 0 auto;
}
.filter-tags label {
  font-size: 11px;
  color: #777;
  cursor: pointer;
  user-select: none;
  display: flex;
  align-items: center;
  gap: 2px;
}
.filter-tags label.on {
  color: #ccc;
}
.filter-tags label input[type="checkbox"] {
  width: 12px;
  height: 12px;
  accent-color: #2d6cdf;
}

/* 分组 */
.group {
  display: flex;
  flex-direction: column;
  background: #232323;
  border: 1px solid #1a1a1a;
  border-radius: 4px;
  overflow: hidden;
  min-height: 0;
}
.group.flex-1 {
  flex: 1;
  min-height: 0;
}
/* 建筑分组：固定占比，避免建筑过多时把图层挤掉 */
.group.buildings-group {
  flex: 0 0 auto;
  max-height: 40%;
}
.group.buildings-group .group-body.scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}
.group-head {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
  background: #2d2d2d;
  cursor: pointer;
  user-select: none;
}
.group-head.static {
  cursor: default;
}
.group-head:hover {
  background: #353535;
}
.group-title {
  flex: 1;
  font-size: 12px;
  font-weight: bold;
  color: #ddd;
}
.count {
  font-size: 11px;
  color: #888;
}
.add-btn {
  width: 22px;
  height: 22px;
  background: #3a3a3a;
  border: 1px solid #444;
  border-radius: 3px;
  font-size: 14px;
  line-height: 1;
}
.add-btn:hover {
  background: #4a4a4a;
}
.caret {
  width: 12px;
  font-size: 9px;
  color: #aaa;
  user-select: none;
}
.group-body {
  padding: 3px;
}
.group-body.scroll {
  flex: 1;
  overflow-y: auto;
  min-height: 0;
}

/* 对象条目（建筑 / 区域 / 标记） */
.obj-item {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 3px 5px;
  border-radius: 3px;
  cursor: pointer;
  font-size: 12px;
}
.obj-item:hover {
  background: #353535;
}
.obj-item.selected {
  background: #2d6cdf;
}
.obj-item.multi {
  background: #2a4d7a;
  outline: 1px solid #4da3ff;
  outline-offset: -1px;
}
.obj-item.multi.selected {
  background: #2d6cdf;
}
.check-mark {
  flex: 0 0 auto;
  width: 14px;
  text-align: center;
  font-size: 12px;
  font-weight: bold;
  color: #7ad4ff;
}
.obj-item.hidden {
  opacity: 0.45;
}
.obj-item.hidden .obj-name,
.obj-item.hidden .obj-meta {
  text-decoration: line-through;
}
.ico.eye {
  background: transparent;
  border: none;
}
.ico.eye:hover {
  background: #4a4a4a;
}
.swatch {
  flex: 0 0 auto;
  width: 12px;
  height: 12px;
  border-radius: 2px;
  border: 1px solid #000;
}
.kind-tag {
  flex: 0 0 auto;
  width: 16px;
  text-align: center;
  font-size: 11px;
  color: #ccc;
}
.obj-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.obj-meta {
  flex: 0 0 auto;
  font-size: 10px;
  color: #999;
}
.empty {
  padding: 6px 8px;
  font-size: 11px;
  color: #777;
}

/* 图层块 */
.layer-block {
  margin-bottom: 4px;
  border-radius: 3px;
  background: #2a2a2a;
}
.layer-block.active {
  outline: 1px solid #2d6cdf;
}
.layer-head {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 5px;
  cursor: pointer;
}
.layer-head:hover {
  background: #353535;
}
.layer-body {
  padding: 2px 4px 4px 18px;
}
.layer-count {
  flex: 0 0 auto;
  font-size: 10px;
  color: #999;
  min-width: 16px;
  text-align: right;
}
.ico {
  width: 22px;
  height: 22px;
  background: #333;
  border-radius: 3px;
  font-size: 11px;
}
.ico.small {
  width: 18px;
  height: 18px;
  font-size: 12px;
}
.ico:hover {
  background: #555;
}
.ico.danger {
  background: #5a2a2a;
}
.ico.danger:hover {
  background: #8a3a3a;
}
.color {
  width: 22px;
  height: 22px;
  padding: 0;
  border: none;
  background: transparent;
  cursor: pointer;
}
.color.small {
  width: 16px;
  height: 16px;
}
.color.inherit {
  opacity: 0.55;
  outline: 1px dashed #777;
  outline-offset: -1px;
}
.name-input {
  flex: 1;
  min-width: 0;
  background: #2a2a2a;
  border: 1px solid #444;
  border-radius: 3px;
  padding: 2px 4px;
  font-size: 12px;
}
.opacity-row {
  font-size: 11px;
  color: #aaa;
  padding: 4px 8px;
  border-top: 1px solid #1a1a1a;
}
.opacity-row input {
  width: 100%;
}

/* 多选工具条 */
.multi-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
  background: #1f2f4a;
  border-bottom: 1px solid #1a1a1a;
}
.multi-info {
  flex: 1;
  font-size: 11px;
  color: #cfe;
}
.warn-bar {
  padding: 5px 8px;
  background: #4a2a2a;
  border-bottom: 1px solid #1a1a1a;
  font-size: 11px;
  color: #ffcaca;
  animation: warnBlink 0.3s ease;
}
@keyframes warnBlink {
  0% { background: #6a3a3a; }
  100% { background: #4a2a2a; }
}
.btn {
  padding: 3px 10px;
  font-size: 11px;
  background: #3a3a3a;
  border: 1px solid #444;
  border-radius: 3px;
  color: #ddd;
}
.btn:hover {
  background: #4a4a4a;
}
.btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.btn.primary {
  background: #2d6cdf;
  border-color: #2d6cdf;
  color: #fff;
}
.btn.primary:hover {
  background: #4080ff;
}
.btn.primary:disabled {
  background: #555;
  border-color: #555;
}
</style>
