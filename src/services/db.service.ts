import { JsonRpcClient } from "../clients/jsonrpc.client.js";
import { OdooNetworkError } from "../errors/odoo.errors.js";

// ─── Response types ─────────────────────────────────────────────────────────

/** Result from /web/database/list or /web/database/get_list */
export interface DbListResult {
  result?: string[];
  error?: string;
}

/** Result from /web/database/db_exist */
export interface DbExistResult {
  result?: boolean;
  error?: string;
}

/** Result from /web/database/create / duplicate / drop / change_password */
export interface DbActionResult {
  result?: boolean;
  error?: string;
}

/** Result from /web/database/backup or /web/database/stats */
export interface DbStatsResult {
  result?: Record<string, unknown>;
  error?: string;
}

// ─── Options types ──────────────────────────────────────────────────────────

export interface DbCreateOptions {
  /** Install demo data (default false) */
  demo?: boolean;
  /** Language code e.g. "zh_CN" */
  lang?: string;
  /** Admin user password (falls back to masterPwd if not set) */
  password?: string;
  /** Country code (installs chart of accounts etc.) */
  country_code?: string;
}

export interface DbDuplicateOptions {
  /** Mark as neutralized (removes external data) */
  neutralize?: boolean;
}

export interface DbRestoreOptions {
  /** Create a copy instead of replacing */
  copy?: boolean;
}

// ─── Guards ─────────────────────────────────────────────────────────────────

function requireString(caller: string, key: string, val: unknown): asserts val is string {
  if (!val || typeof val !== "string") {
    throw new OdooNetworkError(`${caller}: "${key}" is required`);
  }
}

function extractResult<T>(data: Record<string, unknown>, caller: string): T {
  if (data.error) {
    throw new OdooNetworkError(`${caller}: ${String(data.error)}`);
  }
  return data.result as T;
}

// ─── Service ────────────────────────────────────────────────────────────────

/**
 * Manages Odoo databases via `/web/database/*` endpoints.
 *
 * These endpoints operate at the **server level** and do **not** require
 * user authentication — only the `masterPwd` (super-admin password).
 */
export class DbService {
  constructor(
    private readonly jsonRpc: JsonRpcClient,
  ) {}

  // ─── Query ────────────────────────────────────────────────────────────────

  /**
   * Returns the list of databases on the server.
   *
   * Odoo ≥ 15 prefers `/web/database/get_list`; falls back to
   * `/web/database/list` for older versions.
   */
  async list(): Promise<string[]> {
    // Try get_list first (Odoo 15+)
    const data = await this.jsonRpc.rawCall<DbListResult>(
      "/web/database/get_list",
      {},
    );
    if (data.result && Array.isArray(data.result)) {
      return data.result;
    }

    // Fallback for older Odoo
    const fallback = await this.jsonRpc.rawCall<DbListResult>(
      "/web/database/list",
      {},
    );
    return extractResult<string[]>(fallback as Record<string, unknown>, "list");
  }

  /**
   * Checks whether a database with the given name exists.
   */
  async dbExist(db: string): Promise<boolean> {
    requireString("dbExist", "db", db);

    const data = await this.jsonRpc.rawCall<DbExistResult>(
      "/web/database/db_exist",
      { params: { name: db } },
    );
    return extractResult<boolean>(data as Record<string, unknown>, "dbExist");
  }

  /**
   * Returns all available language codes installed on the server.
   * Uses the native JSON-RPC `/jsonrpc` endpoint (`service: "db"`).
   */
  async listLang(): Promise<string[]> {
    return this.jsonRpc.serviceCall<string[]>("db", "list_lang", []);
  }

  /**
   * Returns the server version string (e.g. `"18.0"`).
   */
  async serverVersion(): Promise<string> {
    return this.jsonRpc.serviceCall<string>("db", "server_version", []);
  }

  /**
   * Returns available country data for database creation.
   */
  async listCountries(): Promise<Array<{ code: string; name: string }>> {
    return this.jsonRpc.serviceCall<
      Array<{ code: string; name: string }>
    >("db", "list_countries", []);
  }

  /**
   * Returns monitoring / health information for a database.
   */
  async stats(masterPwd: string, db: string): Promise<Record<string, unknown>> {
    requireString("stats", "masterPwd", masterPwd);
    requireString("stats", "db", db);

    const data = await this.jsonRpc.rawCall<DbStatsResult>(
      "/web/database/stats",
      { params: { master_pwd: masterPwd, name: db } },
    );
    return (
      extractResult<Record<string, unknown>>(
        data as Record<string, unknown>,
        "stats",
      ) ?? {}
    );
  }

  // ─── Manage ───────────────────────────────────────────────────────────────

  /**
   * Creates a new database.
   *
   * @param masterPwd  Odoo super-admin / master password
   * @param db         Database name to create
   * @param opts       Optional — demo data, lang, admin password, country
   */
  async create(
    masterPwd: string,
    db: string,
    opts: DbCreateOptions = {},
  ): Promise<boolean> {
    requireString("create", "masterPwd", masterPwd);
    requireString("create", "db", db);

    const data = await this.jsonRpc.rawCall<DbActionResult>(
      "/web/database/create",
      {
        params: {
          master_pwd: masterPwd,
          name: db,
          demo: opts.demo ?? false,
          lang: opts.lang ?? "en_US",
          user_password: opts.password ?? masterPwd,
          country_code: opts.country_code ?? "cn",
        },
      },
    );
    return (
      extractResult<boolean>(data as Record<string, unknown>, "create") ?? false
    );
  }

