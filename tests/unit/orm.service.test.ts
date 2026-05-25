import { describe, it, expect, vi, beforeEach } from "vitest";

import { OrmService } from "../../src/services/orm.service.js";

import type { JsonRpcClient } from "../../src/clients/jsonrpc.client.js";
import type { XmlRpcClient } from "../../src/clients/xmlrpc.client.js";
import type { AuthService } from "../../src/services/auth.service.js";
import type { OdooConfig, OdooSession } from "../../src/types/index.js";

// ─── Mocks ────────────────────────────────────────────────────────────────────

const mockSession: OdooSession = {
  uid: 2,
  db: "test-db",
  username: "admin@test.com",
};

const mockJsonRpc = {
  callKw: vi.fn(),
  call: vi.fn(),
  searchRead: vi.fn(),
} as unknown as JsonRpcClient;

const mockXmlRpc = {
  executeKw: vi.fn(),
} as unknown as XmlRpcClient;

const mockAuth = {
  requireSession: vi.fn(() => mockSession),
  getSession: vi.fn(() => mockSession),
} as unknown as AuthService;

const baseConfig: OdooConfig = {
  url: "http://localhost:8018",
  db: "test-db",
  username: "odoo",
  password: "odoo",
  protocol: "jsonrpc",
  version: 19,
};

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("OrmService", () => {
  let orm: OrmService;

  beforeEach(() => {
    vi.clearAllMocks();
    orm = new OrmService(baseConfig, mockAuth, mockJsonRpc, mockXmlRpc);
  });

  describe("searchRead", () => {
    it("calls JSON-RPC callKw with search_read method", async () => {
      const fakeRecords = [{ id: 1, name: "Acme" }];
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue(
        fakeRecords,
      );

      const result = await orm.searchRead(
        "res.partner",
        [["is_company", "=", true]],
        {
          fields: ["name"],
          limit: 10,
        },
      );

      expect(mockJsonRpc.callKw).toHaveBeenCalledWith(
        "res.partner",
        "search_read",
        [[["is_company", "=", true]]],
        expect.objectContaining({
          fields: ["name"],
          limit: 10,
        }),
      );
      expect(result).toEqual(fakeRecords);
    });

    it("returns empty array when no records found", async () => {
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue([]);

      const result = await orm.searchRead("res.partner");
      expect(result).toEqual([]);
    });
  });

  describe("read", () => {
    it("reads records by ids", async () => {
      const fakeRecords = [
        { id: 1, name: "Acme" },
        { id: 2, name: "Globex" },
      ];
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue(
        fakeRecords,
      );

      const result = await orm.read("res.partner", [1, 2], {
        fields: ["name"],
      });

      expect(mockJsonRpc.callKw).toHaveBeenCalledWith(
        "res.partner",
        "read",
        [[1, 2]],
        expect.objectContaining({ fields: ["name"] }),
      );
      expect(result).toEqual(fakeRecords);
    });
  });

  describe("readOne", () => {
    it("returns the first record for a given id", async () => {
      const fakeRecord = { id: 5, name: "Umbrella Corp" };
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue([
        fakeRecord,
      ]);

      const result = await orm.readOne("res.partner", 5, { fields: ["name"] });
      expect(result).toEqual(fakeRecord);
    });

    it("throws OdooNotFoundError when record does not exist", async () => {
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue([]);

      await expect(orm.readOne("res.partner", 9999)).rejects.toMatchObject({
        name: "OdooNotFoundError",
      });
    });
  });

  describe("create", () => {
    it("creates a record and returns its id", async () => {
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue(42);

      const id = await orm.create("res.partner", { name: "New Partner" });

      expect(id).toBe(42);
      expect(mockJsonRpc.callKw).toHaveBeenCalledWith(
        "res.partner",
        "create",
        [{ name: "New Partner" }],
        expect.any(Object),
      );
    });
  });

  describe("write", () => {
    it("updates records and returns true", async () => {
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue(true);

      const result = await orm.write("res.partner", [1, 2], { active: false });
      expect(result).toBe(true);
    });
  });

  describe("unlink", () => {
    it("deletes records and returns true", async () => {
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue(true);

      const result = await orm.unlink("res.partner", [7]);
      expect(result).toBe(true);
    });
  });

  describe("search", () => {
    it("returns a list of ids", async () => {
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue([
        1, 2, 3,
      ]);

      const ids = await orm.search("res.partner", [["active", "=", true]]);
      expect(ids).toEqual([1, 2, 3]);
    });
  });

  describe("searchCount", () => {
    it("returns the record count", async () => {
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue(42);

      const count = await orm.searchCount("res.partner", [
        ["is_company", "=", true],
      ]);
      expect(count).toBe(42);
    });
  });

  describe("paginate", () => {
    it("yields pages until exhausted", async () => {
      const page1 = [
        { id: 1, name: "A" },
        { id: 2, name: "B" },
      ];
      const page2 = [{ id: 3, name: "C" }];

      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>)
        .mockResolvedValueOnce(page1)
        .mockResolvedValueOnce(page2);

      const pages: unknown[][] = [];
      for await (const page of orm.paginate("res.partner", [], {
        pageSize: 2,
      })) {
        pages.push(page);
      }

      expect(pages).toHaveLength(2);
      expect(pages[0]).toEqual(page1);
      expect(pages[1]).toEqual(page2);
    });
  });

  describe("createMany", () => {
    it("creates multiple records", async () => {
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue([
        10, 11, 12,
      ]);

      const ids = await orm.createMany("res.partner", [
        { name: "A" },
        { name: "B" },
        { name: "C" },
      ]);
      expect(ids).toEqual([10, 11, 12]);
    });
  });

  describe("XML-RPC Protocol", () => {
    beforeEach(() => {
      const xmlConfig: OdooConfig = { ...baseConfig, protocol: "xmlrpc" };
      orm = new OrmService(xmlConfig, mockAuth, mockJsonRpc, mockXmlRpc);
    });

    it("calls xmlRpc.executeKw for searchRead", async () => {
      (mockXmlRpc.executeKw as ReturnType<typeof vi.fn>).mockResolvedValue([
        { id: 1 },
      ]);
      await orm.searchRead("res.partner");
      expect(mockXmlRpc.executeKw).toHaveBeenCalledWith(
        "test-db",
        2,
        "odoo",
        "res.partner",
        "search_read",
        [[]],
        {
          context: {},
          fields: [],
          limit: 0,
          offset: 0,
          order: "",
        },
      );
    });
  });

  describe("Odoo Version Variations", () => {
    it("uses legacy searchRead for Odoo < 16", async () => {
      const v15Config: OdooConfig = { ...baseConfig, version: 15 };
      orm = new OrmService(v15Config, mockAuth, mockJsonRpc, mockXmlRpc);

      const mockResult = { records: [{ id: 1 }] };
      (mockJsonRpc.searchRead as ReturnType<typeof vi.fn>).mockResolvedValue(
        mockResult,
      );

      const result = await orm.searchRead("res.partner");
      expect(result).toEqual(mockResult.records);
      expect(mockJsonRpc.searchRead).toHaveBeenCalled();
    });

    it("uses positional args for nameSearch on Odoo 19+", async () => {
      const v19Config: OdooConfig = { ...baseConfig, version: 19 };
      orm = new OrmService(v19Config, mockAuth, mockJsonRpc, mockXmlRpc);
      await orm.nameSearch("res.partner", "Acme");
      expect(mockJsonRpc.callKw).toHaveBeenCalledWith(
        "res.partner",
        "name_search",
        ["Acme", []],
        expect.any(Object),
      );
    });

    it("uses kwargs for nameSearch on Odoo <= 18", async () => {
      const v18Config: OdooConfig = { ...baseConfig, version: 18 };
      orm = new OrmService(v18Config, mockAuth, mockJsonRpc, mockXmlRpc);
      await orm.nameSearch("res.partner", "Acme");
      expect(mockJsonRpc.callKw).toHaveBeenCalledWith(
        "res.partner",
        "name_search",
        [],
        expect.objectContaining({ name: "Acme", args: [] }),
      );
    });
  });

  describe("Error Fallbacks", () => {
    it("falls back to sequential create in createMany if batch fails", async () => {
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>)
        .mockRejectedValueOnce(new Error("Batch failed"))
        .mockResolvedValueOnce(10)
        .mockResolvedValueOnce(11);

      const ids = await orm.createMany("res.partner", [
        { name: "A" },
        { name: "B" },
      ]);
      expect(ids).toEqual([10, 11]);
      // First call (batch) failed, then 2 individual calls
      expect(mockJsonRpc.callKw).toHaveBeenCalledTimes(3);
    });
  });

  describe("copy", () => {
    it("duplicates a record and returns the new id", async () => {
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue(99);

      const id = await orm.copy("res.partner", 1, { name: "Copy of Acme" });

      expect(id).toBe(99);
      expect(mockJsonRpc.callKw).toHaveBeenCalledWith(
        "res.partner",
        "copy",
        [1, { name: "Copy of Acme" }],
        expect.any(Object),
      );
    });

    it("copies with empty defaults", async () => {
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue(42);
      expect(await orm.copy("res.partner", 5)).toBe(42);
    });
  });

  describe("fieldsGet", () => {
    it("returns field definitions for a model", async () => {
      const fields = { name: { type: "char", string: "Name", required: true } };
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue(fields);

      const result = await orm.fieldsGet("res.partner");

      expect(result).toEqual(fields);
      expect(mockJsonRpc.callKw).toHaveBeenCalledWith(
        "res.partner",
        "fields_get",
        [[]],
        expect.any(Object),
      );
    });

    it("passes attributes when provided", async () => {
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue({});
      await orm.fieldsGet("res.partner", ["string", "type"]);
      expect(mockJsonRpc.callKw).toHaveBeenCalledWith(
        "res.partner",
        "fields_get",
        [["string", "type"]],
        expect.any(Object),
      );
    });
  });

  describe("defaultGet", () => {
    it("returns default values for given fields", async () => {
      const defaults = { active: true, company_id: 1 };
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue(defaults);

      const result = await orm.defaultGet("res.partner", ["active", "company_id"]);

      expect(result).toEqual(defaults);
      expect(mockJsonRpc.callKw).toHaveBeenCalledWith(
        "res.partner",
        "default_get",
        [["active", "company_id"]],
        expect.any(Object),
      );
    });
  });

  describe("nameGet", () => {
    it("returns display names for ids", async () => {
      const displayNames: [number, string][] = [
        [1, "Acme Corp"],
        [2, "Globex"],
      ];
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue(displayNames);

      const result = await orm.nameGet("res.partner", [1, 2]);

      expect(result).toEqual(displayNames);
      expect(mockJsonRpc.callKw).toHaveBeenCalledWith(
        "res.partner",
        "name_get",
        [[1, 2]],
        expect.any(Object),
      );
    });
  });

  describe("nameCreate", () => {
    it("creates a record by name and returns [id, name]", async () => {
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue([
        42,
        "New Partner",
      ]);

      const result = await orm.nameCreate("res.partner", "New Partner");

      expect(result).toEqual([42, "New Partner"]);
      expect(mockJsonRpc.callKw).toHaveBeenCalledWith(
        "res.partner",
        "name_create",
        ["New Partner"],
        expect.any(Object),
      );
    });
  });

  describe("onchange", () => {
    it("triggers onchange and returns value/domain/warning", async () => {
      const onchangeResult = {
        value: { name: "Updated" },
        domain: { partner_id: [] },
        warning: {},
      };
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue(onchangeResult);

      const result = await orm.onchange(
        "res.partner",
        { name: "Test" },
        "parent_id",
        {},
      );

      expect(result).toEqual(onchangeResult);
      expect(mockJsonRpc.callKw).toHaveBeenCalledWith(
        "res.partner",
        "onchange",
        [{ name: "Test" }, "parent_id", {}],
        expect.any(Object),
      );
    });
  });

  describe("readGroup", () => {
    it("performs a grouped aggregation query", async () => {
      const groups = [
        { country_id: [1, "China"], country_id_count: 10 },
        { country_id: [2, "USA"], country_id_count: 5 },
      ];
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue(groups);

      const result = await orm.readGroup(
        "res.partner",
        [],
        ["display_name"],
        ["country_id"],
        { limit: 10 },
      );

      expect(result).toEqual(groups);
      expect(mockJsonRpc.callKw).toHaveBeenCalledWith(
        "res.partner",
        "read_group",
        [[], ["display_name"], ["country_id"]],
        expect.objectContaining({ limit: 10, lazy: true }),
      );
    });
  });

  describe("webSearchRead", () => {
    it("calls web_search_read and returns records with length", async () => {
      const webResult = { records: [{ id: 1, name: "A" }], length: 1 };
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue(webResult);

      const result = await orm.webSearchRead("res.partner", [], ["name"]);

      expect(result).toEqual(webResult);
      expect(mockJsonRpc.callKw).toHaveBeenCalledWith(
        "res.partner",
        "web_search_read",
        [[], ["name"]],
        expect.objectContaining({ offset: 0, limit: 80 }),
      );
    });
  });

  describe("webRead", () => {
    it("calls web_read with specification", async () => {
      const records = [{ id: 1, name: "Test" }];
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue(records);

      const result = await orm.webRead(
        "res.partner",
        [1],
        ["name"],
        { parent_id: { fields: ["name"] } },
      );

      expect(result).toEqual(records);
      expect(mockJsonRpc.callKw).toHaveBeenCalledWith(
        "res.partner",
        "web_read",
        [[1], ["name"]],
        expect.objectContaining({
          specification: { parent_id: { fields: ["name"] } },
        }),
      );
    });
  });

  describe("webReadGroup", () => {
    it("calls web_read_group and returns groups with length", async () => {
      const webGroups = { groups: [{ id: 1 }], length: 5 };
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue(webGroups);

      const result = await orm.webReadGroup(
        "res.partner",
        [],
        [],
        ["category_id"],
        { limit: 20 },
      );

      expect(result).toEqual(webGroups);
      expect(mockJsonRpc.callKw).toHaveBeenCalledWith(
        "res.partner",
        "web_read_group",
        [[], [], ["category_id"]],
        expect.objectContaining({ limit: 20, lazy: true }),
      );
    });
  });

  describe("webSave", () => {
    it("creates a record via web_save (id=null)", async () => {
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue(55);

      const id = await orm.webSave("res.partner", null, { name: "New" });

      expect(id).toBe(55);
      expect(mockJsonRpc.callKw).toHaveBeenCalledWith(
        "res.partner",
        "web_save",
        [null, { name: "New" }],
        expect.any(Object),
      );
    });

    it("updates a record via web_save (id=5)", async () => {
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue(5);

      const id = await orm.webSave("res.partner", 5, { name: "Updated" });

      expect(id).toBe(5);
      expect(mockJsonRpc.callKw).toHaveBeenCalledWith(
        "res.partner",
        "web_save",
        [5, { name: "Updated" }],
        expect.any(Object),
      );
    });
  });

  describe("getViews", () => {
    it("returns view definitions", async () => {
      const views = { form: { fields: {} } };
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue(views);

      const result = await orm.getViews("res.partner", [
        [false, "form"],
        [false, "tree"],
      ]);

      expect(result).toEqual(views);
      expect(mockJsonRpc.callKw).toHaveBeenCalledWith(
        "res.partner",
        "get_views",
        [[[false, "form"], [false, "tree"]]],
        expect.objectContaining({ toolbar: false, load_filters: false }),
      );
    });
  });

  describe("loadViews", () => {
    it("loads multiple views at once", async () => {
      const loaded = { form: { arch: "<form/>" }, tree: { arch: "<tree/>" } };
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue(loaded);

      const result = await orm.loadViews("res.partner", [
        [false, "form"],
        [false, "tree"],
      ]);

      expect(result).toEqual(loaded);
      expect(mockJsonRpc.callKw).toHaveBeenCalledWith(
        "res.partner",
        "load_views",
        [[[false, "form"], [false, "tree"]], {}],
        expect.any(Object),
      );
    });
  });

  describe("exportData", () => {
    it("exports data and returns datas array", async () => {
      const exportResult = { datas: [["Acme", "acme@test.com"]] };
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue(exportResult);

      const result = await orm.exportData("res.partner", ["name", "email"], true);

      expect(result).toEqual(exportResult);
      expect(mockJsonRpc.callKw).toHaveBeenCalledWith(
        "res.partner",
        "export_data",
        [["name", "email"], true],
        expect.any(Object),
      );
    });
  });

  describe("importData", () => {
    it("imports data and returns ids", async () => {
      const importResult = { ids: [1, 2, 3] };
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue(importResult);

      const result = await orm.importData(
        "res.partner",
        ["name", "email"],
        [
          ["A", "a@test.com"],
          ["B", "b@test.com"],
        ],
        { headers: false, separator: ";" },
      );

      expect(result).toEqual(importResult);
      expect(mockJsonRpc.callKw).toHaveBeenCalledWith(
        "res.partner",
        "import_data",
        [
          ["name", "email"],
          [
            ["A", "a@test.com"],
            ["B", "b@test.com"],
          ],
        ],
        expect.objectContaining({ headers: false, separator: ";" }),
      );
    });

    it("uses default import options", async () => {
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue({ ids: [1] });
      await orm.importData("res.partner", ["name"], [["C"]]);
      expect(mockJsonRpc.callKw).toHaveBeenCalledWith(
        "res.partner",
        "import_data",
        [["name"], [["C"]]],
        expect.objectContaining({
          headers: true,
          quoting: '"',
          separator: ",",
        }),
      );
    });
  });

  describe("checkAccessRights", () => {
    it("returns true when user has access", async () => {
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue(true);

      const result = await orm.checkAccessRights("res.partner", "write");

      expect(result).toBe(true);
      expect(mockJsonRpc.callKw).toHaveBeenCalledWith(
        "res.partner",
        "check_access_rights",
        ["write", true],
        expect.any(Object),
      );
    });

    it("passes raiseException=false for silent check", async () => {
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue(false);
      expect(
        await orm.checkAccessRights("res.partner", "create", false),
      ).toBe(false);
    });
  });

  describe("checkAccessRule", () => {
    it("checks record-level access rules", async () => {
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue(null);

      await orm.checkAccessRule("res.partner", "write", [1, 2]);

      expect(mockJsonRpc.callKw).toHaveBeenCalledWith(
        "res.partner",
        "check_access_rule",
        ["write", [1, 2]],
        expect.any(Object),
      );
    });
  });

  describe("callMethod", () => {
    it("calls an arbitrary model method via callKw", async () => {
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue("ok");

      const result = await orm.callMethod("res.partner", "action_archive", []);

      expect(result).toBe("ok");
      expect(mockJsonRpc.callKw).toHaveBeenCalledWith(
        "res.partner",
        "action_archive",
        [],
        expect.any(Object),
      );
    });

    it("passes kwargs to the model method", async () => {
      (mockJsonRpc.callKw as ReturnType<typeof vi.fn>).mockResolvedValue(true);
      await orm.callMethod(
        "res.partner",
        "custom_action",
        [1, 2],
        { notify: true },
        { lang: "zh_CN" },
      );
      expect(mockJsonRpc.callKw).toHaveBeenCalledWith(
        "res.partner",
        "custom_action",
        [1, 2],
        expect.objectContaining({ notify: true }),
      );
    });
  });
});
