/* ============================================================
 * 撤销 / 重做：快照式历史栈
 *
 * 用法：
 *   import { pushHistory, undo, redo } from '@/editor/history';
 *   pushHistory('move building');   // 在"会改状态的操作之前"调用
 *   updateBuilding(...);
 *
 * 设计：
 *   - 每次 pushHistory() 抓取一份当前 store 的可序列化快照
 *   - undo 时：把当前状态压入 redoStack，然后恢复 undoStack 顶部
 *   - redo 时：把当前状态压入 undoStack，然后恢复 redoStack 顶部
 *   - 大小上限 100 步（够用，内存可控）
 *
 * 为什么用快照而不是命令模式：
 *   - 操作种类多（建筑/区域/标记/图层/地图尺寸…），命令模式工作量大
 *   - 单张地图数据量不大（万级以下对象），JSON 序列化几 ms 量级，可接受
 * ========================================================== */

import { store } from '@/store';
import type {
  BuildingInstance,
  MapInfo,
  MapLayer,
  MarkerInstance,
  Region,
} from '@/types';

interface Snapshot {
  label: string;
  map: MapInfo;
  buildings: BuildingInstance[];
  layers: MapLayer[];
  regions: Region[];
  markers: MarkerInstance[];
  activeLayerId: string;
}

const MAX_HISTORY = 100;
const undoStack: Snapshot[] = [];
const redoStack: Snapshot[] = [];

/** 是否正在 undo/redo 应用过程中（避免被监听重复入栈） */
let applying = false;

function takeSnapshot(label: string): Snapshot {
  return {
    label,
    map: { ...store.map },
    buildings: deepClone(store.buildings),
    layers: deepClone(store.layers),
    regions: deepClone(store.regions),
    markers: deepClone(store.markers),
    activeLayerId: store.activeLayerId,
  };
}

function applySnapshot(s: Snapshot) {
  applying = true;
  store.map = { ...s.map };
  store.buildings = deepClone(s.buildings);
  store.layers = deepClone(s.layers);
  store.regions = deepClone(s.regions);
  store.markers = deepClone(s.markers);
  store.activeLayerId = s.activeLayerId;
  // 清除选中，避免引用到已不存在的对象
  store.selection.type = 'none';
  store.selection.id = null;
  applying = false;
}

/** 在会改状态的操作之前调用 */
export function pushHistory(label = '') {
  if (applying) return;
  undoStack.push(takeSnapshot(label));
  if (undoStack.length > MAX_HISTORY) undoStack.shift();
  // 任何新操作清空 redo
  redoStack.length = 0;
}

export function undo(): boolean {
  if (undoStack.length === 0) return false;
  const current = takeSnapshot('__current__');
  const target = undoStack.pop()!;
  redoStack.push(current);
  applySnapshot(target);
  return true;
}

export function redo(): boolean {
  if (redoStack.length === 0) return false;
  const current = takeSnapshot('__current__');
  const target = redoStack.pop()!;
  undoStack.push(current);
  applySnapshot(target);
  return true;
}

export function clearHistory() {
  undoStack.length = 0;
  redoStack.length = 0;
}

export function canUndo() {
  return undoStack.length > 0;
}
export function canRedo() {
  return redoStack.length > 0;
}

/* ============================================================
 * 合并连续的同类操作（如拖动建筑过程中产生大量 update）
 *
 * 用法：
 *   beginCoalesce('drag building xxx');
 *   // ... 拖动期间多次调用 updateBuilding(...)
 *   endCoalesce();
 *
 * 在 begin 时压一份快照，在 begin~end 期间忽略所有 pushHistory 调用。
 * ========================================================== */

let coalesceDepth = 0;

export function beginCoalesce(label = '') {
  if (coalesceDepth === 0) {
    pushHistory(label);
  }
  coalesceDepth++;
}

export function endCoalesce() {
  if (coalesceDepth > 0) coalesceDepth--;
}

export function isCoalescing() {
  return coalesceDepth > 0;
}

/** 替代 pushHistory：合并模式下不再额外入栈 */
export function pushHistoryIfNotCoalescing(label = '') {
  if (coalesceDepth > 0) return;
  pushHistory(label);
}

function deepClone<T>(o: T): T {
  return JSON.parse(JSON.stringify(o)) as T;
}
