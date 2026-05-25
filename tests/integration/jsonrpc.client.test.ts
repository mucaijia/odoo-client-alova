/**
 * Integration tests for JsonRpcClient.
 * Uses vitest + a lightweight fetch mock to simulate Odoo's HTTP responses.
 * No real Odoo instance required.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

import { JsonRpcClient } from "../../src/clients/jsonrpc.client.js";
import {
  OdooAuthenticationError,
  OdooRpcError,
  OdooNetworkError,
} from "../../src/errors/odoo.errors.js";

// ─── Fetch mock helpers ───────────────────────────────────────────────────────

function mockFetch(body: unknown, status = 200) {
  return vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? "OK" : "Error",
    headers: { get: () => null },
    json: () => Promise.resolve(body),
  });
}

function mockFetchFailure(error: Error) {
  return vi.fn().mockRejectedValue(error);
}

const BASE_URL = "http://localhost:8018";
const RETRY_OPTS = { retries: 2, retryDelay: 10 };

function makeClient() {
  return new JsonRpcClient(BASE_URL, 5000, RETRY_OPTS);
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("JsonRpcClient", () => {
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  describe("call", () => {
    it("returns result on a successful response", async () => {
      globalThis.fetch = mockFetch({
        jsonrpc: "2.0",
        id: 1,
        result: [1, 2, 3],
      });
      const client = makeClient();
      const result = await client.call("/web/dataset/call_kw", {});
      expect(result).toEqual([1, 2, 3]);
    });

    it("throws OdooAuthenticationError on access-denied RPC error", async () => {
      globalThis.fetch = mockFetch({
        jsonrpc: "2.0",
        id: 1,
        error: {
          code: 100,
          message: "Access denied",
          data: {
            exception_type: "odoo.exceptions.AccessDenied",
            message: "Wrong login/password",
            name: "odoo.exceptions.AccessDenied",
            debug: "",
            arguments: [],
          },
        },
      });

      const client = makeClient();
      await expect(
        client.call("/web/session/authenticate", {}),
      ).rejects.toBeInstanceOf(OdooAuthenticationError);
    });

    it("throws OdooRpcError on generic server errors", async () => {
      globalThis.fetch = mockFetch({
        jsonrpc: "2.0",
        id: 1,
        error: {
          code: 200,
          message: "Server error",
          data: {
            exception_type: "werkzeug.exceptions.InternalServerError",
            message: "Boom",
            name: "InternalServerError",
            debug: "Traceback...",
            arguments: [],
          },
        },
      });

      const client = makeClient();
      await expect(
        client.call("/web/dataset/call_kw", {}),
      ).rejects.toBeInstanceOf(OdooRpcError);
    });

    it("throws OdooNetworkError on non-ok HTTP responses", async () => {
      globalThis.fetch = mockFetch({ error: "bad gateway" }, 502);
      const client = makeClient();
      await expect(
        client.call("/web/dataset/call_kw", {}),
      ).rejects.toBeInstanceOf(OdooNetworkError);
    });

    it("retries on network failure and resolves", async () => {
      let calls = 0;
      globalThis.fetch = vi.fn().mockImplementation(() => {
        calls++;
        if (calls < 3) {
          return Promise.reject(new TypeError("fetch failed"));
        }
        return Promise.resolve({
          ok: true,
          status: 200,
          headers: { get: () => null },
          json: () =>
            Promise.resolve({ jsonrpc: "2.0", id: 1, result: "done" }),
        });
      });

      const client = makeClient();
      const result = await client.call("/web/dataset/call_kw", {});
      expect(result).toBe("done");
      expect(calls).toBe(3);
    });

    it("throws after exhausting all retries", async () => {
      globalThis.fetch = mockFetchFailure(new TypeError("fetch failed"));
      const client = makeClient();
      await expect(
        client.call("/web/dataset/call_kw", {}),
      ).rejects.toBeInstanceOf(OdooNetworkError);
    });
  });

  describe("callKw", () => {
    it("sends correct JSON-RPC body structure", async () => {
      let capturedBody: unknown;
      globalThis.fetch = vi.fn().mockImplementation((_url, opts) => {
        capturedBody = JSON.parse(opts.body as string);
        return Promise.resolve({
          ok: true,
          status: 200,
          headers: { get: () => null },
          json: () => Promise.resolve({ jsonrpc: "2.0", id: 1, result: [42] }),
        });
      });

      const client = makeClient();
      await client.callKw("res.partner", "search", [[]], { limit: 5 });

      expect(capturedBody).toMatchObject({
        jsonrpc: "2.0",
        method: "call",
        params: {
          model: "res.partner",
          method: "search",
          args: [[]],
          kwargs: { limit: 5 },
        },
      });
    });
  });

  describe("serviceCall", () => {
    it("sends correct service/method/args payload to /jsonrpc", async () => {
      let capturedBody: unknown;
      globalThis.fetch = vi.fn().mockImplementation((_url, opts) => {
        capturedBody = JSON.parse(opts.body as string);
        return Promise.resolve({
          ok: true,
          status: 200,
          headers: { get: () => null },
          json: () =>
            Promise.resolve({
              jsonrpc: "2.0",
              id: 1,
              result: ["en_US", "zh_CN"],
            }),
        });
      });

      const client = makeClient();
      const result = await client.serviceCall("db", "list_lang", []);

      expect(result).toEqual(["en_US", "zh_CN"]);
      expect(capturedBody).toMatchObject({
        jsonrpc: "2.0",
        method: "call",
        params: { service: "db", method: "list_lang", args: [] },
      });
    });

    it("passes positional args in the payload", async () => {
      let capturedBody: unknown;
      globalThis.fetch = vi.fn().mockImplementation((_url, opts) => {
        capturedBody = JSON.parse(opts.body as string);
        return Promise.resolve({
          ok: true,
          status: 200,
          headers: { get: () => null },
          json: () =>
            Promise.resolve({ jsonrpc: "2.0", id: 1, result: "18.0" }),
        });
      });

      const client = makeClient();
      await client.serviceCall("common", "version", []);

      expect(capturedBody).toMatchObject({
        params: { service: "common", method: "version", args: [] },
      });
    });
  });

  describe("rawCall", () => {
    it("POSTs a plain JSON body without JSON-RPC wrapping", async () => {
      let capturedBody: unknown;
      let capturedUrl: string = "";
      globalThis.fetch = vi.fn().mockImplementation((url, opts) => {
        capturedUrl = url as string;
        capturedBody = JSON.parse(opts.body as string);
        return Promise.resolve({
          ok: true,
          status: 200,
          headers: { get: () => null },
          json: () =>
            Promise.resolve({ result: ["db1", "db2"] }),
        });
      });

      const client = makeClient();
      const result = await client.rawCall("/web/database/get_list", {});

      expect(result).toEqual({ result: ["db1", "db2"] });
      expect(capturedUrl).toBe("http://localhost:8018/web/database/get_list");
      expect(capturedBody).toEqual({});
      // rawCall does NOT wrap in jsonrpc/method/id
      expect(capturedBody).not.toHaveProperty("jsonrpc");
    });

    it("passes request body parameters correctly", async () => {
      let capturedBody: unknown;
      globalThis.fetch = vi.fn().mockImplementation((_url, opts) => {
        capturedBody = JSON.parse(opts.body as string);
        return Promise.resolve({
          ok: true,
          status: 200,
          headers: { get: () => null },
          json: () =>
            Promise.resolve({ result: true }),
        });
      });

      const client = makeClient();
      await client.rawCall("/web/database/db_exist", {
        params: { name: "test-db" },
      });

      expect(capturedBody).toEqual({ params: { name: "test-db" } });
    });

    it("throws OdooNetworkError on non-ok response", async () => {
      globalThis.fetch = mockFetch({ error: "server down" }, 503);
      const client = makeClient();
      await expect(
        client.rawCall("/web/database/list", {}),
      ).rejects.toBeInstanceOf(OdooNetworkError);
    });

    it("captures set-cookie from raw response", async () => {
      globalThis.fetch = vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          headers: {
            get: (h: string) =>
              h === "set-cookie" ? "session_id=raw123; Path=/" : null,
          },
          json: () => Promise.resolve({ result: true }),
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          headers: { get: () => null },
          json: () => Promise.resolve({ jsonrpc: "2.0", id: 2, result: "ok" }),
        });

      const client = makeClient();
      await client.rawCall("/web/database/create", {
        params: { master_pwd: "x", name: "db" },
      });

      // Subsequent call should include the cookie
      let cookieHeader = "";
      globalThis.fetch = vi.fn().mockImplementation((_url, opts) => {
        cookieHeader = (opts.headers as Record<string, string>)["Cookie"] || "";
        return Promise.resolve({
          ok: true,
          status: 200,
          headers: { get: () => null },
          json: () => Promise.resolve({ jsonrpc: "2.0", id: 3, result: "ok" }),
        });
      });

      await client.call("/web/dataset/call_kw", {});
      expect(cookieHeader).toBe("session_id=raw123");
    });
  });

  describe("session handling", () => {
    it("stores and forwards session cookies", async () => {
      let capturedHeaders: Record<string, string> = {};

      globalThis.fetch = vi
        .fn()
        // First call: returns a set-cookie header
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          headers: {
            get: (h: string) =>
              h === "set-cookie" ? "session_id=abc123; Path=/" : null,
          },
          json: () =>
            Promise.resolve({ jsonrpc: "2.0", id: 1, result: { uid: 2 } }),
        })
        // Second call: we capture the Cookie header
        .mockImplementationOnce((_url, opts) => {
          capturedHeaders = opts.headers as Record<string, string>;
          return Promise.resolve({
            ok: true,
            status: 200,
            headers: { get: () => null },
            json: () => Promise.resolve({ jsonrpc: "2.0", id: 2, result: [] }),
          });
        });

      const client = makeClient();
      await client.call("/web/session/authenticate", {});
      await client.call("/web/dataset/call_kw", {});

      expect(capturedHeaders["Cookie"]).toBe("session_id=abc123");
    });

    it("clearSession removes stored cookies", () => {
      const client = makeClient();
      client.setSessionCookies("session_id=xyz");
      client.clearSession();
      // Accessing private field via cast for test purposes
      expect(
        (client as unknown as Record<string, string>)["sessionCookies"],
      ).toBe("");
    });
  });
});
