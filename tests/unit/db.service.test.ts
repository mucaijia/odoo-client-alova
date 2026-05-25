import { describe, it, expect, vi, beforeEach } from "vitest";

import { OdooNetworkError } from "../../src/errors/odoo.errors.js";
import { DbService } from "../../src/services/db.service.js";

import type { JsonRpcClient } from "../../src/clients/jsonrpc.client.js";

// ─── Mocks ────────────────────────────────────────────────────────────────────

const mockJsonRpc = {
  rawCall: vi.fn(),
  serviceCall: vi.fn(),
} as unknown as JsonRpcClient;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeService() {
  return new DbService(mockJsonRpc);
}

function mockRawResult<T>(result: T) {
  (mockJsonRpc.rawCall as ReturnType<typeof vi.fn>).mockResolvedValue({
    result,
  });
}

function mockRawError(error: string) {
  (mockJsonRpc.rawCall as ReturnType<typeof vi.fn>).mockResolvedValue({
    error,
  });
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("DbService", () => {
  let db: DbService;

  beforeEach(() => {
    vi.clearAllMocks();
    db = makeService();
  });

  // ── Query ─────────────────────────────────────────────────────────────────

  describe("list", () => {
    it("returns database list from /web/database/get_list (Odoo 15+)", async () => {
      mockRawResult(["db1", "db2", "db3"]);

      const result = await db.list();

      expect(result).toEqual(["db1", "db2", "db3"]);
      expect(mockJsonRpc.rawCall).toHaveBeenCalledWith(
        "/web/database/get_list",
        {},
      );
    });

    it("falls back to /web/database/list when get_list returns no result array", async () => {
      (mockJsonRpc.rawCall as ReturnType<typeof vi.fn>)
        .mockResolvedValueOnce({ result: null }) // get_list returns null
        .mockResolvedValueOnce({ result: ["legacy-db"] }); // list fallback

      const result = await db.list();

      expect(result).toEqual(["legacy-db"]);
      expect(mockJsonRpc.rawCall).toHaveBeenCalledTimes(2);
      expect(mockJsonRpc.rawCall).toHaveBeenNthCalledWith(
        2,
        "/web/database/list",
        {},
      );
    });

    it("throws when list fallback returns error", async () => {
      (mockJsonRpc.rawCall as ReturnType<typeof vi.fn>)
        .mockResolvedValueOnce({ error: "not found" })
        .mockResolvedValueOnce({ error: "server error" });

      await expect(db.list()).rejects.toBeInstanceOf(OdooNetworkError);
    });
  });

  describe("dbExist", () => {
    it("returns true when database exists", async () => {
      mockRawResult(true);

      const result = await db.dbExist("test-db");

      expect(result).toBe(true);
      expect(mockJsonRpc.rawCall).toHaveBeenCalledWith(
        "/web/database/db_exist",
        { params: { name: "test-db" } },
      );
    });

    it("returns false when database does not exist", async () => {
      mockRawResult(false);
      expect(await db.dbExist("missing-db")).toBe(false);
    });

    it("throws when db name is empty", async () => {
      await expect(db.dbExist("")).rejects.toBeInstanceOf(OdooNetworkError);
    });

    it("throws when db name is falsy", async () => {
      await expect(db.dbExist(null as unknown as string)).rejects.toBeInstanceOf(
        OdooNetworkError,
      );
    });
  });

  describe("listLang", () => {
    it("returns installed language codes", async () => {
      (mockJsonRpc.serviceCall as ReturnType<typeof vi.fn>).mockResolvedValue([
        "en_US",
        "zh_CN",
        "fr_FR",
      ]);

      const result = await db.listLang();

      expect(result).toEqual(["en_US", "zh_CN", "fr_FR"]);
      expect(mockJsonRpc.serviceCall).toHaveBeenCalledWith(
        "db",
        "list_lang",
        [],
      );
    });
  });

  describe("serverVersion", () => {
    it("returns the server version string", async () => {
      (mockJsonRpc.serviceCall as ReturnType<typeof vi.fn>).mockResolvedValue(
        "18.0",
      );

      const result = await db.serverVersion();

      expect(result).toBe("18.0");
      expect(mockJsonRpc.serviceCall).toHaveBeenCalledWith(
        "db",
        "server_version",
        [],
      );
    });
  });

  describe("listCountries", () => {
    it("returns available country data", async () => {
      const countries = [
        { code: "cn", name: "China" },
        { code: "us", name: "United States" },
      ];
      (mockJsonRpc.serviceCall as ReturnType<typeof vi.fn>).mockResolvedValue(
        countries,
      );

      const result = await db.listCountries();

      expect(result).toEqual(countries);
      expect(mockJsonRpc.serviceCall).toHaveBeenCalledWith(
        "db",
        "list_countries",
        [],
      );
    });
  });

  describe("stats", () => {
    it("returns monitoring info for a database", async () => {
      const statsData = { size: "100MB", users: 5 };
      mockRawResult(statsData);

      const result = await db.stats("master", "test-db");

      expect(result).toEqual(statsData);
      expect(mockJsonRpc.rawCall).toHaveBeenCalledWith(
        "/web/database/stats",
        { params: { master_pwd: "master", name: "test-db" } },
      );
    });

    it("returns empty object when stats result is missing", async () => {
      mockRawResult(null);
      expect(await db.stats("master", "test-db")).toEqual({});
    });

    it("throws when masterPwd is empty", async () => {
      await expect(db.stats("", "test-db")).rejects.toBeInstanceOf(
        OdooNetworkError,
      );
    });

    it("throws when db is empty", async () => {
      await expect(db.stats("master", "")).rejects.toBeInstanceOf(
        OdooNetworkError,
      );
    });
  });

  // ── Manage ─────────────────────────────────────────────────────────────────

  describe("create", () => {
    it("creates a database and returns true", async () => {
      mockRawResult(true);

      const result = await db.create("master", "new-db", { demo: true, lang: "zh_CN" });

      expect(result).toBe(true);
      expect(mockJsonRpc.rawCall).toHaveBeenCalledWith(
        "/web/database/create",
        {
          params: {
            master_pwd: "master",
            name: "new-db",
            demo: true,
            lang: "zh_CN",
            user_password: "master",
            country_code: "cn",
          },
        },
      );
    });

    it("uses default options when not provided", async () => {
      mockRawResult(true);

      await db.create("master", "new-db");

      const [, callArgs] = (mockJsonRpc.rawCall as ReturnType<typeof vi.fn>).mock.calls[0];
      expect(callArgs.params).toMatchObject({
        demo: false,
        lang: "en_US",
        country_code: "cn",
      });
    });

    it("returns false when result is missing", async () => {
      mockRawResult(null);
      expect(await db.create("master", "db")).toBe(false);
    });

    it("throws when masterPwd is empty", async () => {
      await expect(db.create("", "db")).rejects.toBeInstanceOf(OdooNetworkError);
    });
  });

  describe("duplicate", () => {
    it("duplicates a database and returns true", async () => {
      mockRawResult(true);

      const result = await db.duplicate("master", "src-db", "dst-db", {
        neutralize: true,
      });

      expect(result).toBe(true);
      expect(mockJsonRpc.rawCall).toHaveBeenCalledWith(
        "/web/database/duplicate",
        {
          params: {
            master_pwd: "master",
            name_orig: "src-db",
            name: "dst-db",
            neutralize: true,
          },
        },
      );
    });

    it("throws when sourceDb is empty", async () => {
      await expect(
        db.duplicate("master", "", "dst"),
      ).rejects.toBeInstanceOf(OdooNetworkError);
    });

    it("throws when targetDb is empty", async () => {
      await expect(
        db.duplicate("master", "src", ""),
      ).rejects.toBeInstanceOf(OdooNetworkError);
    });
  });

  describe("drop", () => {
    it("drops a database and returns true", async () => {
      mockRawResult(true);

      const result = await db.drop("master", "old-db");

      expect(result).toBe(true);
      expect(mockJsonRpc.rawCall).toHaveBeenCalledWith(
        "/web/database/drop",
        { params: { master_pwd: "master", name: "old-db" } },
      );
    });

    it("throws when db name is empty", async () => {
      await expect(db.drop("master", "")).rejects.toBeInstanceOf(
        OdooNetworkError,
      );
    });
  });

  describe("backup", () => {
    it("backs up a database and returns metadata", async () => {
      const meta = { backup_file: "db.zip", size: 1024 };
      mockRawResult(meta);

      const result = await db.backup("master", "prod-db", "pg_dump");

      expect(result).toEqual(meta);
      expect(mockJsonRpc.rawCall).toHaveBeenCalledWith(
        "/web/database/backup",
        {
          params: {
            master_pwd: "master",
            name: "prod-db",
            backup_format: "pg_dump",
          },
        },
      );
    });

    it("defaults to zip format", async () => {
      mockRawResult({});
      await db.backup("master", "db");
      expect(
        (mockJsonRpc.rawCall as ReturnType<typeof vi.fn>).mock.calls[0][1]
          .params.backup_format,
      ).toBe("zip");
    });

    it("throws when db name is empty", async () => {
      await expect(db.backup("master", "")).rejects.toBeInstanceOf(
        OdooNetworkError,
      );
    });
  });

  describe("restore", () => {
    it("restores a database from backup data", async () => {
      mockRawResult(true);

      const result = await db.restore("master", "db", "base64data==", {
        copy: true,
      });

      expect(result).toBe(true);
      expect(mockJsonRpc.rawCall).toHaveBeenCalledWith(
        "/web/database/restore",
        {
          params: {
            master_pwd: "master",
            name: "db",
            data: "base64data==",
            copy: true,
          },
        },
      );
    });

    it("throws when data is empty", async () => {
      await expect(
        db.restore("master", "db", ""),
      ).rejects.toBeInstanceOf(OdooNetworkError);
    });
  });

  describe("changePassword", () => {
    it("changes the master password and returns true", async () => {
      mockRawResult(true);

      const result = await db.changePassword("old", "new");

      expect(result).toBe(true);
      expect(mockJsonRpc.rawCall).toHaveBeenCalledWith(
        "/web/database/change_password",
        { params: { master_pwd: "old", new_password: "new" } },
      );
    });

    it("throws when newPassword is empty", async () => {
      await expect(
        db.changePassword("old", ""),
      ).rejects.toBeInstanceOf(OdooNetworkError);
    });
  });

  describe("neutralize", () => {
    it("neutralizes a database and returns true", async () => {
      mockRawResult(true);

      const result = await db.neutralize("master", "sensitive-db");

      expect(result).toBe(true);
      expect(mockJsonRpc.rawCall).toHaveBeenCalledWith(
        "/web/database/neutralize",
        { params: { master_pwd: "master", name: "sensitive-db" } },
      );
    });

    it("throws when db name is empty", async () => {
      await expect(
        db.neutralize("master", ""),
      ).rejects.toBeInstanceOf(OdooNetworkError);
    });
  });

  describe("rename", () => {
    it("renames a database via JSON-RPC serviceCall", async () => {
      (mockJsonRpc.serviceCall as ReturnType<typeof vi.fn>).mockResolvedValue(
        true,
      );

      const result = await db.rename("master", "old-name", "new-name");

      expect(result).toBe(true);
      expect(mockJsonRpc.serviceCall).toHaveBeenCalledWith("db", "rename", [
        "master",
        "old-name",
        "new-name",
      ]);
    });

    it("throws when oldName is empty", async () => {
      await expect(
        db.rename("master", "", "new"),
      ).rejects.toBeInstanceOf(OdooNetworkError);
    });

    it("throws when newName is empty", async () => {
      await expect(
        db.rename("master", "old", ""),
      ).rejects.toBeInstanceOf(OdooNetworkError);
    });
  });

  describe("migrateDatabases", () => {
    it("migrates databases via JSON-RPC serviceCall", async () => {
      (mockJsonRpc.serviceCall as ReturnType<typeof vi.fn>).mockResolvedValue(
        true,
      );

      const result = await db.migrateDatabases("master", ["db1", "db2"]);

      expect(result).toBe(true);
      expect(mockJsonRpc.serviceCall).toHaveBeenCalledWith(
        "db",
        "migrate_databases",
        ["master", ["db1", "db2"]],
      );
    });

    it("throws when databases array is empty", async () => {
      await expect(
        db.migrateDatabases("master", []),
      ).rejects.toBeInstanceOf(OdooNetworkError);
    });

    it("throws when masterPwd is empty", async () => {
      await expect(
        db.migrateDatabases("", ["db1"]),
      ).rejects.toBeInstanceOf(OdooNetworkError);
    });
  });

  // ── Error propagation ──────────────────────────────────────────────────────

  describe("error handling", () => {
    it("propagates rawCall errors correctly", async () => {
      mockRawError("Database does not exist");

      await expect(db.dbExist("bad-db")).rejects.toBeInstanceOf(
        OdooNetworkError,
      );
    });

    it("throws on network failure from rawCall", async () => {
      (mockJsonRpc.rawCall as ReturnType<typeof vi.fn>).mockRejectedValue(
        new OdooNetworkError("Connection refused"),
      );

      await expect(db.list()).rejects.toBeInstanceOf(OdooNetworkError);
    });
  });
});
