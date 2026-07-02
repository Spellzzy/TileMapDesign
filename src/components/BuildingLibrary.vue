<template>
  <div class="library">
    <div class="section-title library-head" @click="open = !open">
      <span class="caret">{{ open ? '▼' : '▶' }}</span>
      <span>建筑库（点击选中后地图上点放置）</span>
      <span class="count">{{ store.presets.length }}</span>
    </div>
    <div class="list" v-show="open">
      <div
        v-for="p in store.presets"
        :key="p.presetId"
        class="item"
        :class="{ active: store.activePresetId === p.presetId && store.tool === 'placeBuilding' }"
        @click="onSelect(p.presetId)"
      >
        <span class="swatch" :style="{ background: p.color }" />
        <span class="name" :title="`配置ID ${p.configId}`">{{ p.name }}</span>
        <span class="size">{{ p.width }}×{{ p.height }}</span>
        <span class="usage" v-if="usageOf(p.presetId)" :title="`已放置 ${usageOf(p.presetId)} 个`">
          ×{{ usageOf(p.presetId) }}
        </span>
        <button class="ico" title="编辑" @click.stop="onEdit(p)">✎</button>
        <button class="ico danger" title="删除" @click.stop="onDelete(p)">×</button>
      </div>
    </div>
    <div class="add-row" v-show="open">
      <button class="btn" @click="onAddPreset">+ 新建建筑</button>
    </div>

    <!-- 编辑 / 新建 弹层 -->
    <div v-if="editing" class="modal-mask" @click.self="onCancel">
      <div class="modal">
        <div class="modal-head">{{ editingIsNew ? '新建建筑' : '编辑建筑' }}</div>
        <div class="modal-body">
          <div class="row">
            <label>名称</label>
            <input v-model="form.name" />
          </div>
          <div class="row">
            <label>配置 ID</label>
            <input type="number" v-model.number="form.configId" />
          </div>
          <div class="row two">
            <div>
              <label>占地宽（格）</label>
              <input type="number" min="1" max="50" v-model.number="form.width" />
            </div>
            <div>
              <label>占地高（格）</label>
              <input type="number" min="1" max="50" v-model.number="form.height" />
            </div>
          </div>
          <div class="row two">
            <div>
              <label>颜色</label>
              <input type="color" v-model="form.color" />
            </div>
            <div>
              <label>文字颜色</label>
              <input type="color" v-model="form.textColor" />
            </div>
          </div>
          <div class="row">
            <label>资源路径（可选）</label>
            <input v-model="form.res" placeholder="如 buildings/main_city.png" />
          </div>
          <div class="hint" v-if="!editingIsNew && usageOf(editingId) > 0">
            提示：当前已有 {{ usageOf(editingId) }} 个该建筑被放置在地图上，保存后会同步更新它们的属性。
          </div>
        </div>
        <div class="modal-foot">
          <button class="btn" @click="onCancel">取消</button>
          <button class="btn primary" @click="onSave">保存</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { reactive, ref } from 'vue';
import {
  store,
  setTool,
  addPreset,
  updatePreset,
  deletePreset,
  updateBuilding,
  countInstancesOfPreset,
} from '@/store';
import type { BuildingPreset } from '@/types';

const open = ref(true);

function onSelect(id: string) {
  setTool('placeBuilding');
  store.activePresetId = id;
}

function usageOf(presetId: string) {
  return countInstancesOfPreset(presetId);
}

/* ---------- 编辑 / 新建 ---------- */

const editing = ref(false);
const editingIsNew = ref(false);
const editingId = ref('');
const form = reactive<Omit<BuildingPreset, 'presetId'>>({
  name: '',
  configId: 0,
  width: 1,
  height: 1,
  color: '#f6e02a',
  textColor: '#000000',
  res: '',
});

function openForm() {
  editing.value = true;
}

function onAddPreset() {
  editingIsNew.value = true;
  editingId.value = '';
  form.name = '新建筑';
  form.configId = 9999;
  form.width = 2;
  form.height = 2;
  form.color = '#f6e02a';
  form.textColor = '#000000';
  form.res = '';
  openForm();
}

function onEdit(p: BuildingPreset) {
  editingIsNew.value = false;
  editingId.value = p.presetId;
  form.name = p.name;
  form.configId = p.configId;
  form.width = p.width;
  form.height = p.height;
  form.color = p.color;
  form.textColor = p.textColor || '#000000';
  form.res = p.res || '';
  openForm();
}

function onCancel() {
  editing.value = false;
}

