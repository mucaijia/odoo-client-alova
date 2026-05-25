/**
 * Alova 多平台适配器自动选择
 *
 * 根据运行时环境自动选择最合适的 alova 请求适配器：
 *   - Fetch 适配器    → 浏览器原生 fetch（alova 内置 adapterFetch）
 *   - XHR 适配器      → 浏览器 XMLHttpRequest（@alova/adapter-xhr）
 *   - Axios 适配器    → Node.js / 通用场景（axios，需单独安装）
 *   - UniApp 适配器   → uni-app 跨端框架（@alova/adapter-uniapp）
 *   - Taro 适配器     → Taro 跨端框架（@alova/adapter-taro，需单独安装）
 *
 * 检测优先级：Taro > UniApp > Fetch > XHR > Axios
 */

import type { AlovaRequestAdapter, RequestElements } from 'alova';

// ---------------------------------------------------------------------------
// 类型定义
// ---------------------------------------------------------------------------

/** 支持的客户端类型 */
export type ClientType = 'fetch' | 'xhr' | 'axios' | 'uniapp' | 'taro';

/** resolveAdapter 的可选配置 */
export interface AlovaAdapterOptions {
  /** 强制指定适配器类型，跳过自动检测 */
  type?: ClientType;
  /** 是否在控制台输出检测日志，默认 false */
  debug?: boolean;
}

// 内部使用的适配器泛型（不关心具体的 RequestConfig / Response / ResponseHeader 泛参）
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyAdapter = AlovaRequestAdapter<any, any, any>;

// ---------------------------------------------------------------------------
// 运行时客户端检测
// ---------------------------------------------------------------------------

/**
 * 检测当前运行环境
 *
 * 策略（按优先级）：
 *  1. Taro   — 全局 `Taro` 对象，或 `process.env.TARO_ENV`
 *  2. UniApp — 全局 `uni` 对象
 *  3. Fetch  — 浏览器 + 原生 fetch 可用
 *  4. XHR    — 浏览器 + XMLHttpRequest（极旧浏览器降级）
 *  5. Axios  — 兜底（Node.js / 未知环境）
 */
export function detectClient(): ClientType {
  const g = globalThis as Record<string, unknown>;

  // 1. Taro —— 优先级最高（可能模拟 window）
  if (typeof g.Taro !== 'undefined') {
    return 'taro';
  }
  if (
    typeof process !== 'undefined' &&
    (process.env as Record<string, string | undefined> | undefined)?.TARO_ENV
  ) {
    return 'taro';
  }

  // 2. UniApp
  if (typeof g.uni !== 'undefined') {
    return 'uniapp';
  }

  // 3. 浏览器 Fetch（现代浏览器）
  if (typeof window !== 'undefined' && typeof g.fetch === 'function') {
    return 'fetch';
  }

  // 4. 浏览器 XHR（降级）
  if (typeof XMLHttpRequest !== 'undefined') {
    return 'xhr';
  }

  // 5. 兜底 → Node.js / 未知环境
  return 'axios';
}

// ---------------------------------------------------------------------------
// 适配器工厂（懒加载以避免打包无关依赖）
// ---------------------------------------------------------------------------

/**
 * Fetch 适配器 (alova 内置)
 *
 * 使用 alova 的 adapterFetch，底层为浏览器原生 fetch。
 */
function createFetchAdapter(): AnyAdapter {
  /* eslint-disable @typescript-eslint/no-require-imports */
  // alova v3 将 fetch 适配器发布在 `alova/adapter/fetch`
  const adapterFetch = require('alova/adapter/fetch') as {
    default: (options?: { customFetch?: typeof fetch }) => AnyAdapter;
  };
  /* eslint-enable @typescript-eslint/no-require-imports */
  return adapterFetch.default();
}

/**
 * XHR 适配器 (@alova/adapter-xhr)
 *
 * 基于 XMLHttpRequest，兼容旧浏览器或需要监听上传/下载进度时使用。
 */
function createXhrAdapter(): AnyAdapter {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { xhrRequestAdapter } = require('@alova/adapter-xhr') as {
    xhrRequestAdapter: (options?: Record<string, unknown>) => AnyAdapter;
  };
  /* eslint-enable @typescript-eslint/no-require-imports */
  return xhrRequestAdapter();
}

/**
 * UniApp 适配器 (@alova/adapter-uniapp)
 *
 * 底层使用 uni.request，覆盖 H5 / 微信小程序 / App 等 uni-app 生态。
 * 注意：uniappRequestAdapter 导出时已经是实例化的常量，无需再次调用。
 */
function createUniappAdapter(): AnyAdapter {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { uniappRequestAdapter } = require('@alova/adapter-uniapp') as {
    uniappRequestAdapter: AnyAdapter;
  };
  /* eslint-enable @typescript-eslint/no-require-imports */
  return uniappRequestAdapter;
}

