import { createAlova } from 'alova';

import { resolveAdapter } from './alova_adapter.js';

/**
 * 获取 baseURL
 * Vite 项目从 import.meta.env 读取，其他项目可替换此处逻辑
 */
function getBaseURL(): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const env = (import.meta as any).env;
    if (env?.VITE_API_BASE_URL) {
      return String(env.VITE_API_BASE_URL);
    }
  } catch {
    // import.meta 不可用时忽略
  }
  return '';
}

/**
 * 从 UniApp 本地存储读取 token（仅 UniApp 环境有效）
 */
function getUniToken(): string | null {
  const g = globalThis as Record<string, unknown>;
  if (typeof g.uni === 'undefined') {
    return null;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const token = (g.uni as any).getStorageSync('token');
    return typeof token === 'string' ? token : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// 创建 alova 实例
// ---------------------------------------------------------------------------
export const alova = createAlova({
  baseURL: getBaseURL(),
  timeout: 8000,
  requestAdapter: resolveAdapter(),

  // ---------- 请求前拦截 ----------
  beforeRequest(method) {
    // UniApp 环境：自动附加 token
    const token = getUniToken();
    if (token) {
      method.config.headers = {
        ...method.config.headers,
        Authorization: `Bearer ${token}`,
      };
    }
  },

  // ---------- 响应处理（自动适配各平台返回格式） ----------
  async responded(response) {
    // 1) 浏览器原生 Response（Fetch / XHR 适配器）
    if (typeof Response !== 'undefined' && response instanceof Response) {
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      return response.json();
    }

    // 2) UniApp / Taro 小程序响应：{ statusCode, data, header }
    if (
      response &&
      typeof response === 'object' &&
      'statusCode' in response
    ) {
      const r = response as { statusCode: number; data: unknown };
      if (r.statusCode < 200 || r.statusCode >= 300) {
        throw new Error(`HTTP ${r.statusCode}`);
      }
      return r.data;
    }

    // 3) 兜底：Axios 适配器等已处理好，直接透传
    return response;
  },
});
