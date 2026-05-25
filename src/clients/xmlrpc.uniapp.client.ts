import { createAlova } from 'alova';

import { OdooNetworkError } from "../errors/odoo.errors.js";
import { resolveAdapter } from "../utils/alova_adapter.js";
import { withRetry, type RetryOptions } from "../utils/retry.js";
import {
  serialiseXmlRpc,
  deserialiseXmlRpc,
  type XmlRpcValue,
} from "../utils/xmlrpc.serialiser.js";

export class XmlRpcClient {
  private readonly baseUrl: string;
  private readonly timeout: number;
  private readonly retryOptions: RetryOptions;

  /** 客户端专属的 alova 实例（跨平台适配器） */
  private readonly alova: ReturnType<typeof createAlova>;

  constructor(baseUrl: string, timeout: number, retryOptions: RetryOptions) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.timeout = timeout;
    this.retryOptions = retryOptions;

    // 创建独立的 alova 实例，复用全局适配器检测逻辑
    this.alova = createAlova({
      baseURL: "",
      timeout: this.timeout,
      requestAdapter: resolveAdapter(),

      // 响应处理：统一各平台响应格式为文本，HTTP 错误抛出 OdooNetworkError
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      async responded(response: any, method) {
        // 1) 浏览器原生 Response（Fetch / XHR 适配器）
        if (typeof Response !== "undefined" && response instanceof Response) {
          if (!response.ok) {
            throw new OdooNetworkError(
              `HTTP ${response.status} ${response.statusText} on ${method.url}`,
            );
          }
          return response.text();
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
          };
          if (r.statusCode < 200 || r.statusCode >= 300) {
            throw new OdooNetworkError(`HTTP ${r.statusCode} on ${method.url}`);
          }
          return r.data as string;
        }

        // 3) 兜底：Axios 适配器等已处理好，直接透传
        return response;
      },
    });
  }

  // ─── Core call ────────────────────────────────────────────────────────────

  async call<T extends XmlRpcValue = XmlRpcValue>(
    endpoint: "/xmlrpc/2/common" | "/xmlrpc/2/object" | string,
    method: string,
    params: XmlRpcValue[],
  ): Promise<T> {
    const url = `${this.baseUrl}${endpoint}`;
    const body = serialiseXmlRpc(method, params);

    return withRetry(async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const m: any = this.alova.Post(url, body, {
        headers: {
          "Content-Type": "text/xml",
          Accept: "text/xml",
        },
      });

      const xml = (await m) as string;
      return (await deserialiseXmlRpc(xml)) as T;
    }, this.retryOptions);
  }

  // ─── /xmlrpc/2/common ────────────────────────────────────────────────────

  /** Returns server version info */
  async version(): Promise<Record<string, unknown>> {
    return this.call("/xmlrpc/2/common", "version", []) as Promise<
      Record<string, unknown>
    >;
  }

  /**
   * Authenticates and returns the user's numeric uid.
   * Returns `false` if credentials are wrong.
   */
  async authenticate(
    db: string,
    username: string,
    password: string,
    userAgent: Record<string, unknown> = {},
  ): Promise<number | false> {
    const result = await this.call<number | false>(
      "/xmlrpc/2/common",
      "authenticate",
      [db, username, password, userAgent as XmlRpcValue],
    );
    return result;
  }

  // ─── /xmlrpc/2/object ────────────────────────────────────────────────────

  /**
   * Calls an ORM method on a model.
   * This is the XML-RPC equivalent of JSON-RPC's call_kw.
   */
  async executeKw<T extends XmlRpcValue = XmlRpcValue>(
    db: string,
    uid: number,
    password: string,
    model: string,
    method: string,
    args: XmlRpcValue[],
    kwargs: Record<string, XmlRpcValue> = {},
  ): Promise<T> {
    return this.call<T>("/xmlrpc/2/object", "execute_kw", [
      db,
      uid,
      password,
      model,
      method,
      args,
      kwargs,
    ]);
  }
}
