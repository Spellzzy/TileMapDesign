<template>
  <div class="app-root">
    <TopBar />
    <div class="app-body">
      <div class="left-panel">
        <ToolBar />
        <BuildingLibrary />
        <LayerPanel />
      </div>
      <div class="center-panel">
        <MapCanvas />
      </div>
      <div class="right-panel">
        <PropertyPanel />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import TopBar from '@/components/TopBar.vue';
import ToolBar from '@/components/ToolBar.vue';
import BuildingLibrary from '@/components/BuildingLibrary.vue';
import LayerPanel from '@/components/LayerPanel.vue';
import MapCanvas from '@/components/MapCanvas.vue';
import PropertyPanel from '@/components/PropertyPanel.vue';
</script>

<style scoped>
.app-root {
  display: flex;
  flex-direction: column;
  height: 100%;
}
.app-body {
  display: flex;
  flex: 1;
  min-height: 0;
}
.left-panel {
  width: 260px;
  background: #2a2a2a;
  border-right: 1px solid #1a1a1a;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.center-panel {
  flex: 1;
  position: relative;
  min-width: 0;
}
.right-panel {
  width: 300px;
  background: #2a2a2a;
  border-left: 1px solid #1a1a1a;
  overflow: auto;
}
</style>
