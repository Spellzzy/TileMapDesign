/* ============================================================
 * 持久化：localStorage 自动保存 / 加载
 *
 * 策略：
 *   - 进入时自动 loadLocal()，没有则保持默认空工程
 *   - 数据变化后 debounce 500ms 写一次 localStorage
 *   - 写入失败（容量超限等）静默忽略，避免阻断使用
 *   - 包含 schemaVersion，方便后续升级数据迁移
 *
 * 局限：
 *   - 单地图（一份工程），多地图后续做 projectId 区分
 *   - localStorage 上限 5MB（够用，万级对象都够）
 * ========================================================== */

import { watch } from 'vue';
import {
  store,
  exportProject,
  loadProject,
} from '@/store';
import type { MapProject, BuildingPreset } from '@/types';

const KEY_PROJECT = 'mapdesigner_project_v1';
const KEY_PRESETS = 'mapdesigner_presets_v1';
const SCHEMA_VERSION = 1;

interface StoredPayload {
  schemaVersion: number;
  savedAt: number;
  project: MapProject;
}

interface StoredPresets {
  schemaVersion: number;
  presets: BuildingPreset[];
}

let saveTimer: number | null = null;
let lastSavedAt = 0;

/** 立即保存工程到 localStorage */
export function saveNow(): boolean {
  try {
    const payload: StoredPayload = {
      schemaVersion: SCHEMA_VERSION,
      savedAt: Date.now(),
      project: exportProject(),
    };
    localStorage.setItem(KEY_PROJECT, JSON.stringify(payload));
    lastSavedAt = payload.savedAt;
    return true;
  } catch (e) {
    // 超容量等：静默忽略
    console.warn('[persistence] saveNow failed', e);
    return false;
  }
}

/** debounce 保存（500ms） */
function scheduleSave() {
  if (saveTimer !== null) {
    window.clearTimeout(saveTimer);
  }
  saveTimer = window.setTimeout(() => {
    saveTimer = null;
    saveNow();
  }, 500);
}

/** 从 localStorage 读出工程；返回是否成功 */
export function loadLocal(): boolean {
  try {
    const raw = localStorage.getItem(KEY_PROJECT);
    if (!raw) return false;
    const payload = JSON.parse(raw) as StoredPayload;
    if (!payload || payload.schemaVersion !== SCHEMA_VERSION) return false;
    if (!payload.project) return false;
    loadProject(payload.project);
    lastSavedAt = payload.savedAt;
    return true;
  } catch (e) {
    console.warn('[persistence] loadLocal failed', e);
    return false;
  }
}

/** 保存自定义 preset 列表（与工程独立，跨项目共享） */
export function savePresetsNow(): boolean {
  try {
    const payload: StoredPresets = {
      schemaVersion: SCHEMA_VERSION,
      presets: store.presets.map((p) => ({ ...p })),
    };
    localStorage.setItem(KEY_PRESETS, JSON.stringify(payload));
    return true;
  } catch (e) {
    console.warn('[persistence] savePresetsNow failed', e);
    return false;
  }
}

/** 读取保存的 preset 列表（如果有） */
export function loadPresetsLocal(): BuildingPreset[] | null {
  try {
    const raw = localStorage.getItem(KEY_PRESETS);
    if (!raw) return null;
    const payload = JSON.parse(raw) as StoredPresets;
    if (!payload || payload.schemaVersion !== SCHEMA_VERSION) return null;
    if (!Array.isArray(payload.presets)) return null;
    return payload.presets;
  } catch (e) {
    console.warn('[persistence] loadPresetsLocal failed', e);
    return null;
  }
}

/** 清空 localStorage 中的工程数据（不动 preset） */
export function clearLocal() {
  try {
    localStorage.removeItem(KEY_PROJECT);
    lastSavedAt = 0;
  } catch (e) {
    /* ignore */
  }
}

/** 最近一次保存时间（毫秒时间戳，0=未保存） */
export function getLastSavedAt(): number {
  return lastSavedAt;
}

/* ============================================================
 * 自动保存：监听 store 关键字段变化 → debounce 写入
 * ========================================================== */

let installed = false;

export function installAutoPersist() {
  if (installed) return;
  installed = true;

  // 工程数据：deep watch（确保字段变化也能捕获）
  watch(
    () => [
      store.map,
      store.buildings,
      store.layers,
      store.regions,
      store.markers,
    ],
    () => {
      scheduleSave();
    },
    { deep: true },
  );

  // 建筑库 preset：和工程分开存
  watch(
    () => store.presets,
    () => {
      // preset 写入也走 debounce，避免频繁拖动颜色时疯狂写
      if (saveTimer !== null) window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => {
        saveTimer = null;
        saveNow();
        savePresetsNow();
      }, 500);
    },
    { deep: true },
  );

  // 页面关闭前最后保存一次（避免 debounce 未触发就关掉）
  window.addEventListener('beforeunload', () => {
    if (saveTimer !== null) {
      window.clearTimeout(saveTimer);
      saveTimer = null;
    }
    saveNow();
    savePresetsNow();
  });
}

/**
 * 应用初始化：
 *   1. 如果 localStorage 有保存的 preset 列表，覆盖默认
 *   2. 如果 localStorage 有保存的工程，恢复
 *   3. 安装自动保存监听
 *
 * 返回 { hadProject, hadPresets }
 */
export function bootstrapPersistence(): { hadProject: boolean; hadPresets: boolean } {
  const presets = loadPresetsLocal();
  let hadPresets = false;
  if (presets && presets.length) {
    store.presets = presets;
    hadPresets = true;
  }
  const hadProject = loadLocal();
  installAutoPersist();
  return { hadProject, hadPresets };
}
