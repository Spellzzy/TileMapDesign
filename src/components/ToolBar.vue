<template>
  <div class="toolbar">
    <div class="section-title">工具</div>
    <div class="tool-grid">
      <button
        v-for="t in tools"
        :key="t.id"
        class="tool"
        :class="{ active: store.tool === t.id }"
        :title="t.title"
        @click="onSelect(t.id)"
      >
        <span class="icon">{{ t.icon }}</span>
        <span class="label">{{ t.label }}</span>
      </button>
    </div>
    <div class="section-title">建筑吸附</div>
    <div class="snap-row">
      <label><input type="radio" value="topLeft" v-model="store.buildingSnapMode" /> 左上角</label>
      <label><input type="radio" value="center" v-model="store.buildingSnapMode" /> 中心</label>
    </div>

    <template v-if="store.tool === 'regionPolygon'">
      <div class="section-title">多边形输出</div>
      <div class="snap-row">
        <label title="存为多边形轮廓（顶点数据）">
          <input type="radio" value="outline" v-model="store.polygonOutputMode" /> 轮廓
        </label>
        <label title="把多边形内部覆盖的所有格子作为区域">
          <input type="radio" value="tiles" v-model="store.polygonOutputMode" /> 覆盖格子
        </label>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { store, setTool } from '@/store';
import type { EditorTool } from '@/types';

const tools: Array<{ id: EditorTool; label: string; icon: string; title: string }> = [
  { id: 'select', label: '选择', icon: '🖱', title: '选择 / 移动 / 删除（Del）' },
  { id: 'placeBuilding', label: '建筑', icon: '🏠', title: '从建筑库选择后点击放置' },
  { id: 'regionRect', label: '逻辑矩形', icon: '▭', title: '按地图坐标系绘制矩形区域（菱形外观）' },
  { id: 'regionMarquee', label: '框选', icon: '⬚', title: '按屏幕正矩形框选；框内覆盖的所有格子标为区域' },
  { id: 'regionPolygon', label: '多边形', icon: '⬠', title: '点击设置顶点；右键 / Enter / 双击同顶点 完成；Ctrl+Z 撤回上个顶点' },
  { id: 'regionTiles', label: '刷子', icon: '🖌', title: '逐格涂刷' },
  { id: 'eraseTiles', label: '橡皮', icon: '🧽', title: '逐格擦除（仅刷子区域）' },
  { id: 'marker', label: '点标记', icon: '📍', title: '单点标记（出生点等）' },
];

function onSelect(t: EditorTool) {
  setTool(t);
}
</script>

<style scoped>
.toolbar {
  padding: 10px;
  border-bottom: 1px solid #1a1a1a;
}
.section-title {
  font-size: 11px;
  color: #888;
  margin-bottom: 6px;
}
.tool-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 4px;
  margin-bottom: 10px;
}
.tool {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 6px 2px;
  background: #333;
  border: 1px solid #444;
  border-radius: 3px;
}
.tool .icon {
  font-size: 18px;
}
.tool .label {
  font-size: 10px;
}
.tool:hover {
  background: #444;
}
.tool.active {
  background: #2d6cdf;
  border-color: #2d6cdf;
}
.snap-row {
  display: flex;
  gap: 12px;
  font-size: 12px;
}
</style>
