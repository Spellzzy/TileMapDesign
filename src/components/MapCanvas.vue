<template>
  <div class="canvas-wrap">
    <div ref="hostRef" class="pixi-host"></div>
    <div class="hud">
      <div v-if="hover">
        悬停格: ({{ hover.x }}, {{ hover.y }})
      </div>
      <div class="tip">
        鼠标滚轮 缩放 ｜ 按住 空格 + 拖动 平移 ｜ Esc 取消 ｜ Del 删除选中
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from 'vue';
import { PixiStage } from '@/renderer/PixiStage';
import { setPngExportFn, setFocusFn } from '@/store';
import type { GridPos } from '@/types';

const hostRef = ref<HTMLDivElement | null>(null);
const hover = ref<GridPos | null>(null);
let stage: PixiStage | null = null;

onMounted(() => {
  if (!hostRef.value) return;
  stage = new PixiStage();
  stage.init(hostRef.value);
  stage.onHoverChange = (t) => {
    hover.value = t;
  };
  setPngExportFn(() => stage!.exportMapToPNG());
  setFocusFn((wx, wy) => stage!.focusOn(wx, wy));
});

onBeforeUnmount(() => {
  setPngExportFn(null);
  setFocusFn(null);
  stage?.destroy();
  stage = null;
});

// 开发环境：PixiStage 源码变化时强制 full reload（避免老实例残留）
if (import.meta.hot) {
  import.meta.hot.accept('@/renderer/PixiStage', () => {
    // 简单粗暴：直接刷新页面
    window.location.reload();
  });
}
</script>

<style scoped>
.canvas-wrap {
  position: relative;
  width: 100%;
  height: 100%;
  background: #1c1c1c;
}
.pixi-host {
  position: absolute;
  inset: 0;
}
.hud {
  position: absolute;
  left: 12px;
  bottom: 12px;
  background: rgba(0, 0, 0, 0.5);
  padding: 6px 10px;
  border-radius: 4px;
  font-size: 12px;
  color: #ddd;
  pointer-events: none;
}
.hud .tip {
  color: #888;
  font-size: 11px;
  margin-top: 2px;
}
</style>
