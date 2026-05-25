import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

import {
  OdooAuthenticationError,
  OdooNetworkError,
  OdooTimeoutError,
  OdooNotFoundError,
  createOdooError,
  OdooRpcError,
  OdooValidationError,
  OdooAccessError,
  OdooError,
} from "../../src/errors/odoo.errors.js";
import {
  withRetry,
  withTimeout,
  safeFetch,
} from "../../src/utils/retry.js";

describe("withRetry", () => {
  const opts = { retries: 3, retryDelay: 10 };

  it("resolves immediately on success", async () => {
    const fn = vi.fn().mockResolvedValue("ok");
    expect(await withRetry(fn, opts)).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("retries on network error and eventually resolves", async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new OdooNetworkError("timeout"))
      .mockRejectedValueOnce(new OdooNetworkError("timeout"))
      .mockResolvedValue("ok");

    expect(await withRetry(fn, opts)).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("does NOT retry OdooAuthenticationError", async () => {
    const fn = vi.fn().mockRejectedValue(new OdooAuthenticationError());

    await expect(withRetry(fn, opts)).rejects.toBeInstanceOf(
      OdooAuthenticationError,
    );
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("throws after max retries", async () => {
    const fn = vi.fn().mockRejectedValue(new OdooNetworkError("down"));

    await expect(withRetry(fn, opts)).rejects.toBeInstanceOf(OdooNetworkError);
    expect(fn).toHaveBeenCalledTimes(4); // 1 initial + 3 retries
  });

  it("calls onRetry callback on each retry", async () => {
    const onRetry = vi.fn();
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new OdooNetworkError("a"))
      .mockResolvedValue("ok");

    await withRetry(fn, { ...opts, onRetry });
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onRetry).toHaveBeenCalledWith(1, expect.any(OdooNetworkError));
  });
});

describe("createOdooError", () => {
  it("maps AccessDenied to OdooAuthenticationError", () => {
    const err = createOdooError(100, "Access denied", {
      exception_type: "odoo.exceptions.AccessDenied",
      message: "Wrong login/password",
      name: "odoo.exceptions.AccessDenied",
      debug: "",
      arguments: [],
    });
    expect(err).toBeInstanceOf(OdooAuthenticationError);
  });

  it("maps AccessError to OdooAccessError", () => {
    const err = createOdooError(200, "Access error", {
      exception_type: "odoo.exceptions.AccessError",
      message: "No access rights",
      name: "odoo.exceptions.AccessError",
      debug: "",
      arguments: [],
    });
    expect(err).toBeInstanceOf(OdooAccessError);
  });

  it("maps ValidationError to OdooValidationError", () => {
    const err = createOdooError(200, "Validation", {
      exception_type: "odoo.exceptions.ValidationError",
      message: "Field is required",
      name: "odoo.exceptions.ValidationError",
      debug: "",
      arguments: [],
    });
    expect(err).toBeInstanceOf(OdooValidationError);
  });

  it("defaults to OdooRpcError for unknown exception types", () => {
    const err = createOdooError(500, "Server error", {
      exception_type: "some.unknown.Exception",
      message: "Boom",
      name: "some.unknown.Exception",
      debug: "",
      arguments: [],
    });
    expect(err).toBeInstanceOf(OdooRpcError);
  });

  it("maps MissingError to OdooNotFoundError", () => {
    const err = createOdooError(200, "Record missing", {
      exception_type: "odoo.exceptions.MissingError",
      message: "Record does not exist",
      name: "odoo.exceptions.MissingError",
      debug: "",
      arguments: [],
      context: { model: "res.partner" },
    });
    expect(err).toBeInstanceOf(OdooNotFoundError);
    expect(err.message).toContain("res.partner");
  });

  it("maps UserError to OdooValidationError", () => {
    const err = createOdooError(200, "User error", {
      exception_type: "odoo.exceptions.UserError",
      message: "Cannot delete",
      name: "odoo.exceptions.UserError",
      debug: "",
      arguments: [],
    });
    expect(err).toBeInstanceOf(OdooValidationError);
  });

  it("includes debug info in OdooRpcError", () => {
    const err = createOdooError(500, "Server error", {
      exception_type: "werkzeug.exceptions.InternalServerError",
      message: "Boom",
      name: "InternalServerError",
      debug: "Traceback (most recent call last)...",
      arguments: [],
    });
    expect(err).toBeInstanceOf(OdooRpcError);
    expect((err as OdooRpcError).debug).toBe("Traceback (most recent call last)...");
    expect((err as OdooRpcError).data).toBeDefined();
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// withTimeout
// ──────────────────────────────────────────────────────────────────────────────

describe("withTimeout", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("resolves immediately when promise finishes before timeout", async () => {
    const promise = Promise.resolve("done");
    const result = await withTimeout(promise, 5000);
    expect(result).toBe("done");
  });

  it("rejects with OdooTimeoutError when timeout expires", async () => {
    // Create a never-resolving promise
    const promise = new Promise(() => {
      /* never settles */
    });

    const timeoutPromise = withTimeout(promise, 1000);

    // Fast-forward timers
    vi.advanceTimersByTime(1000);

    await expect(timeoutPromise).rejects.toBeInstanceOf(OdooTimeoutError);
    await expect(timeoutPromise).rejects.toMatchObject({
      message: "Request timed out after 1000ms",
      timeoutMs: 1000,
    });
  });

  it("clears the timeout when promise resolves", async () => {
    const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");
    const promise = Promise.resolve("ok");
    await withTimeout(promise, 5000);
    expect(clearTimeoutSpy).toHaveBeenCalled();
    clearTimeoutSpy.mockRestore();
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// safeFetch
// ──────────────────────────────────────────────────────────────────────────────

describe("safeFetch", () => {
  it("returns response on success", async () => {
    const mockResponse = new Response("ok", { status: 200 });
    vi.spyOn(globalThis, "fetch").mockResolvedValue(mockResponse);

    const result = await safeFetch("http://test/api", {}, 5000);

    expect(result.ok).toBe(true);
    vi.mocked(globalThis.fetch).mockRestore();
  });

  it("wraps network errors in OdooNetworkError", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(
      new TypeError("fetch failed"),
    );

    await expect(
      safeFetch("http://test/api", {}, 5000),
    ).rejects.toBeInstanceOf(OdooNetworkError);

    vi.mocked(globalThis.fetch).mockRestore();
  });

  it("propagates OdooTimeoutError from withTimeout", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(
      () => new Promise(() => {}),
    );

    vi.useFakeTimers();

    const fetchPromise = safeFetch("http://test/api", {}, 500);
    vi.advanceTimersByTime(500);

    await expect(fetchPromise).rejects.toBeInstanceOf(OdooTimeoutError);

    vi.useRealTimers();
    vi.mocked(globalThis.fetch).mockRestore();
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// Error class instantiation
// ──────────────────────────────────────────────────────────────────────────────

describe("OdooError subclasses", () => {
  it("OdooError stores code and name", () => {
    const err = new OdooError("generic", "GEN_001");
    expect(err.code).toBe("GEN_001");
    expect(err.name).toBe("OdooError");
    expect(err.message).toBe("generic");
  });

  it("OdooRpcError exposes exceptionType and debug", () => {
    const data = {
      name: "Test",
      debug: "traceback",
      message: "msg",
      arguments: [],
      exception_type: "test.exception",
    };
    const err = new OdooRpcError("rpc error", 200, data);
    expect(err.rpcCode).toBe(200);
    expect(err.exceptionType).toBe("test.exception");
    expect(err.debug).toBe("traceback");
  });

  it("OdooNetworkError stores optional cause", () => {
    const cause = new Error("original");
    const err = new OdooNetworkError("net error", cause);
    expect(err.cause).toBe(cause);
    expect(err.name).toBe("OdooNetworkError");
  });

  it("OdooTimeoutError stores timeoutMs", () => {
    const err = new OdooTimeoutError(3000);
    expect(err.timeoutMs).toBe(3000);
    expect(err.message).toContain("3000ms");
  });

  it("OdooSessionExpiredError has default message", async () => {
    const err = new (await import("../../src/errors/odoo.errors.js")).OdooSessionExpiredError();
    expect(err.message).toBe("Session expired — re-authenticate");
  });

  it("OdooAccessError stores optional model", () => {
    const err = new OdooAccessError("No access", "res.partner");
    expect(err.model).toBe("res.partner");
    expect(err.name).toBe("OdooAccessError");
  });

  it("OdooValidationError stores optional fields", () => {
    const err = new OdooValidationError("Invalid", ["name", "email"]);
    expect(err.fields).toEqual(["name", "email"]);
  });

  it("OdooNotFoundError formats message with model and id", async () => {
    const { OdooNotFoundError } = await import("../../src/errors/odoo.errors.js");
    const singleErr = new OdooNotFoundError("res.partner", 42);
    expect(singleErr.message).toBe("Record(s) not found: res.partner(42)");

    const multiErr = new OdooNotFoundError("res.partner", [1, 2, 3]);
    expect(multiErr.message).toBe("Record(s) not found: res.partner(1, 2, 3)");
  });

  it("OdooConfigError stores message", async () => {
    const { OdooConfigError } = await import("../../src/errors/odoo.errors.js");
    const err = new OdooConfigError("url is required");
    expect(err.message).toBe("url is required");
    expect(err.code).toBe("CONFIG_ERROR");
  });
});
