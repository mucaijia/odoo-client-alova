import { createAlova } from 'alova';

import { createOdooError, OdooNetworkError } from "../errors/odoo.errors.js";
import { resolveAdapter } from "../utils/alova_adapter.js";
import { withRetry, type RetryOptions } from "../utils/retry.js";

import type {
  JsonRpcRequest,
  JsonRpcResponse,
  JsonRpcParams,
} from "../types/index.js";

let _idCounter = 1;

export class JsonRpcClient {
  private readonly baseUrl: string;
  private readonly timeout: number;
  private readonly retryOptions: RetryOptions;
  private readonly version: number;

  /** 客户端专属的 alova 实例（跨平台适配器 + 自动处理 cookie 与 Odoo 错误） */
  private readonly alova: ReturnType<typeof createAlova>;

  // 通过闭包变量在 alova 钩子与类方法间共享 cookie 状态
  private _sessionCookies: string = "";

  constructor(
    baseUrl: string,
    timeout: number,
    retryOptions: RetryOptions,
    version: number = 19,
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.timeout = timeout;
    this.retryOptions = retryOptions;
    this.version = version;

    // 闭包桥：alova 钩子函数通过此对象读写 _sessionCookies
    const state = {
      _instance: this,
      get cookies(): string {
        return this._instance._sessionCookies;
      },
      set cookies(val: string) {
        this._instance._sessionCookies = val;
      },
    };

    // 创建独立的 alova 实例，使用与全局一致的适配器检测逻辑
    this.alova = createAlova({
      baseURL: "",
      timeout: this.timeout,
      requestAdapter: resolveAdapter(),

      // 请求前自动附加 session cookie
      beforeRequest(method) {
        if (state.cookies) {
          method.config.headers = {
            ...method.config.headers,
            Cookie: state.cookies,
          };
        }
      },

      // 响应处理：提取 Set-Cookie、统一各平台响应格式、抛出 OdooNetworkError
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      async responded(response: any, method) {
        // 1) 浏览器原生 Response（Fetch / XHR 适配器）
        if (typeof Response !== "undefined" && response instanceof Response) {
          const setCookie = response.headers.get("set-cookie");
          if (setCookie) {
            state.cookies = setCookie
              .split(",")
              .map((c) => c.split(";")[0]!.trim())
              .join("; ");
          }
          if (!response.ok) {
            throw new OdooNetworkError(
              `HTTP ${response.status} ${response.statusText} on ${method.url}`,
            );
          }
          return response.json();
        }

        // 2) UniApp / Taro 小程序响应：{ statusCode, data, header }
        if (
          response &&
          typeof response === "object" &&
          "statusCode" in response
        ) {
          const r = response as {
            statusCode: number;
            data: unknown;
            header?: Record<string, string>;
          };
          const respHeaders = r.header || {};
          const setCookie =
            respHeaders["set-cookie"] || respHeaders["Set-Cookie"];
          if (setCookie) {
            state.cookies = setCookie
              .split(",")
              .map((c) => c.split(";")[0]!.trim())
              .join("; ");
          }
          if (r.statusCode < 200 || r.statusCode >= 300) {
            throw new OdooNetworkError(`HTTP ${r.statusCode} on ${method.url}`);
          }
          return r.data;
        }

        // 3) 兜底：Axios 适配器等已处理好，直接透传
        return response;
      },
    });
  }

  // ---------- Cookie 存取 ----------

  get sessionCookies(): string {
    return this._sessionCookies;
  }

  // ─── Core call ────────────────────────────────────────────────────────────

  async call<T = unknown>(path: string, params: JsonRpcParams): Promise<T> {
    const body: JsonRpcRequest = {
      jsonrpc: "2.0",
      method: "call",
      id: _idCounter++,
      params,
    };

    const url = `${this.baseUrl}${path}`;

    return withRetry(async () => {
      const method = this.alova.Post(url, body, {
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        credentials: "include",
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any);

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const json = (await method) as any as JsonRpcResponse<T>;

      if (json.error) {
        throw createOdooError(
          json.error.code,
          json.error.message,
          json.error.data,
        );
      }

      return json.result as T;
    }, this.retryOptions);
  }

  // ─── Convenience wrappers ─────────────────────────────────────────────────

  /** /web/session/authenticate */
  async sessionAuthenticate<T>(params: JsonRpcParams): Promise<T> {
    return this.call<T>("/web/session/authenticate", params);
  }

  /**
   * Standard ORM calls via call_kw.
   * - Odoo ≤16: `/web/dataset/call_kw`
   * - Odoo 17+: `/web/dataset/call_kw/{model}/{method}`
   */
  async callKw<T>(
    model: string,
    method: string,
    args: unknown[],
    kwargs: Record<string, unknown> = {},
  ): Promise<T> {
    const path =
      this.version >= 16
        ? `/web/dataset/call_kw/${model}/${method}`
        : "/web/dataset/call_kw";

    return this.call<T>(path, {
      model,
      method,
      args,
      kwargs,
    });
  }

  /**
   * Dedicated search_read endpoint (Odoo ≤16 only).
   * On Odoo 17+ this endpoint no longer exists; use callKw('search_read') instead.
   */
  async searchRead<T>(params: JsonRpcParams): Promise<T> {
    return this.call<T>("/web/dataset/search_read", params);
  }

  /** Generic path — for advanced / custom controller calls */
  async callPath<T>(path: string, params: JsonRpcParams): Promise<T> {
    return this.call<T>(path, params);
  }

  setSessionCookies(cookies: string): void {
    this._sessionCookies = cookies;
  }

  clearSession(): void {
    this._sessionCookies = "";
  }
}
