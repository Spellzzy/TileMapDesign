import { exportProject } from '@/store';

/** 导出项目 JSON（业务主用） */
export function exportProjectJson(): string {
  const data = exportProject();
  return JSON.stringify(data, null, 2);
}

/** 触发浏览器下载 */
export function downloadText(filename: string, text: string, mime = 'application/json') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