/**
 * Taro 适配器 (@alova/adapter-taro)
 *
 * 底层使用 Taro.request，支持微信/支付宝/百度等多端小程序。
 * 注意：taroRequestAdapter 导出时已经是实例化的常量，无需再次调用。
 *
 * ⚠️ 使用前需安装依赖：
 *   npm install @alova/adapter-taro
 */
function createTaroAdapter(): AnyAdapter {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { taroRequestAdapter } = require('@alova/adapter-taro') as {
    taroRequestAdapter: AnyAdapter;
  };
  /* eslint-enable @typescript-eslint/no-require-imports */
  return taroRequestAdapter;
}

/**
 * Axios 适配器（自定义桥接）
 *
 * 将 axios 包装为 alova 的 Adapter 接口，适用于 Node.js 及其他通用 JS 环境。
 * axios 本身不随本库安装，如果运行时未找到 axios 会给出友好提示。
 *
 * ⚠️ 使用前需安装依赖：
 *   npm install axios
 */
function createAxiosAdapter(): AnyAdapter {
  // axios 是可选依赖，整个函数使用 any 以兼容无类型声明的场景
  // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-require-imports
  const axios: any = require('axios');

  const adapter = ((elements: RequestElements) => {
    const { url, type, headers, data } = elements;

    const axiosPromise = axios.default({
      url,
      method: type,
      headers: headers as Record<string, string>,
      data,
      validateStatus: () => true,
    });

    return {
      response: () => axiosPromise.then((res: Record<string, unknown>) => res.data),
      headers: () => axiosPromise.then((res: Record<string, unknown>) => res.headers),
      abort: () => {
        /* axios 通过 CancelToken 取消，此处仅标记 */
      },
    };
  }) as unknown as AnyAdapter;

  return adapter;
}

// ---------------------------------------------------------------------------
// 适配器注册表
// ---------------------------------------------------------------------------

export const adapterFactories: Record<ClientType, () => AnyAdapter> = {
  fetch: createFetchAdapter,
  xhr: createXhrAdapter,
  axios: createAxiosAdapter,
  uniapp: createUniappAdapter,
  taro: createTaroAdapter,
};

// ---------------------------------------------------------------------------
// 公开 API
// ---------------------------------------------------------------------------

/**
 * 自动检测运行环境并返回对应的 alova 请求适配器。
 *
 * @example
 * ```ts
 * import { createAlova } from 'alova';
 * import { resolveAdapter } from './utils/alova';
 *
 * const alovaInst = createAlova({
 *   requestAdapter: resolveAdapter(),
 *   // ...
 * });
 *
 * // 强制指定类型
 * const adapter = resolveAdapter({ type: 'xhr', debug: true });
 * ```
 */
export function resolveAdapter(options: AlovaAdapterOptions = {}): AnyAdapter {
  const { type, debug = false } = options;

  const clientType: ClientType = type ?? detectClient();

  if (debug) {
    console.log(`[alova-adapter] detected client: "${clientType}"`);
  }

  const factory = adapterFactories[clientType];

  if (!factory) {
    throw new Error(
      `[alova-adapter] Unsupported client type: "${clientType}". ` +
        `Supported: ${Object.keys(adapterFactories).join(', ')}`,
    );
  }

  try {
    return factory();
  } catch (error) {
    const msg = (error as Error)?.message ?? String(error);

    // 针对 axios / taro 等可选依赖给出安装提示
    if (
      (clientType === 'axios' && msg.includes("Cannot find module 'axios'")) ||
      msg.includes("Cannot find module 'axios'")
    ) {
      throw new Error(
        '[alova-adapter] Axios adapter requires "axios" to be installed.\n' +
          '  Run: npm install axios',
        { cause: error },
      );
    }
    if (
      (clientType === 'taro' && msg.includes("Cannot find module '@alova/adapter-taro'")) ||
      msg.includes("Cannot find module '@alova/adapter-taro'")
    ) {
      throw new Error(
        '[alova-adapter] Taro adapter requires "@alova/adapter-taro" to be installed.\n' +
          '  Run: npm install @alova/adapter-taro',
        { cause: error },
      );
    }

    throw new Error(
      `[alova-adapter] Failed to create adapter for "${clientType}".\n` +
        `  Error: ${msg}`,
      { cause: error },
    );
  }
}

/**
 * 便捷函数：根据指定类型直接创建适配器
 *
 * @example
 * ```ts
 * const adapter = createAdapter('axios');
 * ```
 */
export function createAdapter(type: ClientType): AnyAdapter {
  return resolveAdapter({ type });
}
