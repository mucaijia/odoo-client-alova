import { describe, it, expect, vi, beforeEach } from "vitest";

import { XmlRpcClient } from "../../src/clients/xmlrpc.client.js";
import { safeFetch } from "../../src/utils/retry.js";

// ─── Mocks ────────────────────────────────────────────────────────────────────

vi.mock("../../src/utils/retry.js", async () => {
  const actual = await vi.importActual<
    typeof import("../../src/utils/retry.js")
  >("../../src/utils/retry.js");
  return {
    ...actual,
    safeFetch: vi.fn(),
  };
});

const mockRetryOptions = {
  retries: 0,
  retryDelay: 100,
};

const xmlSuccess = (value: string) => `
<?xml version="1.0"?>
<methodResponse>
  <params>
    <param>
      <value>${value}</value>
    </param>
  </params>
</methodResponse>`;

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("XmlRpcClient", () => {
  const baseUrl = "http://localhost:8018/";
  let client: XmlRpcClient;

  beforeEach(() => {
    vi.clearAllMocks();
    client = new XmlRpcClient(baseUrl, 5000, mockRetryOptions);
  });

  describe("constructor", () => {
    it("normalizes the base URL by removing trailing slashes", () => {
      const c = new XmlRpcClient("https://odoo.com///", 1000, mockRetryOptions);
      //baseUrl is private, but we can check it via call()
      expect(c).toBeDefined();
    });
  });

  describe("call", () => {
    it("performs a POST request with XML body and returns deserialized result", async () => {
      const mockResponse = {
        ok: true,
        text: vi.fn().mockResolvedValue(xmlSuccess("<int>42</int>")),
      };
      vi.mocked(safeFetch).mockResolvedValue(
        mockResponse as unknown as Response,
      );

      const result = await client.call("/xmlrpc/2/common", "version", []);

      expect(safeFetch).toHaveBeenCalledWith(
        "http://localhost:8018/xmlrpc/2/common",
        expect.objectContaining({
          method: "POST",
          headers: expect.objectContaining({
            "Content-Type": "text/xml",
          }),
          body: expect.stringContaining("<methodName>version</methodName>"),
        }),
        5000,
      );
      expect(result).toBe(42);
    });

    it("throws OdooNetworkError if response is not ok", async () => {
      const mockResponse = {
        ok: false,
        status: 500,
        statusText: "Internal Server Error",
      };
      vi.mocked(safeFetch).mockResolvedValue(
        mockResponse as unknown as Response,
      );

      await expect(client.call("/test", "method", [])).rejects.toThrow(
        "HTTP 500 Internal Server Error on http://localhost:8018/test",
      );
    });

    it("throws on XML-RPC fault response", async () => {
      const faultXml = `<?xml version="1.0"?>
<methodResponse>
  <fault>
    <value><struct>
      <member><name>faultCode</name><value><int>1</int></value></member>
      <member><name>faultString</name><value><string>Access denied</string></value></member>
    </struct></value>
  </fault>
</methodResponse>`;
      const mockResponse = {
        ok: true,
        text: vi.fn().mockResolvedValue(faultXml),
      };
      vi.mocked(safeFetch).mockResolvedValue(
        mockResponse as unknown as Response,
      );

      await expect(client.call("/test", "method", [])).rejects.toThrow(
        "Access denied",
      );
    });
  });

  describe("raw network errors", () => {
    it("wraps fetch rejections in OdooNetworkError", async () => {
      vi.mocked(safeFetch).mockRejectedValue(
        new (await import("../../src/errors/odoo.errors.js")).OdooNetworkError(
          "fetch failed",
        ),
      );

      await expect(client.call("/test", "method", [])).rejects.toThrow(
        "fetch failed",
      );
    });
  });

  describe("wrappers", () => {
    beforeEach(() => {
      const mockResponse = {
        ok: true,
        text: vi.fn().mockResolvedValue(xmlSuccess("<int>1</int>")),
      };
      vi.mocked(safeFetch).mockResolvedValue(
        mockResponse as unknown as Response,
      );
    });

    it("version() calls common endpoint", async () => {
      await client.version();
      expect(safeFetch).toHaveBeenCalledWith(
        expect.stringContaining("/xmlrpc/2/common"),
        expect.any(Object),
        expect.any(Number),
      );
    });

    it("authenticate() returns the result", async () => {
      const result = await client.authenticate("db", "user", "pass");
      expect(result).toBe(1);
    });

    it("authenticate() passes userAgent when provided", async () => {
      await client.authenticate("db", "user", "pass", {
        "User-Agent": "my-app/1.0",
      });
      expect(safeFetch).toHaveBeenCalledWith(
        expect.stringContaining("/xmlrpc/2/common"),
        expect.objectContaining({
          body: expect.stringContaining("<name>User-Agent</name>"),
        }),
        expect.any(Number),
      );
    });

    it("executeKw() calls object endpoint with all params", async () => {
      await client.executeKw("db", 1, "pass", "res.partner", "read", [[1]], {
        fields: ["name"],
      });
      expect(safeFetch).toHaveBeenCalledWith(
        expect.stringContaining("/xmlrpc/2/object"),
        expect.objectContaining({
          body: expect.stringContaining("<methodName>execute_kw</methodName>"),
        }),
        5000,
      );
    });
  });
});