  /**
   * Duplicates (clones) a database.
   *
   * @param masterPwd  Odoo master password
   * @param sourceDb   Name of the database to copy
   * @param targetDb   Name for the new database
   */
  async duplicate(
    masterPwd: string,
    sourceDb: string,
    targetDb: string,
    opts: DbDuplicateOptions = {},
  ): Promise<boolean> {
    requireString("duplicate", "masterPwd", masterPwd);
    requireString("duplicate", "sourceDb", sourceDb);
    requireString("duplicate", "targetDb", targetDb);

    const data = await this.jsonRpc.rawCall<DbActionResult>(
      "/web/database/duplicate",
      {
        params: {
          master_pwd: masterPwd,
          name_orig: sourceDb,
          name: targetDb,
          neutralize: opts.neutralize ?? false,
        },
      },
    );
    return (
      extractResult<boolean>(data as Record<string, unknown>, "duplicate") ?? false
    );
  }

  /**
   * Drops (deletes) a database permanently.
   */
  async drop(masterPwd: string, db: string): Promise<boolean> {
    requireString("drop", "masterPwd", masterPwd);
    requireString("drop", "db", db);

    const data = await this.jsonRpc.rawCall<DbActionResult>(
      "/web/database/drop",
      { params: { master_pwd: masterPwd, name: db } },
    );
    return (
      extractResult<boolean>(data as Record<string, unknown>, "drop") ?? false
    );
  }

  /**
   * Backs up a database and returns the backup metadata / download info.
   *
   * **Note:** The actual binary download typically happens through a
   * dedicated route. This method triggers the backup process.
   */
  async backup(
    masterPwd: string,
    db: string,
    backupFormat: "zip" | "pg_dump" = "zip",
  ): Promise<Record<string, unknown>> {
    requireString("backup", "masterPwd", masterPwd);
    requireString("backup", "db", db);

    const data = await this.jsonRpc.rawCall<DbActionResult>(
      "/web/database/backup",
      {
        params: {
          master_pwd: masterPwd,
          name: db,
          backup_format: backupFormat,
        },
      },
    );
    return (
      extractResult<Record<string, unknown>>(
        data as Record<string, unknown>,
        "backup",
      ) ?? {}
    );
  }

  /**
   * Restores a database from backup.
   *
   * The `data` parameter should contain the base64-encoded backup file content.
   *
   * @param copy  If `true`, restores as a new database instead of replacing
   */
  async restore(
    masterPwd: string,
    db: string,
    data: string,
    opts: DbRestoreOptions = {},
  ): Promise<boolean> {
    requireString("restore", "masterPwd", masterPwd);
    requireString("restore", "db", db);
    requireString("restore", "data", data);

    const result = await this.jsonRpc.rawCall<DbActionResult>(
      "/web/database/restore",
      {
        params: {
          master_pwd: masterPwd,
          name: db,
          data,
          copy: opts.copy ?? false,
        },
      },
    );
    return (
      extractResult<boolean>(result as Record<string, unknown>, "restore") ?? false
    );
  }

  /**
   * Changes the Odoo master (super-admin) password.
   */
  async changePassword(
    masterPwd: string,
    newPassword: string,
  ): Promise<boolean> {
    requireString("changePassword", "masterPwd", masterPwd);
    requireString("changePassword", "newPassword", newPassword);

    const data = await this.jsonRpc.rawCall<DbActionResult>(
      "/web/database/change_password",
      { params: { master_pwd: masterPwd, new_password: newPassword } },
    );
    return (
      extractResult<boolean>(
        data as Record<string, unknown>,
        "changePassword",
      ) ?? false
    );
  }

  /**
   * Neutralizes a database (removes external / identifying data).
   * Useful for creating anonymised copies.
   */
  async neutralize(masterPwd: string, db: string): Promise<boolean> {
    requireString("neutralize", "masterPwd", masterPwd);
    requireString("neutralize", "db", db);

    const data = await this.jsonRpc.rawCall<DbActionResult>(
      "/web/database/neutralize",
      { params: { master_pwd: masterPwd, name: db } },
    );
    return (
      extractResult<boolean>(data as Record<string, unknown>, "neutralize") ?? false
    );
  }

  /**
   * Renames a database. Requires the master password.
   */
  async rename(
    masterPwd: string,
    oldName: string,
    newName: string,
  ): Promise<boolean> {
    requireString("rename", "masterPwd", masterPwd);
    requireString("rename", "oldName", oldName);
    requireString("rename", "newName", newName);

    return this.jsonRpc.serviceCall<boolean>("db", "rename", [
      masterPwd,
      oldName,
      newName,
    ]);
  }

  /**
   * Migrates one or more databases (runs module upgrades / schema changes).
   * Requires the master password.
   */
  async migrateDatabases(
    masterPwd: string,
    databases: string[],
  ): Promise<boolean> {
    requireString("migrateDatabases", "masterPwd", masterPwd);
    if (!databases.length) {
      throw new OdooNetworkError(
        'migrateDatabases: "databases" must be a non-empty array',
      );
    }

    return this.jsonRpc.serviceCall<boolean>("db", "migrate_databases", [
      masterPwd,
      databases,
    ]);
  }
}