function onSave() {
  const name = (form.name || '').trim() || '未命名建筑';
  const w = Math.max(1, Math.min(50, Math.floor(form.width || 1)));
  const h = Math.max(1, Math.min(50, Math.floor(form.height || 1)));
  const cid = Math.floor(form.configId || 0);

  if (editingIsNew.value) {
    addPreset({
      name,
      configId: cid,
      width: w,
      height: h,
      color: form.color,
      textColor: form.textColor,
      res: form.res || undefined,
    });
  } else {
    const id = editingId.value;
    updatePreset(id, {
      name,
      configId: cid,
      width: w,
      height: h,
      color: form.color,
      textColor: form.textColor,
      res: form.res || undefined,
    });
    // 同步已放置实例的可视属性（不动 x/y/snapMode）
    for (const b of store.buildings) {
      if (b.presetId === id) {
        updateBuilding(b.uid, {
          name,
          configId: cid,
          width: w,
          height: h,
          color: form.color,
          textColor: form.textColor,
          res: form.res || undefined,
        });
      }
    }
  }
  editing.value = false;
}

function onDelete(p: BuildingPreset) {
  const n = usageOf(p.presetId);
  if (n > 0) {
    const ok = confirm(
      `「${p.name}」当前已有 ${n} 个被放置在地图上。\n\n确定删除该建筑库项？\n（地图上对应的 ${n} 个建筑也会一并删除）`,
    );
    if (!ok) return;
    deletePreset(p.presetId, true);
  } else {
    if (!confirm(`确定删除建筑库项「${p.name}」？`)) return;
    deletePreset(p.presetId, true);
  }
}
</script>

<style scoped>
.library {
  flex: 0 0 auto;
  padding: 10px;
  border-bottom: 1px solid #1a1a1a;
  max-height: 38vh;
  display: flex;
  flex-direction: column;
}
.section-title {
  font-size: 11px;
  color: #888;
  margin-bottom: 6px;
}
.library-head {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 0;
  cursor: pointer;
  user-select: none;
}
.library-head:hover {
  color: #ccc;
}
.library-head .caret {
  font-size: 9px;
  color: #aaa;
  flex: 0 0 12px;
}
.library-head .count {
  margin-left: auto;
  color: #888;
  font-size: 11px;
}
.list {
  overflow: auto;
  flex: 1;
}
.item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 6px;
  border-radius: 3px;
  cursor: pointer;
}
.item:hover {
  background: #353535;
}
.item.active {
  background: #2d6cdf;
}
.item:hover .ico,
.item.active .ico {
  visibility: visible;
}
.swatch {
  flex: 0 0 auto;
  width: 14px;
  height: 14px;
  border-radius: 2px;
  border: 1px solid #000;
}
.name {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.size {
  flex: 0 0 auto;
  font-size: 11px;
  color: #aaa;
}
.usage {
  flex: 0 0 auto;
  font-size: 10px;
  color: #f0ad4e;
  padding: 0 4px;
  background: rgba(240, 173, 78, 0.15);
  border-radius: 2px;
}
.ico {
  visibility: hidden;
  width: 20px;
  height: 20px;
  background: #333;
  border-radius: 3px;
  font-size: 11px;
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
.add-row {
  padding-top: 6px;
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
.add-row .btn {
  width: 100%;
}
.btn.primary {
  background: #2d6cdf;
  border-color: #2d6cdf;
}
.btn.primary:hover {
  background: #3a7cf0;
}

/* 弹层 */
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
  width: 360px;
  background: #2a2a2a;
  border: 1px solid #1a1a1a;
  border-radius: 6px;
  display: flex;
  flex-direction: column;
  box-shadow: 0 10px 40px rgba(0, 0, 0, 0.6);
}
.modal-head {
  padding: 10px 14px;
  font-weight: bold;
  border-bottom: 1px solid #1a1a1a;
}
.modal-body {
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.modal-body .row label {
  display: block;
  font-size: 11px;
  color: #aaa;
  margin-bottom: 3px;
}
.modal-body .row input {
  width: 100%;
  padding: 4px 6px;
  background: #1f1f1f;
  border: 1px solid #444;
  border-radius: 3px;
  color: inherit;
  font-family: inherit;
  font-size: 12px;
}
.modal-body .row.two {
  display: flex;
  gap: 8px;
}
.modal-body .row.two > div {
  flex: 1;
}
.modal-body .hint {
  font-size: 11px;
  color: #f0ad4e;
  padding: 4px 0;
}
.modal-foot {
  padding: 10px 14px;
  border-top: 1px solid #1a1a1a;
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
