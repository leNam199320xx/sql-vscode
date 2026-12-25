"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/extension.ts
var extension_exports = {};
__export(extension_exports, {
  activate: () => activate,
  deactivate: () => deactivate
});
module.exports = __toCommonJS(extension_exports);

// src/database/connectionPool.ts
var sql = __toESM(require("mssql"));
var connectionPools = /* @__PURE__ */ new Map();
function getConnectionKey(cfg) {
  return `${cfg.server}:${cfg.port || 1433}:${cfg.database}:${cfg.user}`;
}
function isPoolConnected(cfg) {
  return connectionPools.get(getConnectionKey(cfg))?.connected === true;
}
async function getOrCreatePool(cfg) {
  const key = getConnectionKey(cfg);
  const existingPool = connectionPools.get(key);
  if (existingPool && existingPool.connected) {
    return existingPool;
  }
  const { name, ...sqlConfig } = cfg;
  const newPool = new sql.ConnectionPool(sqlConfig);
  await newPool.connect();
  connectionPools.set(key, newPool);
  return newPool;
}
async function closeAllPools() {
  for (const pool of connectionPools.values()) {
    await pool.close();
  }
  connectionPools.clear();
}

// src/database/configService.ts
var vscode = __toESM(require("vscode"));
function loadConfigsFromFile() {
  const config = vscode.workspace.getConfiguration("sql-table-reader");
  const connections = config.get(
    "connections",
    []
  );
  return Array.isArray(connections) ? connections : [];
}
function isDefaultSampleConfig(configs) {
  return configs.length === 1 && configs[0].database === "YourDatabaseName" && configs[0].password === "YourPassword123";
}
async function openConnectionSettings() {
  await vscode.commands.executeCommand(
    "workbench.action.openSettings",
    "sql-table-reader.connections"
  );
}
async function selectDatabaseConfig() {
  const configs = loadConfigsFromFile();
  if (configs.length === 0 || isDefaultSampleConfig(configs)) {
    const action = await vscode.window.showInformationMessage(
      "Ch\u01B0a c\xF3 c\u1EA5u h\xECnh k\u1EBFt n\u1ED1i SQL Server trong Settings. B\u1EA1n c\xF3 mu\u1ED1n m\u1EDF Settings \u0111\u1EC3 thi\u1EBFt l\u1EADp ngay kh\xF4ng?",
      "M\u1EDF Settings (JSON)"
    );
    if (action === "M\u1EDF Settings (JSON)") {
      await openConnectionSettings();
    }
    return void 0;
  }
  if (configs.length === 1) {
    return configs[0];
  }
  const selectedItem = await vscode.window.showQuickPick(
    configs.map((cfg) => {
      const connected = isPoolConnected(cfg);
      return {
        label: `$(database) ${cfg.name || cfg.database}`,
        description: `${cfg.server} \u2022 ${cfg.database} ${connected ? "\u{1F7E2} (\u0110ang k\u1EBFt n\u1ED1i)" : ""}`,
        detail: `User: ${cfg.user}`,
        config: cfg,
        connectionKey: getConnectionKey(cfg)
      };
    }),
    {
      placeHolder: "Ch\u1ECDn k\u1EBFt n\u1ED1i SQL Server...",
      matchOnDescription: true
    }
  );
  return selectedItem?.config;
}

// src/database/metadataService.ts
var sql2 = __toESM(require("mssql"));
async function fetchTableList(cfg) {
  const pool = await getOrCreatePool(cfg);
  const result = await pool.request().query(`
        SELECT
            TABLE_SCHEMA + '.' + TABLE_NAME AS FullTableName
        FROM INFORMATION_SCHEMA.TABLES
        WHERE TABLE_TYPE = 'BASE TABLE'
        ORDER BY TABLE_SCHEMA, TABLE_NAME
    `);
  return result.recordset.map(
    (row) => row.FullTableName
  );
}
async function fetchPrimaryKeys(cfg, tableName) {
  const pool = await getOrCreatePool(cfg);
  const parts = tableName.split(".");
  const schema = parts.length > 1 ? parts[0].replace(/[\[\]]/g, "") : "dbo";
  const table = parts[parts.length - 1].replace(/[\[\]]/g, "");
  const result = await pool.request().input("schema", sql2.NVarChar, schema).input("table", sql2.NVarChar, table).query(`
            SELECT kcu.COLUMN_NAME
            FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc
            JOIN INFORMATION_SCHEMA.KEY_COLUMN_USAGE kcu
                ON tc.CONSTRAINT_NAME = kcu.CONSTRAINT_NAME
                AND tc.TABLE_SCHEMA = kcu.TABLE_SCHEMA
                AND tc.TABLE_NAME = kcu.TABLE_NAME
            WHERE tc.CONSTRAINT_TYPE = 'PRIMARY KEY'
                AND tc.TABLE_SCHEMA = @schema
                AND tc.TABLE_NAME = @table
            ORDER BY kcu.ORDINAL_POSITION
        `);
  return result.recordset.map(
    (row) => row.COLUMN_NAME
  );
}
async function fetchTableSchema(cfg, tableName) {
  const pool = await getOrCreatePool(cfg);
  const parts = tableName.split(".");
  const schema = parts.length > 1 ? parts[0].replace(/[\[\]]/g, "") : "dbo";
  const table = parts[parts.length - 1].replace(/[\[\]]/g, "");
  const result = await pool.request().input("schema", sql2.NVarChar, schema).input("table", sql2.NVarChar, table).query(`
            
SELECT
    c.name AS columnName,
    t.name AS dataType,
    c.is_nullable AS isNullable,
    c.is_identity AS isIdentity,
    c.is_computed AS isComputed,

    CAST(
        CASE
            WHEN dc.object_id IS NULL THEN 0
            ELSE 1
        END AS bit
    ) AS hasDefault,

    CAST(
        CASE
            WHEN t.name IN ('timestamp', 'rowversion') THEN 1
            ELSE 0
        END AS bit
    ) AS isRowVersion

FROM sys.columns c

JOIN sys.types t
    ON c.user_type_id = t.user_type_id

JOIN sys.tables tb
    ON c.object_id = tb.object_id

JOIN sys.schemas s
    ON tb.schema_id = s.schema_id

LEFT JOIN sys.default_constraints dc
    ON dc.parent_object_id = c.object_id
    AND dc.parent_column_id = c.column_id

WHERE
    s.name = @schema
    AND tb.name = @table

ORDER BY c.column_id;

        `);
  return result.recordset;
}

// src/database/queryCache.ts
var queryCache = /* @__PURE__ */ new Map();
var CACHE_TTL_MS = 5 * 60 * 1e3;
function getTableCacheKey(cfg, tableName) {
  return `${getConnectionKey(cfg)}::${tableName.toLowerCase()}`;
}
function getCachedTableData(cfg, tableName, now = Date.now()) {
  const cacheKey = getTableCacheKey(cfg, tableName);
  const cached = queryCache.get(cacheKey);
  if (!cached) {
    return void 0;
  }
  if (now - cached.timestamp >= CACHE_TTL_MS) {
    queryCache.delete(cacheKey);
    return void 0;
  }
  return cached;
}
function setCachedTableData(cfg, tableName, data, timestamp = Date.now()) {
  const cacheKey = getTableCacheKey(cfg, tableName);
  queryCache.set(cacheKey, {
    data,
    timestamp
  });
}
function invalidateTableCache(cfg, tableName) {
  queryCache.delete(
    getTableCacheKey(cfg, tableName)
  );
}
function clearQueryCache() {
  queryCache.clear();
}

// src/database/tableDataService.ts
async function fetchTableData(cfg, tableName, bypassCache = false) {
  const now = Date.now();
  if (!bypassCache) {
    const cached = getCachedTableData(
      cfg,
      tableName,
      now
    );
    if (cached) {
      return {
        rows: cached.data,
        fromCache: true,
        timestamp: cached.timestamp
      };
    }
  }
  const pool = await getOrCreatePool(cfg);
  const safeTableName = tableName.split(".").map((part) => `[${part.replace(/[\[\]]/g, "")}]`).join(".");
  const result = await pool.request().query(
    `SELECT TOP 200 * FROM ${safeTableName}`
  );
  const rows = result.recordset || [];
  setCachedTableData(
    cfg,
    tableName,
    rows,
    now
  );
  return {
    rows,
    fromCache: false,
    timestamp: now
  };
}

// src/database/crudService.ts
var sql3 = __toESM(require("mssql"));
function q8QuoteTableName(tableName) {
  const parts = tableName.split(".");
  if (parts.length < 1 || parts.length > 2) {
    throw new Error("T\xEAn b\u1EA3ng kh\xF4ng h\u1EE3p l\u1EC7.");
  }
  return parts.map((part) => {
    let identifier = part.trim();
    if (identifier.startsWith("[") && identifier.endsWith("]")) {
      identifier = identifier.slice(1, -1).replace(/]]/g, "]");
    }
    if (!identifier) {
      throw new Error("T\xEAn b\u1EA3ng kh\xF4ng \u0111\u01B0\u1EE3c \u0111\u1EC3 tr\u1ED1ng.");
    }
    return `[${identifier.replace(/]/g, "]]")}]`;
  }).join(".");
}
function q8QuoteColumnName(columnName) {
  if (!columnName) {
    throw new Error("T\xEAn c\u1ED9t kh\xF4ng h\u1EE3p l\u1EC7.");
  }
  return `[${columnName.replace(/]/g, "]]")}]`;
}
function q8BuildSchemaMap(schemas) {
  const map = /* @__PURE__ */ new Map();
  for (const schema of schemas) {
    const key = schema.columnName.toLowerCase();
    if (map.has(key)) {
      throw new Error(
        `Schema c\xF3 t\xEAn c\u1ED9t tr\xF9ng l\u1EB7p: ${schema.columnName}`
      );
    }
    map.set(key, schema);
  }
  if (map.size === 0) {
    throw new Error("Kh\xF4ng c\xF3 metadata schema h\u1EE3p l\u1EC7.");
  }
  return map;
}
function q8NormalizeRow(row, schemaMap, operation) {
  if (!row || typeof row !== "object" || Array.isArray(row)) {
    throw new Error(`${operation}: D\u1EEF li\u1EC7u d\xF2ng kh\xF4ng h\u1EE3p l\u1EC7.`);
  }
  const normalized = {};
  for (const [inputName, value] of Object.entries(row)) {
    const schema = schemaMap.get(inputName.toLowerCase());
    if (!schema) {
      throw new Error(
        `${operation}: C\u1ED9t kh\xF4ng t\u1ED3n t\u1EA1i: ${inputName}`
      );
    }
    if (Object.prototype.hasOwnProperty.call(
      normalized,
      schema.columnName
    )) {
      throw new Error(
        `${operation}: C\u1ED9t b\u1ECB tr\xF9ng: ${schema.columnName}`
      );
    }
    normalized[schema.columnName] = value;
  }
  return normalized;
}
function q8IsGeneratedColumn(schema) {
  const type = schema.dataType.toLowerCase();
  return schema.isIdentity || schema.isComputed === true || schema.isRowVersion === true || type === "timestamp" || type === "rowversion";
}
function q8NormalizeDate(value) {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value)) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      throw new Error("Gi\xE1 tr\u1ECB ng\xE0y gi\u1EDD kh\xF4ng h\u1EE3p l\u1EC7.");
    }
    return date;
  }
  return value;
}
function q8IsDateTimeType(dataType) {
  return [
    "date",
    "datetime",
    "datetime2",
    "smalldatetime",
    "datetimeoffset",
    "time"
  ].includes(dataType.toLowerCase());
}
function q8GetAffectedRows(result) {
  return result.rowsAffected?.[0] || 0;
}
function q8BuildWhere(request, originalRow, primaryKeys, schemaMap) {
  const clauses = [];
  const normalized = q8NormalizeRow(
    originalRow,
    schemaMap,
    "WHERE"
  );
  const keys = primaryKeys.map((key) => {
    const schema = schemaMap.get(key.toLowerCase());
    if (!schema) {
      throw new Error(
        `Primary Key kh\xF4ng t\u1ED3n t\u1EA1i trong schema: ${key}`
      );
    }
    return schema.columnName;
  });
  const hasPrimaryKey = keys.length > 0;
  const whereColumns = hasPrimaryKey ? keys : Object.keys(normalized);
  let parameterIndex = 0;
  for (const columnName of whereColumns) {
    const value = normalized[columnName];
    if (hasPrimaryKey && (value === null || value === void 0)) {
      throw new Error(
        `Primary Key ${columnName} kh\xF4ng \u0111\u01B0\u1EE3c NULL ho\u1EB7c thi\u1EBFu gi\xE1 tr\u1ECB.`
      );
    }
    const safeColumn = q8QuoteColumnName(columnName);
    if (value === null || value === void 0) {
      clauses.push(`${safeColumn} IS NULL`);
      continue;
    }
    if (!hasPrimaryKey && typeof value === "object" && !(value instanceof Date) && !Buffer.isBuffer(value)) {
      continue;
    }
    const parameterName = `q8_where_${parameterIndex++}`;
    request.input(
      parameterName,
      q8NormalizeDate(value)
    );
    clauses.push(
      `${safeColumn} = @${parameterName}`
    );
  }
  if (clauses.length === 0) {
    throw new Error(
      "Kh\xF4ng th\u1EC3 x\xE2y d\u1EF1ng \u0111i\u1EC1u ki\u1EC7n WHERE an to\xE0n."
    );
  }
  return {
    clauses,
    topClause: hasPrimaryKey ? "" : "TOP (1)"
  };
}
async function q8InsertRow(transaction, tableName, rowValues, schemaMap) {
  const row = q8NormalizeRow(
    rowValues,
    schemaMap,
    "INSERT"
  );
  const request = new sql3.Request(transaction);
  const columns = [];
  const values = [];
  let parameterIndex = 0;
  for (const [columnName, value] of Object.entries(row)) {
    const schema = schemaMap.get(columnName.toLowerCase());
    if (q8IsGeneratedColumn(schema)) {
      continue;
    }
    if (value === void 0) {
      continue;
    }
    const safeColumn = q8QuoteColumnName(columnName);
    columns.push(safeColumn);
    if (value === null) {
      values.push("NULL");
      continue;
    }
    if (value === "__GETDATE__") {
      if (!q8IsDateTimeType(schema.dataType)) {
        throw new Error(
          `GETDATE() kh\xF4ng h\u1EE3p l\u1EC7 v\u1EDBi c\u1ED9t ${columnName}.`
        );
      }
      values.push("GETDATE()");
      continue;
    }
    const parameterName = `q8_insert_${parameterIndex++}`;
    request.input(
      parameterName,
      q8NormalizeDate(value)
    );
    values.push(`@${parameterName}`);
  }
  const safeTable = q8QuoteTableName(tableName);
  const query = columns.length === 0 ? `INSERT INTO ${safeTable} DEFAULT VALUES` : `
            INSERT INTO ${safeTable}
                (${columns.join(", ")})
            VALUES
                (${values.join(", ")})
        `;
  const result = await request.query(query);
  const affected = q8GetAffectedRows(result);
  if (affected < 1) {
    throw new Error(
      `INSERT kh\xF4ng t\u1EA1o \u0111\u01B0\u1EE3c b\u1EA3n ghi trong ${tableName}.`
    );
  }
  return affected;
}
async function q8UpdateRow(transaction, tableName, originalRow, updatedValues, primaryKeys, schemaMap) {
  const original = q8NormalizeRow(
    originalRow,
    schemaMap,
    "UPDATE"
  );
  const updates = q8NormalizeRow(
    updatedValues,
    schemaMap,
    "UPDATE"
  );
  const normalizedPrimaryKeys = new Set(
    primaryKeys.map((key) => key.toLowerCase())
  );
  const request = new sql3.Request(transaction);
  const setClauses = [];
  let parameterIndex = 0;
  for (const [columnName, value] of Object.entries(updates)) {
    const schema = schemaMap.get(columnName.toLowerCase());
    if (normalizedPrimaryKeys.has(columnName.toLowerCase()) || q8IsGeneratedColumn(schema)) {
      throw new Error(
        `Kh\xF4ng \u0111\u01B0\u1EE3c c\u1EADp nh\u1EADt Primary Key ho\u1EB7c c\u1ED9t SQL t\u1EF1 sinh: ${columnName}.`
      );
    }
    const safeColumn = q8QuoteColumnName(columnName);
    if (value === null) {
      setClauses.push(`${safeColumn} = NULL`);
      continue;
    }
    if (value === "__GETDATE__") {
      if (!q8IsDateTimeType(schema.dataType)) {
        throw new Error(
          `GETDATE() kh\xF4ng h\u1EE3p l\u1EC7 v\u1EDBi c\u1ED9t ${columnName}.`
        );
      }
      setClauses.push(`${safeColumn} = GETDATE()`);
      continue;
    }
    const parameterName = `q8_update_${parameterIndex++}`;
    request.input(
      parameterName,
      q8NormalizeDate(value)
    );
    setClauses.push(
      `${safeColumn} = @${parameterName}`
    );
  }
  if (setClauses.length === 0) {
    return 0;
  }
  const where = q8BuildWhere(
    request,
    original,
    primaryKeys,
    schemaMap
  );
  const safeTable = q8QuoteTableName(tableName);
  const query = `
        UPDATE ${where.topClause} ${safeTable}
        SET ${setClauses.join(", ")}
        WHERE ${where.clauses.join(" AND ")}
    `;
  const result = await request.query(query);
  const affected = q8GetAffectedRows(result);
  if (affected === 0) {
    throw new Error(
      "UPDATE kh\xF4ng t\xECm th\u1EA5y b\u1EA3n ghi. D\u1EEF li\u1EC7u c\xF3 th\u1EC3 \u0111\xE3 b\u1ECB thay \u0111\u1ED5i ho\u1EB7c x\xF3a b\u1EDFi ng\u01B0\u1EDDi d\xF9ng kh\xE1c."
    );
  }
  if (affected > 1 && primaryKeys.length > 0) {
    throw new Error(
      "UPDATE \u1EA3nh h\u01B0\u1EDFng nhi\u1EC1u h\u01A1n m\u1ED9t d\xF2ng d\xF9 \u0111\xE3 s\u1EED d\u1EE5ng Primary Key."
    );
  }
  return affected;
}
async function q8DeleteRow(transaction, tableName, originalRow, primaryKeys, schemaMap) {
  const original = q8NormalizeRow(
    originalRow,
    schemaMap,
    "DELETE"
  );
  const request = new sql3.Request(transaction);
  const where = q8BuildWhere(
    request,
    original,
    primaryKeys,
    schemaMap
  );
  const safeTable = q8QuoteTableName(tableName);
  const query = `
        DELETE ${where.topClause}
        FROM ${safeTable}
        WHERE ${where.clauses.join(" AND ")}
    `;
  const result = await request.query(query);
  const affected = q8GetAffectedRows(result);
  if (affected === 0) {
    throw new Error(
      "DELETE kh\xF4ng t\xECm th\u1EA5y b\u1EA3n ghi. B\u1EA3n ghi c\xF3 th\u1EC3 \u0111\xE3 b\u1ECB x\xF3a tr\u01B0\u1EDBc \u0111\xF3."
    );
  }
  if (affected > 1 && primaryKeys.length > 0) {
    throw new Error(
      "DELETE \u1EA3nh h\u01B0\u1EDFng nhi\u1EC1u h\u01A1n m\u1ED9t d\xF2ng d\xF9 \u0111\xE3 s\u1EED d\u1EE5ng Primary Key."
    );
  }
  return affected;
}
async function saveTableChanges(cfg, tableName, changes, schemas, primaryKeys) {
  const creates = Array.isArray(changes.creates) ? changes.creates : [];
  const edits = Array.isArray(changes.edits) ? changes.edits : [];
  const deletes = Array.isArray(changes.deletes) ? changes.deletes : [];
  const summary = {
    inserted: 0,
    updated: 0,
    deleted: 0
  };
  if (creates.length === 0 && edits.length === 0 && deletes.length === 0) {
    return summary;
  }
  if (!tableName || !Array.isArray(schemas) || schemas.length === 0) {
    throw new Error("Kh\xF4ng c\xF3 \u0111\u1EE7 metadata \u0111\u1EC3 th\u1EF1c hi\u1EC7n CRUD.");
  }
  const schemaMap = q8BuildSchemaMap(schemas);
  const normalizedPrimaryKeys = primaryKeys.map(
    (key) => schemaMap.get(key.toLowerCase())?.columnName
  );
  if (normalizedPrimaryKeys.some((key) => !key)) {
    throw new Error(
      "Primary Key kh\xF4ng kh\u1EDBp v\u1EDBi schema c\u1EE7a b\u1EA3ng."
    );
  }
  if (new Set(
    normalizedPrimaryKeys.map((key) => key.toLowerCase())
  ).size !== normalizedPrimaryKeys.length) {
    throw new Error("Primary Key c\xF3 ph\u1EA7n t\u1EED tr\xF9ng l\u1EB7p.");
  }
  const pool = await getOrCreatePool(cfg);
  const transaction = new sql3.Transaction(pool);
  let transactionStarted = false;
  let transactionFinished = false;
  try {
    await transaction.begin();
    transactionStarted = true;
    for (const row of creates) {
      summary.inserted += await q8InsertRow(
        transaction,
        tableName,
        row,
        schemaMap
      );
    }
    for (const item of edits) {
      if (!item || !item.originalRow || !item.updatedValues) {
        throw new Error("D\u1EEF li\u1EC7u UPDATE kh\xF4ng h\u1EE3p l\u1EC7.");
      }
      summary.updated += await q8UpdateRow(
        transaction,
        tableName,
        item.originalRow,
        item.updatedValues,
        normalizedPrimaryKeys,
        schemaMap
      );
    }
    for (const row of deletes) {
      summary.deleted += await q8DeleteRow(
        transaction,
        tableName,
        row,
        normalizedPrimaryKeys,
        schemaMap
      );
    }
    await transaction.commit();
    transactionFinished = true;
    invalidateTableCache(cfg, tableName);
    return summary;
  } catch (error) {
    if (transactionStarted && !transactionFinished) {
      try {
        await transaction.rollback();
        transactionFinished = true;
      } catch (rollbackError) {
        console.error(
          "[CRUD Transaction] Rollback failed:",
          rollbackError
        );
      }
    }
    throw error;
  }
}

// src/database/query/queryHelpers.ts
function normalizeQuery(rawQuery) {
  return rawQuery.replace(/^\s*GO\s*$/gim, ";").trim().replace(/;+$/, "");
}
function getRecordsetColumns(recordset) {
  const metadata = recordset?.columns;
  if (metadata && typeof metadata === "object") {
    return Object.entries(metadata).sort((a, b) => {
      const indexA = a[1]?.index ?? 0;
      const indexB = b[1]?.index ?? 0;
      return indexA - indexB;
    }).map(([name]) => name);
  }
  if (Array.isArray(recordset) && recordset.length > 0) {
    return Object.keys(recordset[0]);
  }
  return [];
}
function shouldAutoPaginate(cleanedQuery) {
  const noCommentSql = cleanedQuery.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\r\n]*/g, " ").trim();
  const isSingleSelect = /^SELECT\b/i.test(noCommentSql) && !noCommentSql.includes(";");
  const hasTopOrOffset = /\b(TOP|OFFSET)\b/i.test(noCommentSql);
  return isSingleSelect && !hasTopOrOffset;
}

// src/database/query/queryExecution.ts
async function executeCustomSql(cfg, rawQuery, page = 1, pageSize = 100) {
  const pool = await getOrCreatePool(cfg);
  const cleanedQuery = normalizeQuery(rawQuery);
  if (!cleanedQuery) {
    throw new Error("C\xE2u SQL kh\xF4ng \u0111\u01B0\u1EE3c \u0111\u1EC3 tr\u1ED1ng.");
  }
  const noCommentSql = cleanedQuery.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\r\n]*/g, " ").trim();
  const isSingleSelect = /^SELECT\b/i.test(noCommentSql) && !noCommentSql.includes(";");
  const hasTopOrOffset = /\b(TOP|OFFSET)\b/i.test(noCommentSql);
  if (isSingleSelect && !hasTopOrOffset) {
    const safePage = Math.max(
      1,
      Math.floor(page)
    );
    const safePageSize = Math.max(
      1,
      Math.floor(pageSize)
    );
    const offset = (safePage - 1) * safePageSize;
    let baseQuery = cleanedQuery;
    let orderByClause = "ORDER BY (SELECT NULL)";
    const orderMatch = cleanedQuery.match(
      /\bORDER\s+BY\s+([^()]+)$/i
    );
    if (orderMatch) {
      orderByClause = orderMatch[0];
      baseQuery = cleanedQuery.slice(0, orderMatch.index).trim();
    }
    const countSql = `
            SELECT COUNT(*) AS TotalCount
            FROM (${baseQuery}) AS _CountSub
        `;
    const countRes = await pool.request().query(countSql);
    const totalRows = countRes.recordset[0]?.TotalCount || 0;
    const pagedSql = `
            SELECT *
            FROM (${baseQuery}) AS _PagedSub
            ${orderByClause}
            OFFSET ${offset} ROWS
            FETCH NEXT ${safePageSize} ROWS ONLY
        `;
    const dataRes = await pool.request().query(pagedSql);
    const rows = dataRes.recordset || [];
    return {
      rows,
      columns: getRecordsetColumns(dataRes.recordset),
      rowsAffected: rows.length,
      isPaginated: true,
      page: safePage,
      pageSize: safePageSize,
      totalRows
    };
  }
  const result = await pool.request().query(cleanedQuery);
  const recordsets = Array.isArray(result.recordsets) ? result.recordsets : [];
  const lastRecordset = recordsets.length > 0 ? recordsets[recordsets.length - 1] : result.recordset || [];
  const rowsAffected = Array.isArray(result.rowsAffected) ? result.rowsAffected.reduce(
    (sum, value) => sum + value,
    0
  ) : 0;
  return {
    rows: lastRecordset,
    columns: getRecordsetColumns(lastRecordset),
    rowsAffected,
    isPaginated: false,
    page: 1,
    pageSize: lastRecordset.length,
    totalRows: lastRecordset.length
  };
}

// src/database/resultSetSource.ts
function normalizeBatchForAnalysis(query) {
  return query.replace(/^\s*GO\s*$/gim, ";");
}
function splitSqlStatements(query) {
  const source = normalizeBatchForAnalysis(query);
  const statements = [];
  let start = 0;
  let i = 0;
  let depth = 0;
  let blockDepth = 0;
  let inSingleQuote = false;
  let inDoubleQuote = false;
  let inBracket = false;
  let inLineComment = false;
  let lineHasCode = false;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (inLineComment) {
      if (ch === "\n" || ch === "\r") {
        inLineComment = false;
        lineHasCode = false;
      }
      i++;
      continue;
    }
    if (blockDepth > 0) {
      if (ch === "/" && next === "*") {
        blockDepth++;
        i += 2;
        continue;
      }
      if (ch === "*" && next === "/") {
        blockDepth--;
        i += 2;
        continue;
      }
      if (ch === "\n" || ch === "\r") {
        lineHasCode = false;
      }
      i++;
      continue;
    }
    if (inSingleQuote) {
      if (ch === "'" && next === "'") {
        i += 2;
        continue;
      }
      if (ch === "'") {
        inSingleQuote = false;
      }
      i++;
      continue;
    }
    if (inDoubleQuote) {
      if (ch === '"' && next === '"') {
        i += 2;
        continue;
      }
      if (ch === '"') {
        inDoubleQuote = false;
      }
      i++;
      continue;
    }
    if (inBracket) {
      if (ch === "]" && next === "]") {
        i += 2;
        continue;
      }
      if (ch === "]") {
        inBracket = false;
      }
      i++;
      continue;
    }
    if (ch === "\n" || ch === "\r") {
      lineHasCode = false;
      i++;
      continue;
    }
    if (ch === "-" && next === "-") {
      inLineComment = true;
      i += 2;
      continue;
    }
    if (ch === "/" && next === "*") {
      blockDepth = 1;
      i += 2;
      continue;
    }
    if (!lineHasCode && depth === 0 && /^SELECT\b/i.test(source.slice(i))) {
      const currentStatement = source.slice(start, i).trim();
      if (/^SELECT\b/i.test(currentStatement)) {
        statements.push(currentStatement);
        start = i;
      }
    }
    if (ch === "'") {
      inSingleQuote = true;
      lineHasCode = true;
      i++;
      continue;
    }
    if (ch === '"') {
      inDoubleQuote = true;
      lineHasCode = true;
      i++;
      continue;
    }
    if (ch === "[") {
      inBracket = true;
      lineHasCode = true;
      i++;
      continue;
    }
    if (ch === "(") {
      depth++;
      lineHasCode = true;
      i++;
      continue;
    }
    if (ch === ")") {
      depth = Math.max(0, depth - 1);
      lineHasCode = true;
      i++;
      continue;
    }
    if (ch === ";" && depth === 0) {
      const statement = source.slice(start, i).trim();
      if (statement) {
        statements.push(statement);
      }
      start = i + 1;
      lineHasCode = true;
      i++;
      continue;
    }
    if (!/\s/.test(ch)) {
      lineHasCode = true;
    }
    i++;
  }
  const remaining = source.slice(start).trim();
  if (remaining) {
    statements.push(remaining);
  }
  return statements;
}
function maskSqlCommentsAndStrings(query) {
  const chars = query.split("");
  let i = 0;
  let blockDepth = 0;
  let inSingleQuote = false;
  let inDoubleQuote = false;
  let inLineComment = false;
  const mask = (index) => {
    if (chars[index] !== "\n" && chars[index] !== "\r") {
      chars[index] = " ";
    }
  };
  while (i < chars.length) {
    const ch = chars[i];
    const next = chars[i + 1];
    if (inLineComment) {
      if (ch === "\n" || ch === "\r") {
        inLineComment = false;
      } else {
        mask(i);
      }
      i++;
      continue;
    }
    if (blockDepth > 0) {
      mask(i);
      if (ch === "/" && next === "*") {
        mask(i + 1);
        blockDepth++;
        i += 2;
        continue;
      }
      if (ch === "*" && next === "/") {
        mask(i + 1);
        blockDepth--;
        i += 2;
        continue;
      }
      i++;
      continue;
    }
    if (inSingleQuote) {
      mask(i);
      if (ch === "'" && next === "'") {
        mask(i + 1);
        i += 2;
        continue;
      }
      if (ch === "'") {
        inSingleQuote = false;
      }
      i++;
      continue;
    }
    if (inDoubleQuote) {
      mask(i);
      if (ch === '"' && next === '"') {
        mask(i + 1);
        i += 2;
        continue;
      }
      if (ch === '"') {
        inDoubleQuote = false;
      }
      i++;
      continue;
    }
    if (ch === "-" && next === "-") {
      mask(i);
      mask(i + 1);
      inLineComment = true;
      i += 2;
      continue;
    }
    if (ch === "/" && next === "*") {
      mask(i);
      mask(i + 1);
      blockDepth = 1;
      i += 2;
      continue;
    }
    if (ch === "'") {
      mask(i);
      inSingleQuote = true;
      i++;
      continue;
    }
    if (ch === '"') {
      mask(i);
      inDoubleQuote = true;
      i++;
      continue;
    }
    i++;
  }
  return chars.join("");
}
function getTopLevelWords(query) {
  const masked = maskSqlCommentsAndStrings(query);
  const words = [];
  let depth = 0;
  let i = 0;
  while (i < masked.length) {
    const ch = masked[i];
    if (ch === "[") {
      i++;
      while (i < masked.length) {
        if (masked[i] === "]" && masked[i + 1] === "]") {
          i += 2;
          continue;
        }
        if (masked[i] === "]") {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (ch === "(") {
      depth++;
      i++;
      continue;
    }
    if (ch === ")") {
      depth--;
      i++;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const start = i++;
      while (i < masked.length && /[A-Za-z0-9_$#@]/.test(masked[i])) {
        i++;
      }
      if (depth === 0) {
        words.push(
          masked.slice(start, i).toUpperCase()
        );
      }
      continue;
    }
    i++;
  }
  return words;
}
function getStatementCommand(query) {
  const words = getTopLevelWords(query);
  if (words.length === 0) {
    return "";
  }
  if (words[0] === "WITH") {
    const supportedCommands = [
      "SELECT",
      "INSERT",
      "UPDATE",
      "DELETE",
      "MERGE"
    ];
    return words.slice(1).find((word) => supportedCommands.includes(word)) || "";
  }
  return words[0];
}
function isKnownNonResultStatement(statement, command) {
  const masked = maskSqlCommentsAndStrings(statement).trim();
  if (command === "DECLARE") {
    return true;
  }
  if (/^SET\s+NOCOUNT\s+(ON|OFF)\s*$/i.test(masked)) {
    return true;
  }
  return false;
}
function analyzeSqlBatch(query) {
  const texts = splitSqlStatements(query);
  if (texts.length === 0) {
    return {
      statements: [],
      resultStatements: [],
      isMappingSafe: false,
      reason: "Kh\xF4ng t\xECm th\u1EA5y SQL statement h\u1EE3p l\u1EC7."
    };
  }
  const statements = [];
  let unsafeReason;
  texts.forEach((text, index) => {
    const command = getStatementCommand(text);
    let kind = "unknown";
    if (command === "SELECT") {
      const words = getTopLevelWords(text);
      if (words.includes("INTO")) {
        kind = "unknown";
        unsafeReason ||= "Batch ch\u1EE9a SELECT INTO, kh\xF4ng th\u1EC3 x\xE1c \u0111\u1ECBnh Result Set an to\xE0n.";
      } else {
        kind = "select";
      }
    } else if (isKnownNonResultStatement(text, command)) {
      kind = "non-result";
    } else {
      kind = "unknown";
      unsafeReason ||= `Statement ${index + 1} (${command || "UNKNOWN"}) kh\xF4ng thu\u1ED9c nh\xF3m \u0111\u01B0\u1EE3c \xE1nh x\u1EA1 an to\xE0n.`;
    }
    statements.push({
      index,
      text,
      kind,
      command
    });
  });
  const resultStatements = statements.filter(
    (statement) => statement.kind === "select"
  );
  const hasUnknownStatements = statements.some(
    (statement) => statement.kind === "unknown"
  );
  return {
    statements,
    resultStatements,
    isMappingSafe: !hasUnknownStatements,
    reason: unsafeReason
  };
}
function splitSelectColumns(text) {
  const result = [];
  let start = 0;
  let inBracket = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inBracket) {
      if (ch === "]" && next === "]") {
        i++;
        continue;
      }
      if (ch === "]") {
        inBracket = false;
      }
      continue;
    }
    if (ch === "[") {
      inBracket = true;
      continue;
    }
    if (ch === ",") {
      result.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  result.push(text.slice(start).trim());
  return result.filter(Boolean);
}
function extractEditableTableSource(statement) {
  const sql4 = maskSqlCommentsAndStrings(statement);
  if (!/^\s*SELECT\b/i.test(sql4)) {
    return void 0;
  }
  if (/\b(JOIN|APPLY|UNION|INTERSECT|EXCEPT|HAVING|PIVOT|UNPIVOT|DISTINCT|INTO)\b/i.test(sql4) || /\bGROUP\s+BY\b/i.test(sql4)) {
    return void 0;
  }
  const identifier = String.raw`(?:\[(?:[^\]]|\]\])+\]|[a-zA-Z_][a-zA-Z0-9_$#@]*)`;
  const selectRegex = new RegExp(
    String.raw`^\s*SELECT\s+(?:TOP\s*(?:\(\s*\d+\s*\)|\d+)\s+)?([\s\S]+?)\s+FROM\s+([\s\S]+)$`,
    "i"
  );
  const selectMatch = sql4.match(selectRegex);
  if (!selectMatch) {
    return void 0;
  }
  const projection = selectMatch[1].trim();
  const fromClause = selectMatch[2].trim();
  if (!projection || !fromClause) {
    return void 0;
  }
  const projectionPattern = new RegExp(
    String.raw`^(?:${identifier}\s*\.\s*)?(?:\*|${identifier})$`,
    "i"
  );
  const selectedColumns = splitSelectColumns(projection);
  if (selectedColumns.length === 0 || !selectedColumns.every(
    (column) => projectionPattern.test(column)
  )) {
    return void 0;
  }
  const fromTableRegex = new RegExp(
    String.raw`^\s*(${identifier}(?:\s*\.\s*${identifier})?)`,
    "i"
  );
  const fromMatch = fromClause.match(fromTableRegex);
  if (!fromMatch) {
    return void 0;
  }
  return fromMatch[1].replace(/\s*\.\s*/g, ".").trim();
}

// src/database/query/multiResultExecution.ts
async function executeCustomSqlWithResultSets(cfg, rawQuery, page = 1, pageSize = 100) {
  if (!rawQuery || !rawQuery.trim()) {
    throw new Error("C\xE2u SQL kh\xF4ng \u0111\u01B0\u1EE3c \u0111\u1EC3 tr\u1ED1ng.");
  }
  const rawStatements = splitSqlStatements(rawQuery);
  const statements = rawStatements.map((statement) => normalizeQuery(statement)).filter((statement) => statement.length > 0);
  if (statements.length === 0) {
    throw new Error("Kh\xF4ng t\xECm th\u1EA5y c\xE2u l\u1EC7nh SQL h\u1EE3p l\u1EC7.");
  }
  const executionQuery = statements.join(";\n");
  const createResultSet = (recordset, index) => {
    const rows = Array.isArray(recordset) ? recordset : [];
    const columns = getRecordsetColumns(recordset);
    return {
      index,
      name: `Result ${index + 1}`,
      columns,
      rows,
      rowCount: rows.length,
      sourceTable: void 0,
      primaryKeys: [],
      schema: [],
      canEdit: false,
      readOnlyReason: "Ch\u01B0a x\xE1c \u0111\u1ECBnh metadata b\u1EA3ng ngu\u1ED3n."
    };
  };
  if (statements.length === 1 && shouldAutoPaginate(statements[0])) {
    const result2 = await executeCustomSql(
      cfg,
      statements[0],
      page,
      pageSize
    );
    const resultSet = {
      index: 0,
      name: "Result 1",
      columns: result2.columns || (result2.rows.length > 0 ? Object.keys(result2.rows[0]) : []),
      rows: result2.rows,
      rowCount: result2.rows.length,
      sourceTable: void 0,
      primaryKeys: [],
      schema: [],
      canEdit: false,
      readOnlyReason: "Ch\u01B0a x\xE1c \u0111\u1ECBnh metadata b\u1EA3ng ngu\u1ED3n."
    };
    return {
      resultSets: [resultSet],
      resultSetCount: 1,
      isMultiResult: false,
      rowsAffected: result2.rowsAffected > 0 ? [result2.rowsAffected] : [],
      isPaginated: result2.isPaginated,
      page: result2.page,
      pageSize: result2.pageSize,
      totalRows: result2.totalRows
    };
  }
  const pool = await getOrCreatePool(cfg);
  const request = pool.request();
  request.multiple = true;
  const result = await request.query(executionQuery);
  const recordsets = Array.isArray(result.recordsets) ? result.recordsets : result.recordset ? [result.recordset] : [];
  const resultSets = recordsets.map(
    (recordset, index) => createResultSet(recordset, index)
  );
  const rowsAffected = Array.isArray(result.rowsAffected) ? result.rowsAffected : [];
  const totalRows = resultSets.reduce(
    (total, item) => total + item.rowCount,
    0
  );
  return {
    resultSets,
    resultSetCount: resultSets.length,
    isMultiResult: resultSets.length > 1,
    rowsAffected,
    isPaginated: false,
    page: 1,
    pageSize: 0,
    totalRows
  };
}

// src/database/query/streamEngine.ts
function createCancelledError() {
  const error = new Error("Export \u0111\xE3 b\u1ECB h\u1EE7y.");
  error.code = "EXPORT_CANCELLED";
  return error;
}
function isExportCancelled(token) {
  return token?.isCancellationRequested === true;
}
function normalizeError(reason) {
  return reason instanceof Error ? reason : new Error(String(reason));
}
async function streamQueryRows(cfg, queryText, options) {
  if (isExportCancelled(options.cancellationToken)) {
    throw createCancelledError();
  }
  const pool = await getOrCreatePool(cfg);
  if (isExportCancelled(options.cancellationToken)) {
    throw createCancelledError();
  }
  const request = pool.request();
  request.stream = true;
  return new Promise((resolve, reject) => {
    let settled = false;
    let stopRequested = false;
    let doneReceived = false;
    let terminalError;
    let columns = [];
    let rowCount = 0;
    let pendingWork = Promise.resolve();
    let pendingCount = 0;
    let requestPaused = false;
    let cancellationDisposable;
    const cleanup = () => {
      cancellationDisposable?.dispose();
      cancellationDisposable = void 0;
      request.removeListener("recordset", onRecordset);
      request.removeListener("row", onRow);
      request.removeListener("error", onError);
      request.removeListener("done", onDone);
    };
    const finishFailure = (error) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      reject(error);
    };
    const finishSuccess = (result) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      resolve(result);
    };
    const requestStop = (reason, cancelRequest = true) => {
      if (settled || stopRequested) {
        return;
      }
      stopRequested = true;
      terminalError = normalizeError(reason);
      if (requestPaused) {
        requestPaused = false;
      }
      if (cancelRequest) {
        try {
          request.cancel();
        } catch {
        }
      }
      pendingWork.then(() => {
        finishFailure(
          terminalError || new Error("Streaming \u0111\xE3 d\u1EEBng.")
        );
      });
    };
    const pauseRequest = () => {
      if (requestPaused || stopRequested || settled) {
        return;
      }
      try {
        request.pause();
        requestPaused = true;
      } catch (error) {
        requestStop(error);
      }
    };
    const resumeRequestIfIdle = () => {
      if (!requestPaused || stopRequested || settled || doneReceived || pendingCount > 0) {
        return;
      }
      requestPaused = false;
      try {
        request.resume();
      } catch (error) {
        requestStop(error);
      }
    };
    const enqueueCallback = (callback) => {
      if (settled || stopRequested) {
        return;
      }
      if (pendingCount === 0) {
        pauseRequest();
        if (stopRequested) {
          return;
        }
      }
      pendingCount++;
      const task = pendingWork.then(async () => {
        if (settled || stopRequested) {
          return;
        }
        await callback();
      });
      pendingWork = task.then(() => {
        pendingCount--;
        resumeRequestIfIdle();
      }).catch((error) => {
        pendingCount = Math.max(0, pendingCount - 1);
        requestStop(error);
      });
    };
    const onRecordset = (metadata) => {
      if (settled || stopRequested) {
        return;
      }
      columns = Object.keys(metadata || {});
      if (!options.onColumns) {
        return;
      }
      const currentColumns = columns.slice();
      enqueueCallback(async () => {
        await options.onColumns(currentColumns);
      });
    };
    const onRow = (row) => {
      if (settled || stopRequested) {
        return;
      }
      enqueueCallback(async () => {
        await options.onRow(row);
        rowCount++;
      });
    };
    const onError = (error) => {
      if (settled || stopRequested) {
        return;
      }
      requestStop(error);
    };
    const onDone = (result) => {
      if (settled || stopRequested) {
        return;
      }
      doneReceived = true;
      pendingWork.then(() => {
        if (settled) {
          return;
        }
        if (stopRequested) {
          finishFailure(
            terminalError || new Error("Streaming \u0111\xE3 d\u1EEBng.")
          );
          return;
        }
        if (isExportCancelled(options.cancellationToken)) {
          finishFailure(createCancelledError());
          return;
        }
        finishSuccess({
          columns,
          rowCount,
          rowsAffected: Array.isArray(result?.rowsAffected) ? result.rowsAffected : []
        });
      }).catch((error) => {
        finishFailure(normalizeError(error));
      });
    };
    request.on("recordset", onRecordset);
    request.on("row", onRow);
    request.on("error", onError);
    request.on("done", onDone);
    if (options.cancellationToken) {
      cancellationDisposable = options.cancellationToken.onCancellationRequested(() => {
        requestStop(createCancelledError());
      });
    }
    if (isExportCancelled(options.cancellationToken)) {
      requestStop(createCancelledError());
      return;
    }
    try {
      request.query(queryText).catch((error) => {
        onError(normalizeError(error));
      });
    } catch (error) {
      requestStop(error);
    }
  });
}

// src/database/query/exportValidation.ts
function quoteExportTableName(tableName) {
  const parts = tableName.split(".");
  if (parts.length < 1 || parts.length > 2) {
    throw new Error("T\xEAn b\u1EA3ng Export kh\xF4ng h\u1EE3p l\u1EC7.");
  }
  const quotedParts = parts.map((part) => {
    let identifier = part.trim();
    if (!identifier) {
      throw new Error(
        "T\xEAn schema ho\u1EB7c b\u1EA3ng kh\xF4ng \u0111\u01B0\u1EE3c \u0111\u1EC3 tr\u1ED1ng."
      );
    }
    if (identifier.startsWith("[") && identifier.endsWith("]")) {
      identifier = identifier.slice(1, -1).replace(/]]/g, "]");
    }
    return `[${identifier.replace(/]/g, "]]")}]`;
  });
  return quotedParts.join(".");
}
function validateReadOnlySelectQuery(rawQuery) {
  const query = rawQuery.replace(/^\s*GO\s*$/gim, ";").trim().replace(/;+$/, "");
  if (!query) {
    throw new Error(
      "C\xE2u SQL Export kh\xF4ng \u0111\u01B0\u1EE3c \u0111\u1EC3 tr\u1ED1ng."
    );
  }
  const topLevelWords = [];
  const allWords = [];
  let depth = 0;
  let terminated = false;
  let i = 0;
  while (i < query.length) {
    const ch = query[i];
    const next = query[i + 1];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === "-" && next === "-") {
      i += 2;
      while (i < query.length && query[i] !== "\n") {
        i++;
      }
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      let commentDepth = 1;
      while (i < query.length && commentDepth > 0) {
        if (query[i] === "/" && query[i + 1] === "*") {
          commentDepth++;
          i += 2;
        } else if (query[i] === "*" && query[i + 1] === "/") {
          commentDepth--;
          i += 2;
        } else {
          i++;
        }
      }
      if (commentDepth !== 0) {
        throw new Error(
          "Comment SQL ch\u01B0a \u0111\u01B0\u1EE3c \u0111\xF3ng."
        );
      }
      continue;
    }
    if (terminated) {
      throw new Error(
        "Full Query Export ch\u1EC9 h\u1ED7 tr\u1EE3 m\u1ED9t c\xE2u SQL duy nh\u1EA5t."
      );
    }
    if (ch === "'") {
      const start = i;
      i++;
      let closed = false;
      while (i < query.length) {
        if (query[i] === "'" && query[i + 1] === "'") {
          i += 2;
        } else if (query[i] === "'") {
          i++;
          closed = true;
          break;
        } else {
          i++;
        }
      }
      if (!closed) {
        throw new Error(
          `String literal SQL ch\u01B0a \u0111\xF3ng t\u1EA1i v\u1ECB tr\xED ${start}.`
        );
      }
      continue;
    }
    if (ch === '"') {
      const start = i;
      i++;
      let closed = false;
      while (i < query.length) {
        if (query[i] === '"' && query[i + 1] === '"') {
          i += 2;
        } else if (query[i] === '"') {
          i++;
          closed = true;
          break;
        } else {
          i++;
        }
      }
      if (!closed) {
        throw new Error(
          `Quoted identifier SQL ch\u01B0a \u0111\xF3ng t\u1EA1i v\u1ECB tr\xED ${start}.`
        );
      }
      continue;
    }
    if (ch === "[") {
      const start = i;
      i++;
      let closed = false;
      while (i < query.length) {
        if (query[i] === "]" && query[i + 1] === "]") {
          i += 2;
        } else if (query[i] === "]") {
          i++;
          closed = true;
          break;
        } else {
          i++;
        }
      }
      if (!closed) {
        throw new Error(
          `Bracket identifier SQL ch\u01B0a \u0111\xF3ng t\u1EA1i v\u1ECB tr\xED ${start}.`
        );
      }
      continue;
    }
    if (ch === "(") {
      depth++;
      i++;
      continue;
    }
    if (ch === ")") {
      depth--;
      if (depth < 0) {
        throw new Error(
          "C\u1EA5u tr\xFAc ngo\u1EB7c SQL kh\xF4ng h\u1EE3p l\u1EC7."
        );
      }
      i++;
      continue;
    }
    if (ch === ";") {
      if (depth !== 0) {
        throw new Error(
          "D\u1EA5u ph\xE2n c\xE1ch SQL kh\xF4ng h\u1EE3p l\u1EC7."
        );
      }
      terminated = true;
      i++;
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      const start = i;
      i++;
      while (i < query.length && /[a-zA-Z0-9_$#@]/.test(query[i])) {
        i++;
      }
      const word = query.slice(start, i).toUpperCase();
      allWords.push(word);
      if (depth === 0) {
        topLevelWords.push(word);
      }
      continue;
    }
    i++;
  }
  if (depth !== 0) {
    throw new Error(
      "C\u1EA5u tr\xFAc ngo\u1EB7c SQL kh\xF4ng ho\xE0n ch\u1EC9nh."
    );
  }
  const firstKeyword = topLevelWords[0];
  let statementType = firstKeyword;
  if (firstKeyword === "WITH") {
    const statementKeywords = [
      "SELECT",
      "INSERT",
      "UPDATE",
      "DELETE",
      "MERGE"
    ];
    statementType = topLevelWords.slice(1).find((word) => statementKeywords.includes(word)) || "";
  }
  if (statementType !== "SELECT") {
    throw new Error(
      "Full Query Export ch\u1EC9 h\u1ED7 tr\u1EE3 SELECT ho\u1EB7c CTE SELECT."
    );
  }
  if (allWords.includes("INTO")) {
    throw new Error(
      "Kh\xF4ng h\u1ED7 tr\u1EE3 SELECT INTO trong Full Export."
    );
  }
  return query;
}

// src/database/query/exportQueryService.ts
async function streamFullTableData(cfg, tableName, options) {
  const safeTableName = quoteExportTableName(tableName);
  const query = `SELECT * FROM ${safeTableName}`;
  return streamQueryRows(
    cfg,
    query,
    options
  );
}
async function streamFullCustomQueryData(cfg, rawQuery, options) {
  const safeQuery = validateReadOnlySelectQuery(rawQuery);
  return streamQueryRows(
    cfg,
    safeQuery,
    options
  );
}

// src/sqlService.ts
async function clearAllPoolsAndCache() {
  clearQueryCache();
  await closeAllPools();
}

// src/commands/dbCommands.ts
var vscode8 = __toESM(require("vscode"));

// src/dbTreeProvider.ts
var vscode2 = __toESM(require("vscode"));
var DbTreeItem = class extends vscode2.TreeItem {
  constructor(label, collapsibleState, itemType, dbConfig, tableName) {
    super(label, collapsibleState);
    this.label = label;
    this.collapsibleState = collapsibleState;
    this.itemType = itemType;
    this.dbConfig = dbConfig;
    this.tableName = tableName;
    if (itemType === "database") {
      this.iconPath = new vscode2.ThemeIcon("database");
      this.description = `${dbConfig?.server} \u2022 ${dbConfig?.database}`;
      this.contextValue = "databaseItem";
    } else if (itemType === "table") {
      this.iconPath = new vscode2.ThemeIcon("table");
      this.contextValue = "tableItem";
      this.command = {
        command: "sql-table-reader.openTableFromTree",
        title: "M\u1EDF b\u1EA3ng d\u1EEF li\u1EC7u",
        arguments: [this.dbConfig, this.tableName]
      };
    } else {
      this.iconPath = new vscode2.ThemeIcon("info");
    }
  }
  label;
  collapsibleState;
  itemType;
  dbConfig;
  tableName;
};
var SqlTreeDataProvider = class _SqlTreeDataProvider {
  constructor(context) {
    this.context = context;
  }
  context;
  _onDidChangeTreeData = new vscode2.EventEmitter();
  onDidChangeTreeData = this._onDidChangeTreeData.event;
  static CACHE_PREFIX = "sqlTableListCache::";
  filterText = "";
  /**
   * Thiết lập từ khóa lọc và cập nhật giao diện Sidebar
   */
  async setFilter(text) {
    this.filterText = text.trim().toLowerCase();
    await vscode2.commands.executeCommand("setContext", "sqlTablesFiltered", this.filterText.length > 0);
    this._onDidChangeTreeData.fire();
  }
  getFilter() {
    return this.filterText;
  }
  async refresh() {
    const keys = this.context.workspaceState.keys();
    for (const key of keys) {
      if (key.startsWith(_SqlTreeDataProvider.CACHE_PREFIX)) {
        await this.context.workspaceState.update(key, void 0);
      }
    }
    this._onDidChangeTreeData.fire();
  }
  getTreeItem(element) {
    return element;
  }
  async getChildren(element) {
    if (!element) {
      const configs = loadConfigsFromFile();
      if (configs.length === 0) {
        return [
          new DbTreeItem(
            "Ch\u01B0a c\xF3 dbconfig.json (Ch\u1EA1y l\u1EC7nh Read Table \u0111\u1EC3 t\u1EA1o m\u1EABu)",
            vscode2.TreeItemCollapsibleState.None,
            "message"
          )
        ];
      }
      const items = [];
      if (this.filterText) {
        const filterBanner = new DbTreeItem(
          `\u0110ang l\u1ECDc: "${this.filterText}" (B\u1EA5m n\xFAt X\xF3a b\u1ED9 l\u1ECDc \u0111\u1EC3 h\u1EE7y)`,
          vscode2.TreeItemCollapsibleState.None,
          "message"
        );
        filterBanner.iconPath = new vscode2.ThemeIcon("filter-filled");
        items.push(filterBanner);
      }
      for (const cfg of configs) {
        const storageKey = _SqlTreeDataProvider.CACHE_PREFIX + getConnectionKey(cfg);
        const hasCache = this.context.workspaceState.get(storageKey) !== void 0;
        const state = hasCache || this.filterText ? vscode2.TreeItemCollapsibleState.Expanded : vscode2.TreeItemCollapsibleState.Collapsed;
        items.push(
          new DbTreeItem(
            cfg.name || cfg.database || "SQL Server",
            state,
            "database",
            cfg
          )
        );
      }
      return items;
    }
    if (element.itemType === "database" && element.dbConfig) {
      const cfg = element.dbConfig;
      const storageKey = _SqlTreeDataProvider.CACHE_PREFIX + getConnectionKey(cfg);
      let tables = this.context.workspaceState.get(storageKey);
      if (!tables) {
        try {
          tables = await fetchTableList(cfg);
          if (tables.length > 0) {
            await this.context.workspaceState.update(storageKey, tables);
          }
        } catch (err) {
          vscode2.window.showErrorMessage(`L\u1ED7i k\u1EBFt n\u1ED1i [${cfg.name || cfg.database}]: ${err.message}`);
          return [new DbTreeItem(`L\u1ED7i k\u1EBFt n\u1ED1i: ${err.message}`, vscode2.TreeItemCollapsibleState.None, "message")];
        }
      }
      if (!tables || tables.length === 0) {
        return [new DbTreeItem("(Kh\xF4ng c\xF3 b\u1EA3ng n\xE0o)", vscode2.TreeItemCollapsibleState.None, "message")];
      }
      const filteredTables = this.filterText ? tables.filter((tbl) => tbl.toLowerCase().includes(this.filterText)) : tables;
      if (filteredTables.length === 0) {
        return [
          new DbTreeItem(
            `(Kh\xF4ng t\xECm th\u1EA5y b\u1EA3ng kh\u1EDBp "${this.filterText}")`,
            vscode2.TreeItemCollapsibleState.None,
            "message"
          )
        ];
      }
      return filteredTables.map(
        (tbl) => new DbTreeItem(tbl, vscode2.TreeItemCollapsibleState.None, "table", cfg, tbl)
      );
    }
    return [];
  }
};

// src/commands/tableGridPanel.ts
var vscode6 = __toESM(require("vscode"));

// src/gridView.ts
var vscode3 = __toESM(require("vscode"));
var fs = __toESM(require("fs"));
var path = __toESM(require("path"));
function escapeHtml(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}
function escapeTextarea(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function getWebviewContent(webview, extensionUri, title, rows, fromCache, timestamp, primaryKeys = [], schemas = [], currentQuery = "", isReadOnly = false, tableNames = [], tableName = "", pagination, resultSets, fullExportMode = "table") {
  const htmlFilePath = path.join(extensionUri.fsPath, "wwwroot", "index.html");
  let html = fs.readFileSync(htmlFilePath, "utf8");
  const getWebviewUri = (...segments) => webview.asWebviewUri(vscode3.Uri.joinPath(extensionUri, "wwwroot", ...segments)).toString();
  const resultList = Array.isArray(resultSets) ? resultSets : [];
  const firstResultColumns = resultList[0]?.columns || [];
  const columns = firstResultColumns.length > 0 ? firstResultColumns : rows.length > 0 ? Object.keys(rows[0]) : schemas.map((s) => s.columnName);
  const isMultiResult = resultList.length > 1;
  const pkSet = new Set(primaryKeys.map((k) => k.toLowerCase()));
  const schemaMap = {};
  for (const s of schemas) {
    schemaMap[s.columnName.toLowerCase()] = s;
  }
  const tableBodyContent = isMultiResult ? buildMultiResultTabsHtml(resultList) : columns.length > 0 ? buildTableHtml(rows, columns, pkSet, schemaMap, isReadOnly) : `<div style="padding: 24px; text-align: center; color: var(--vscode-descriptionForeground);">
             Ch\u01B0a c\xF3 d\u1EEF li\u1EC7u hi\u1EC3n th\u1ECB. H\xE3y nh\u1EADp c\xE2u l\u1EC7nh SQL \u1EDF tr\xEAn v\xE0 nh\u1EA5n <b>Ctrl + Enter</b> \u0111\u1EC3 th\u1EF1c thi.
           </div>`;
  const timeStr = new Date(timestamp).toLocaleTimeString("vi-VN");
  const badgeHtml = fromCache ? `<span class="badge cache">\u26A1 T\u1EEB Cache (${timeStr})</span>` : `<span class="badge live">\u{1F7E2} D\u1EEF li\u1EC7u m\u1EDBi (${timeStr})</span>`;
  const modeBadgeHtml = isReadOnly ? `<span class="badge pk">\u{1F441}\uFE0F Custom Query (Ch\u1EC9 xem)</span>` : primaryKeys.length > 0 ? `<span class="badge pk">\u{1F511} Key: ${escapeHtml(primaryKeys.join(", "))}</span>` : `<span class="badge nopk">\u26A0\uFE0F Kh\xF4ng c\xF3 Key (Update theo t\u1EA5t c\u1EA3 c\u1ED9t)</span>`;
  const crudButtonsHtml = isReadOnly ? "" : `<button class="btn-create" onclick="createNewRow()">\u2795 Th\xEAm d\xF2ng</button>
           <button id="saveBtn" class="btn-save" onclick="saveAllChanges()">\u{1F4BE} L\u01B0u thay \u0111\u1ED5i (<span id="changeCount">0</span>)</button>
           <button onclick="refreshData()">\u{1F504} L\xE0m m\u1EDBi</button>`;
  const hintHtml = isReadOnly ? `<div class="hint">\u{1F4A1} Nh\u1EADp c\xE2u l\u1EC7nh SQL v\xE0o khung tr\xEAn v\xE0 nh\u1EA5n <b>Ctrl + Enter</b> \u0111\u1EC3 xem k\u1EBFt qu\u1EA3.</div>` : `<div class="hint">\u{1F4A1} <b>Double-click</b> v\xE0o \xF4 \u0111\u1EC3 s\u1EEDa (hi\u1EC7n n\xFAt <b>NULL</b> &amp; <b>GETDATE()</b>). B\u1EA5m <b>\u{1F4CB}</b> \u0111\u1EC3 nh\xE2n b\u1EA3n, <b>\u{1F5D1}\uFE0F</b> \u0111\u1EC3 \u0111\xE1nh d\u1EA5u x\xF3a.</div>`;
  const initialState = {
    originalRows: rows,
    columns,
    schemaMap,
    pkList: Array.from(pkSet),
    availableTables: tableNames,
    currentTableName: tableName || "dbo.TenBang",
    // Trạng thái quyền chỉnh sửa của Grid hiện tại.
    isReadOnly,
    resultSets: resultList.map((result, index) => {
      const resultSchemaMap = {};
      for (const schema of result.schema || []) {
        resultSchemaMap[schema.columnName.toLowerCase()] = schema;
      }
      return {
        index: result.index,
        name: result.name,
        rows: result.rows,
        columns: result.columns,
        rowCount: result.rowCount,
        schema: result.schema || [],
        schemaMap: resultSchemaMap,
        pkList: result.primaryKeys || [],
        currentTableName: result.sourceTable || tableName,
        sourceTable: result.sourceTable,
        canEdit: result.canEdit === true,
        readOnlyReason: result.readOnlyReason
      };
    }),
    pagination: pagination || {
      isPaginated: false,
      page: 1,
      pageSize: 100,
      totalRows: rows.length
    }
  };
  const fullExportButtonsHtml = fullExportMode === "query" ? `
        <button
            onclick="exportFullQuery('csv')"
            title="Xu\u1EA5t to\xE0n b\u1ED9 k\u1EBFt qu\u1EA3 Result \u0111ang ch\u1ECDn ra CSV">
            \u{1F4E6} Full Result CSV
        </button>

        <button
            onclick="exportFullQuery('json')"
            title="Xu\u1EA5t to\xE0n b\u1ED9 k\u1EBFt qu\u1EA3 Result \u0111ang ch\u1ECDn ra JSON">
            \u{1F4E6} Full Result JSON
        </button>
      ` : `
        <button
            onclick="exportFullTable('csv')"
            title="Xu\u1EA5t to\xE0n b\u1ED9 b\u1EA3ng SQL Server ra CSV">
            \u{1F4E6} Full Table CSV
        </button>

        <button
            onclick="exportFullTable('json')"
            title="Xu\u1EA5t to\xE0n b\u1ED9 b\u1EA3ng SQL Server ra JSON">
            \u{1F4E6} Full Table JSON
        </button>
      `;
  const sqlGenBarHtml = isMultiResult ? "" : `
        <div class="sql-gen-bar">
            <span>\u{1F9FE} <b>Sinh SQL (<span id="selectedRowCount">0</span> d\xF2ng \u0111ang ch\u1ECDn):</b></span>
            <button onclick="generateBatchSql('SELECT')">SELECT</button>
            <button onclick="generateBatchSql('INSERT')">INSERT</button>
            <button onclick="generateBatchSql('UPDATE')">UPDATE</button>
            <button onclick="generateBatchSql('DELETE')">DELETE</button>
            <span style="opacity: 0.7; font-size: 11px;">
                (T\u1EF1 \u0111\u1ED9ng \u0111\u01B0a l\xEAn \xF4 SQL Editor &amp; Copy v\xE0o Clipboard)
            </span>
        </div>
    `;
  const replacements = {
    "{{cspSource}}": webview.cspSource,
    "{{cssUri}}": getWebviewUri("grid.css"),
    "{{stateJsUri}}": getWebviewUri("js", "stateAndHelpers.js"),
    "{{rowActionsJsUri}}": getWebviewUri("js", "rowActions.js"),
    "{{cellEditorJsUri}}": getWebviewUri("js", "cellEditor.js"),
    "{{exportManagerJsUri}}": getWebviewUri("js", "exportManager.js"),
    "{{toolbarActionsJsUri}}": getWebviewUri("js", "toolbarActions.js"),
    "{{sqlEditorJsUri}}": getWebviewUri("js", "sqlEditor.js"),
    "{{sqlGeneratorJsUri}}": getWebviewUri("js", "sqlGenerator.js"),
    "{{sqlLexerJsUri}}": getWebviewUri(
      "js",
      "sqlEditor",
      "sqlLexer.js"
    ),
    "{{sqlTableResolverJsUri}}": getWebviewUri(
      "js",
      "sqlTableResolver.js"
    ),
    "{{sqlHighlighterJsUri}}": getWebviewUri(
      "js",
      "sqlEditor",
      "sqlHighlighter.js"
    ),
    "{{sqlAutocompleteJsUri}}": getWebviewUri(
      "js",
      "sqlEditor",
      "sqlAutocomplete.js"
    ),
    "{{sqlEditorActionsJsUri}}": getWebviewUri(
      "js",
      "sqlEditor",
      "sqlEditorActions.js"
    ),
    "{{sqlEditorUIJsUri}}": getWebviewUri(
      "js",
      "sqlEditor",
      "sqlEditorUI.js"
    ),
    "{{sqlEditorEntryJsUri}}": getWebviewUri(
      "js",
      "sqlEditor",
      "sqlEditor.js"
    ),
    "{{sqlPaginationJsUri}}": getWebviewUri(
      "js",
      "sqlEditor",
      "sqlPagination.js"
    ),
    "{{sqlFormatterJsUri}}": getWebviewUri(
      "js",
      "sqlEditor",
      "sqlFormatter.js"
    ),
    "{{title}}": escapeHtml(title),
    "{{rowCount}}": String(rows.length),
    "{{badgeHtml}}": badgeHtml,
    "{{modeBadgeHtml}}": modeBadgeHtml,
    "{{crudButtonsHtml}}": crudButtonsHtml,
    "{{fullExportButtonsHtml}}": fullExportButtonsHtml,
    "{{sqlGenBarHtml}}": sqlGenBarHtml,
    "{{hintHtml}}": hintHtml,
    "{{currentQuery}}": escapeTextarea(currentQuery),
    "{{tableBodyContent}}": tableBodyContent,
    "{{initialStateJson}}": JSON.stringify(initialState).replace(/</g, "\\u003c")
  };
  for (const [key, value] of Object.entries(replacements)) {
    html = html.split(key).join(value);
  }
  return html;
}
function formatResultCell(value) {
  if (value === null || value === void 0) {
    return "NULL";
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === "object") {
    return JSON.stringify(value) ?? String(value);
  }
  return String(value);
}
function buildMultiResultTabsHtml(resultSets) {
  const tabsHtml = resultSets.map((result, index) => {
    const activeClass = index === 0 ? "active" : "";
    const editable = result.canEdit && result.sourceTable && result.primaryKeys.length > 0;
    const statusHtml = editable ? '<span class="result-tab-status editable">CRUD Ready</span>' : '<span class="result-tab-status readonly">Read-only</span>';
    return `
            <button
                type="button"
                class="result-tab ${activeClass}"
                id="result-tab-${index}"
                role="tab"
                aria-selected="${index === 0}"
                aria-controls="result-panel-${index}"
                onclick="activateResultTab(${index})"
            >
                <span>${escapeHtml(result.name || `Result ${index + 1}`)}</span>
                <span class="result-tab-count">
                    ${result.rowCount.toLocaleString("vi-VN")}
                </span>
                ${statusHtml}
            </button>
        `;
  }).join("");
  const panelsHtml = resultSets.map((result, index) => {
    const activeClass = index === 0 ? "active" : "";
    const columns = result.columns || [];
    const rows = result.rows || [];
    const editable = result.canEdit && !!result.sourceTable && result.primaryKeys.length > 0;
    const pkSet = new Set(
      result.primaryKeys.map((key) => key.toLowerCase())
    );
    const schemaMap = {};
    for (const schema of result.schema || []) {
      schemaMap[schema.columnName.toLowerCase()] = schema;
    }
    const crudToolbar = editable ? `
                <div class="result-crud-bar">
                    <span class="result-source-label">
                        ${escapeHtml(result.sourceTable)}
                    </span>

                    <button
                        class="btn-create"
                        onclick="createNewRow()"
                    >
                        \u2795 Th\xEAm d\xF2ng
                    </button>

                    <button
                        id="saveBtn-${index}"
                        class="btn-save result-save-btn"
                        onclick="saveAllChanges()"
                        style="display:none"
                    >
                        \u{1F4BE} L\u01B0u thay \u0111\u1ED5i
                        (<span class="result-change-count">0</span>)
                    </button>
                </div>
            ` : `
                <div class="result-readonly-info">
                    ${escapeHtml(
      result.readOnlyReason || "Result ch\u1EC9 h\u1ED7 tr\u1EE3 xem d\u1EEF li\u1EC7u."
    )}
                </div>
            `;
    const actionHeader = editable ? '<th class="action-col">Thao t\xE1c</th>' : "";
    const headerCells = columns.map((col) => {
      const lower = col.toLowerCase();
      const isPk = pkSet.has(lower);
      const isIdentity = schemaMap[lower]?.isIdentity;
      const dtype = schemaMap[lower]?.dataType || "";
      return `
                <th title="${escapeHtml(dtype)}">
                    ${isPk ? "\u{1F511} " : ""}
                    ${escapeHtml(col)}
                    ${isIdentity ? " (ID)" : ""}
                </th>
            `;
    }).join("");
    const rowsHtml = rows.map((row, rowIndex) => {
      const actionCell = editable ? `
                    <td class="action-col">
                        <button
                            class="icon-btn"
                            title="Nh\xE2n b\u1EA3n d\xF2ng"
                            onclick="cloneRow(${rowIndex})"
                        >\u{1F4CB}</button>

                        <button
                            class="icon-btn danger"
                            title="\u0110\xE1nh d\u1EA5u x\xF3a"
                            onclick="toggleDeleteRow(${rowIndex})"
                        >\u{1F5D1}\uFE0F</button>
                    </td>
                ` : "";
      const cells = columns.map((col) => {
        const lower = col.toLowerCase();
        const isPk = pkSet.has(lower);
        const isIdentity = schemaMap[lower]?.isIdentity || false;
        const dtype = schemaMap[lower]?.dataType || "";
        const value = row[col];
        const displayValue = formatResultCell(value);
        const isNull = value === null || value === void 0;
        const locked = !editable || isPk || isIdentity;
        const classes = [
          isNull ? "null-val" : "",
          editable && isPk ? "pk-cell" : "",
          editable && isIdentity ? "pk-cell" : "",
          !locked ? "editable-cell" : ""
        ].filter(Boolean).join(" ");
        return `
                    <td
                        class="${classes}"
                        data-row="${rowIndex}"
                        data-col="${escapeHtml(col)}"
                        data-dtype="${escapeHtml(dtype)}"
                        data-locked="${locked}"
                    >${escapeHtml(displayValue)}</td>
                `;
      }).join("");
      return `
                <tr data-row-index="${rowIndex}">
                    ${actionCell}
                    ${cells}
                </tr>
            `;
    }).join("");
    const tableHtml = columns.length > 0 ? `
                <table class="result-data-table">
                    <thead>
                        <tr>
                            ${actionHeader}
                            ${headerCells}
                        </tr>
                    </thead>

                    <tbody
                        id="result-grid-body-${index}"
                        class="result-grid-body"
                    >
                        ${rowsHtml}
                    </tbody>
                </table>
            ` : `
                <div class="result-empty">
                    Result Set kh\xF4ng c\xF3 c\u1ED9t d\u1EEF li\u1EC7u.
                </div>
            `;
    return `
            <section
                class="result-grid-panel ${activeClass}"
                id="result-panel-${index}"
                data-result-index="${index}"
                data-filter=""
                role="tabpanel"
                aria-labelledby="result-tab-${index}"
            >
                ${crudToolbar}

                <div class="result-grid-info">
                    <span>${columns.length} c\u1ED9t</span>
                    <span>${rows.length.toLocaleString("vi-VN")} d\xF2ng</span>
                </div>

                <div class="result-grid-scroll">
                    ${tableHtml}
                </div>
            </section>
        `;
  }).join("");
  return `
        <div class="result-viewer">
            <div class="result-tabs" role="tablist">
                ${tabsHtml}
            </div>

            <div class="result-panels">
                ${panelsHtml}
            </div>
        </div>
    `;
}
function buildTableHtml(rows, columns, pkSet, schemaMap, isReadOnly) {
  const chkHeader = `<th class="chk-col"><input type="checkbox" id="selectAllChk" title="Ch\u1ECDn/B\u1ECF ch\u1ECDn t\u1EA5t c\u1EA3" onchange="toggleSelectAllRows(this)" /></th>`;
  const actionHeader = isReadOnly ? "" : `<th class="action-col">Thao t\xE1c</th>`;
  const headerCells = columns.map((col) => {
    const lower = col.toLowerCase();
    const isPk = pkSet.has(lower);
    const isId = schemaMap[lower]?.isIdentity;
    const dtype = schemaMap[lower]?.dataType || "";
    return `<th title="${escapeHtml(dtype)}">${isPk ? "\u{1F511} " : ""}${escapeHtml(col)}${isId ? " (ID)" : ""}</th>`;
  });
  const rowsHtml = rows.map((row, rowIndex) => {
    const chkCell = `<td class="chk-col"><input type="checkbox" class="row-chk" data-row-index="${rowIndex}" onchange="onRowCheckboxChange(${rowIndex}, this)" /></td>`;
    const actionCell = isReadOnly ? "" : `<td class="action-col">
            <button class="icon-btn" title="Nh\xE2n b\u1EA3n d\xF2ng (Clone)" onclick="cloneRow(${rowIndex})">\u{1F4CB}</button>
            <button class="icon-btn" title="Ch\u1ECDn sinh SQL cho d\xF2ng n\xE0y" onclick="generateSqlForSingleRow(${rowIndex})">\u{1F9FE}</button>
            <button class="icon-btn danger" title="X\xF3a d\xF2ng (Delete)" onclick="toggleDeleteRow(${rowIndex})">\u{1F5D1}\uFE0F</button>
        </td>`;
    const cells = columns.map((col) => {
      const lower = col.toLowerCase();
      const isPk = pkSet.has(lower);
      const isId = schemaMap[lower]?.isIdentity || false;
      const dtype = schemaMap[lower]?.dataType || "";
      const val = row[col];
      const displayVal = val === null || val === void 0 ? "NULL" : val instanceof Date ? val.toISOString() : typeof val === "object" ? JSON.stringify(val) : String(val);
      const isComputed = schemaMap[lower]?.isComputed || false;
      const isRowVersion = schemaMap[lower]?.isRowVersion || false;
      const isLocked = isReadOnly || isPk || isId || isComputed || isRowVersion;
      const classes = [
        val === null || val === void 0 ? "null-val" : "",
        isLocked ? isReadOnly ? "" : "pk-cell" : "editable-cell"
      ].filter(Boolean).join(" ");
      return `<td class="${classes}" data-row="${rowIndex}" data-col="${escapeHtml(col)}" data-dtype="${escapeHtml(dtype)}" data-locked="${isLocked}">${escapeHtml(displayVal)}</td>`;
    }).join("");
    return `<tr data-row-index="${rowIndex}">${chkCell}${actionCell}${cells}</tr>`;
  }).join("");
  return `<table id="dataTable"><thead><tr>${chkHeader}${actionHeader}${headerCells.join("")}</tr></thead><tbody id="tableBody">${rowsHtml}</tbody></table>`;
}

// src/export/fullExportController.ts
var vscode5 = __toESM(require("vscode"));

// src/export/streamExportWriter.ts
var fs2 = __toESM(require("fs"));
var path2 = __toESM(require("path"));
var import_crypto = require("crypto");
function createError(message) {
  return new Error(message);
}
function serializeJsonRow(row) {
  const result = JSON.stringify(row, (_key, value) => {
    return typeof value === "bigint" ? value.toString() : value;
  });
  if (result === void 0) {
    throw createError("Kh\xF4ng th\u1EC3 serialize d\xF2ng d\u1EEF li\u1EC7u JSON.");
  }
  return result;
}
function valueToCsvText(value) {
  if (value === null || value === void 0) {
    return "";
  }
  if (typeof value === "bigint") {
    return value.toString();
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? "" : value.toISOString();
  }
  if (Buffer.isBuffer(value)) {
    return value.toString("base64");
  }
  if (value instanceof Uint8Array) {
    return Buffer.from(value).toString("base64");
  }
  if (typeof value === "object") {
    return JSON.stringify(value, (_key, item) => {
      return typeof item === "bigint" ? item.toString() : item;
    }) ?? "";
  }
  return String(value);
}
function protectCsvFormula(value, text) {
  if (typeof value !== "string") {
    return text;
  }
  const normalized = value.replace(
    /^[\s\u0000-\u001F\u007F\uFEFF]+/u,
    ""
  );
  return /^[=+\-@]/.test(normalized) ? `'${text}` : text;
}
function escapeCsvCell(value) {
  let text = valueToCsvText(value);
  text = protectCsvFormula(value, text);
  if (/[",\r\n]/.test(text)) {
    text = `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}
function serializeCsvHeader(columns) {
  return columns.map((col) => escapeCsvCell(col)).join(",");
}
async function createStreamExportWriter(targetUri, format) {
  if (format !== "csv" && format !== "json") {
    throw createError("\u0110\u1ECBnh d\u1EA1ng Export kh\xF4ng \u0111\u01B0\u1EE3c h\u1ED7 tr\u1EE3.");
  }
  if (targetUri.scheme !== "file") {
    throw createError(
      "Streaming Export hi\u1EC7n ch\u1EC9 h\u1ED7 tr\u1EE3 \u0111\u01B0\u1EDDng d\u1EABn file://."
    );
  }
  const targetPath = targetUri.fsPath;
  const directory = path2.dirname(targetPath);
  const baseName = path2.basename(targetPath);
  const tempPath = path2.join(
    directory,
    `.${baseName}.${(0, import_crypto.randomBytes)(8).toString("hex")}.tmp`
  );
  const stream = fs2.createWriteStream(tempPath, {
    flags: "wx",
    encoding: "utf8"
  });
  let streamError;
  let columns = [];
  let columnsReceived = false;
  let rowCount = 0;
  let lifecycle = "open";
  let operationQueue = Promise.resolve();
  let streamClosed = false;
  const closePromise = new Promise((resolve) => {
    stream.once("close", () => {
      streamClosed = true;
      resolve();
    });
  });
  stream.on("error", (error) => {
    streamError = error;
  });
  function throwIfStreamFailed() {
    if (streamError) {
      throw streamError;
    }
    if (stream.destroyed) {
      throw createError("File Stream \u0111\xE3 b\u1ECB \u0111\xF3ng.");
    }
  }
  async function writeChunk(chunk) {
    if (lifecycle === "aborting" || lifecycle === "aborted" || lifecycle === "finalized") {
      throw createError("Export Writer kh\xF4ng c\xF2n ho\u1EA1t \u0111\u1ED9ng.");
    }
    throwIfStreamFailed();
    await new Promise((resolve, reject) => {
      stream.write(chunk, (error) => {
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      });
    });
    throwIfStreamFailed();
  }
  function enqueueOperation(operation) {
    if (lifecycle !== "open") {
      return Promise.reject(
        createError("Export Writer kh\xF4ng \u1EDF tr\u1EA1ng th\xE1i ghi.")
      );
    }
    const result = operationQueue.then(async () => {
      if (lifecycle !== "open") {
        throw createError(
          "Export Writer kh\xF4ng c\xF2n nh\u1EADn d\u1EEF li\u1EC7u."
        );
      }
      throwIfStreamFailed();
      return operation();
    });
    operationQueue = result.then(
      () => void 0
    );
    return result;
  }
  async function onColumns(incomingColumns) {
    return enqueueOperation(async () => {
      if (columnsReceived) {
        throw createError(
          "Metadata c\u1ED9t \u0111\xE3 \u0111\u01B0\u1EE3c kh\u1EDFi t\u1EA1o."
        );
      }
      if (!Array.isArray(incomingColumns)) {
        throw createError("Metadata c\u1ED9t kh\xF4ng h\u1EE3p l\u1EC7.");
      }
      columns = incomingColumns.slice();
      columnsReceived = true;
      if (format === "csv") {
        const header = serializeCsvHeader(columns);
        await writeChunk(
          "\uFEFF" + header + "\r\n"
        );
      } else {
        await writeChunk("[");
      }
    });
  }
  async function onRow(row) {
    return enqueueOperation(async () => {
      if (!row || typeof row !== "object" || Array.isArray(row)) {
        throw createError(
          "D\xF2ng d\u1EEF li\u1EC7u SQL kh\xF4ng h\u1EE3p l\u1EC7."
        );
      }
      if (!columnsReceived) {
        columns = Object.keys(row);
        columnsReceived = true;
        if (format === "csv") {
          await writeChunk(
            "\uFEFF" + serializeCsvHeader(columns) + "\r\n"
          );
        } else {
          await writeChunk("[");
        }
      }
      if (format === "csv") {
        const line = columns.map((col) => escapeCsvCell(row[col])).join(",");
        await writeChunk(line + "\r\n");
      } else {
        const json = serializeJsonRow(row);
        const prefix = rowCount > 0 ? "," : "";
        await writeChunk(prefix + json);
      }
      rowCount++;
    });
  }
  async function endStream() {
    const finishPromise = new Promise((resolve, reject) => {
      const cleanup = () => {
        stream.removeListener("finish", onFinish);
        stream.removeListener("error", onError);
        stream.removeListener("close", onClose);
      };
      const onFinish = () => {
        cleanup();
        resolve();
      };
      const onError = (error) => {
        cleanup();
        reject(error);
      };
      const onClose = () => {
        if (!stream.writableFinished) {
          cleanup();
          reject(
            streamError || createError(
              "File Stream \u0111\xF3ng tr\u01B0\u1EDBc khi ghi ho\xE0n t\u1EA5t."
            )
          );
        }
      };
      stream.once("finish", onFinish);
      stream.once("error", onError);
      stream.once("close", onClose);
      stream.end();
    });
    await finishPromise;
    await closePromise;
    if (streamError) {
      throw streamError;
    }
  }
  async function finalize() {
    if (lifecycle === "finalized") {
      return;
    }
    if (lifecycle === "aborting" || lifecycle === "aborted") {
      throw createError("Export \u0111\xE3 b\u1ECB h\u1EE7y.");
    }
    if (lifecycle === "finalizing") {
      throw createError("Export \u0111ang \u0111\u01B0\u1EE3c k\u1EBFt th\xFAc.");
    }
    lifecycle = "finalizing";
    const finalizeOperation = operationQueue.then(async () => {
      if (streamError) {
        throw streamError;
      }
      if (stream.destroyed) {
        throw createError("File Stream \u0111\xE3 b\u1ECB \u0111\xF3ng.");
      }
      if (format === "json") {
        if (!columnsReceived) {
          await writeChunk("[");
          columnsReceived = true;
        }
        await writeChunk("]");
      } else if (!columnsReceived) {
        await writeChunk("\uFEFF");
      }
      await endStream();
      await fs2.promises.rename(tempPath, targetPath);
      lifecycle = "finalized";
    });
    operationQueue = finalizeOperation.then(
      () => void 0
    );
    return finalizeOperation;
  }
  async function abort() {
    if (lifecycle === "finalized" || lifecycle === "aborted") {
      return;
    }
    if (lifecycle === "aborting") {
      await closePromise;
      return;
    }
    lifecycle = "aborting";
    if (!stream.destroyed) {
      stream.destroy();
    }
    try {
      await operationQueue;
    } catch {
    }
    if (!streamClosed) {
      await closePromise;
    }
    try {
      await fs2.promises.unlink(tempPath);
    } catch (error) {
      if (error.code !== "ENOENT") {
        throw error;
      }
    }
    lifecycle = "aborted";
  }
  return {
    onColumns,
    onRow,
    finalize,
    abort
  };
}

// src/commands/gridHelpers.ts
var vscode4 = __toESM(require("vscode"));
var TABLE_CACHE_PREFIX = "sqlTableListCache::";
var SCHEMA_CACHE_PREFIX = "sqlTableSchemaCache::";
var MAX_SCHEMA_CACHE_TABLES = 200;
async function getCachedOrLiveTables(context, cfg) {
  const storageKey = TABLE_CACHE_PREFIX + getConnectionKey(cfg);
  let tables = context.workspaceState.get(storageKey);
  if (!tables || tables.length === 0) {
    try {
      tables = await fetchTableList(cfg);
      if (tables.length > 0) {
        await context.workspaceState.update(
          storageKey,
          tables
        );
      }
    } catch {
      tables = [];
    }
  }
  return tables || [];
}
async function getCachedOrLiveTableSchema(context, cfg, tableName) {
  const connectionKey = getConnectionKey(cfg);
  const normalizedTableName = tableName.replace(/\s+/g, "").replace(/[\[\]]/g, "").toLowerCase();
  const storageKey = SCHEMA_CACHE_PREFIX + connectionKey;
  const cache = context.workspaceState.get(
    storageKey,
    {}
  ) || {};
  const cachedSchema = cache[normalizedTableName];
  if (Array.isArray(cachedSchema) && cachedSchema.length > 0) {
    return cachedSchema;
  }
  const schema = await fetchTableSchema(
    cfg,
    tableName
  );
  if (schema.length === 0) {
    return [];
  }
  const updatedCache = {
    ...cache
  };
  delete updatedCache[normalizedTableName];
  updatedCache[normalizedTableName] = schema;
  const cacheKeys = Object.keys(updatedCache);
  while (cacheKeys.length > MAX_SCHEMA_CACHE_TABLES) {
    const oldestKey = cacheKeys.shift();
    if (oldestKey) {
      delete updatedCache[oldestKey];
    }
  }
  await context.workspaceState.update(
    storageKey,
    updatedCache
  );
  return schema;
}
function postWebviewToast(panel, type, text) {
  setTimeout(() => {
    panel.webview.postMessage({
      command: "notifyToast",
      type,
      text
    });
  }, 150);
}
async function handleExportMessage(panel, message, defaultBaseName) {
  if (!message || typeof message !== "object") {
    postWebviewToast(
      panel,
      "error",
      "D\u1EEF li\u1EC7u Export kh\xF4ng h\u1EE3p l\u1EC7."
    );
    return;
  }
  const payload = message;
  if (payload.format !== "csv" && payload.format !== "json") {
    postWebviewToast(
      panel,
      "error",
      "\u0110\u1ECBnh d\u1EA1ng Export kh\xF4ng \u0111\u01B0\u1EE3c h\u1ED7 tr\u1EE3."
    );
    return;
  }
  if (typeof payload.content !== "string") {
    postWebviewToast(
      panel,
      "error",
      "N\u1ED9i dung t\u1EC7p Export kh\xF4ng h\u1EE3p l\u1EC7."
    );
    return;
  }
  const ext = payload.format;
  const baseName = defaultBaseName.trim() || "export";
  const cleanName = baseName.replace(/[^a-zA-Z0-9._-]/g, "_") || "export";
  try {
    const saveUri = await vscode4.window.showSaveDialog({
      defaultUri: vscode4.Uri.file(
        `${cleanName}.${ext}`
      ),
      filters: ext === "csv" ? { "CSV Files": ["csv"] } : { "JSON Files": ["json"] }
    });
    if (!saveUri) {
      return;
    }
    const contentBuffer = Buffer.from(
      payload.content,
      "utf8"
    );
    await vscode4.workspace.fs.writeFile(
      saveUri,
      contentBuffer
    );
    const savedLocation = saveUri.scheme === "file" ? saveUri.fsPath : saveUri.toString();
    postWebviewToast(
      panel,
      "success",
      `\u0110\xE3 xu\u1EA5t t\u1EC7p th\xE0nh c\xF4ng: ${savedLocation}`
    );
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    postWebviewToast(
      panel,
      "error",
      `L\u1ED7i l\u01B0u t\u1EC7p: ${errorMessage}`
    );
  }
}
function extractSingleTableName(sqlQuery) {
  const cleanSql = sqlQuery.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\r\n]*/g, " ");
  if (/\bJOIN\b/i.test(cleanSql)) {
    return void 0;
  }
  const fromMatch = cleanSql.match(
    /\bFROM\s+((?:\[[^\]]+\]|[a-zA-Z0-9_]+)(?:\s*\.\s*(?:\[[^\]]+\]|[a-zA-Z0-9_]+))?)(?:\s+(?:AS\s+)?[a-zA-Z0-9_]+)?\s*(?:WHERE|ORDER|GROUP|HAVING|UNION|EXCEPT|INTERSECT|;|$)/i
  );
  if (!fromMatch || !fromMatch[1]) {
    return void 0;
  }
  return fromMatch[1].replace(/\s*\.\s*/g, ".").trim();
}

// src/export/fullExportController.ts
function isValidFormat(value) {
  return value === "csv" || value === "json";
}
function getSafeBaseName(value) {
  let result = value.trim().replace(/[<>:"/\\|?*\x00-\x1F]/g, "_").replace(/[. ]+$/g, "").slice(0, 120);
  result = result || "sql-export";
  result = result.replace(/\.(csv|json)$/i, "");
  result = result.replace(/[. ]+$/g, "");
  return result || "sql-export";
}
function getErrorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}
function isCancelled(error) {
  return error instanceof Error && error.code === "EXPORT_CANCELLED";
}
function createCancelledError2() {
  const error = new Error("Export \u0111\xE3 b\u1ECB h\u1EE7y.");
  error.code = "EXPORT_CANCELLED";
  return error;
}
async function runFullExport(panel, format, defaultBaseName, title, runStream) {
  if (!isValidFormat(format)) {
    postWebviewToast(
      panel,
      "error",
      "\u0110\u1ECBnh d\u1EA1ng Export kh\xF4ng h\u1EE3p l\u1EC7."
    );
    return;
  }
  const baseName = getSafeBaseName(defaultBaseName);
  let saveUri;
  try {
    saveUri = await vscode5.window.showSaveDialog({
      defaultUri: vscode5.Uri.file(
        `${baseName}.${format}`
      ),
      filters: format === "csv" ? { "CSV Files": ["csv"] } : { "JSON Files": ["json"] },
      saveLabel: "Export"
    });
  } catch (error) {
    console.error("[Full Export] Save Dialog error:", error);
    postWebviewToast(
      panel,
      "error",
      `Kh\xF4ng th\u1EC3 m\u1EDF h\u1ED9p tho\u1EA1i l\u01B0u file: ${getErrorMessage(error)}`
    );
    return;
  }
  if (!saveUri) {
    return;
  }
  if (saveUri.scheme !== "file") {
    postWebviewToast(
      panel,
      "error",
      "Streaming Export hi\u1EC7n ch\u1EC9 h\u1ED7 tr\u1EE3 \u0111\u01B0\u1EDDng d\u1EABn file://."
    );
    return;
  }
  await vscode5.window.withProgress(
    {
      location: vscode5.ProgressLocation.Notification,
      title,
      cancellable: true
    },
    async (progress, token) => {
      let writer;
      try {
        if (token.isCancellationRequested) {
          throw createCancelledError2();
        }
        progress.report({
          message: "\u0110ang kh\u1EDFi t\u1EA1o File Writer..."
        });
        const activeWriter = await createStreamExportWriter(
          saveUri,
          format
        );
        writer = activeWriter;
        if (token.isCancellationRequested) {
          throw createCancelledError2();
        }
        let processedRows = 0;
        progress.report({
          message: "\u0110ang \u0111\u1ECDc d\u1EEF li\u1EC7u SQL Server..."
        });
        const result = await runStream({
          cancellationToken: token,
          onColumns: async (columns) => {
            await activeWriter.onColumns(columns);
          },
          onRow: async (row) => {
            await activeWriter.onRow(row);
            processedRows++;
            if (processedRows % 1e3 === 0) {
              progress.report({
                message: `\u0110\xE3 xu\u1EA5t ${processedRows.toLocaleString("vi-VN")} d\xF2ng...`
              });
            }
          }
        });
        if (token.isCancellationRequested) {
          throw createCancelledError2();
        }
        if (result.rowCount !== processedRows) {
          throw new Error(
            `S\u1ED1 d\xF2ng SQL Streaming kh\xF4ng kh\u1EDBp v\u1EDBi s\u1ED1 d\xF2ng Writer \u0111\xE3 ghi. Engine: ${result.rowCount}, Writer: ${processedRows}.`
          );
        }
        progress.report({
          message: `\u0110ang ho\xE0n t\u1EA5t ${processedRows.toLocaleString("vi-VN")} d\xF2ng...`
        });
        await activeWriter.finalize();
        writer = void 0;
        postWebviewToast(
          panel,
          "success",
          `Export th\xE0nh c\xF4ng: ${processedRows.toLocaleString("vi-VN")} d\xF2ng.`
        );
      } catch (error) {
        if (writer) {
          try {
            await writer.abort();
          } catch (cleanupError) {
            console.error(
              "[Full Export] Cleanup error:",
              cleanupError
            );
          }
          writer = void 0;
        }
        if (token.isCancellationRequested || isCancelled(error)) {
          postWebviewToast(
            panel,
            "info",
            "\u0110\xE3 h\u1EE7y Export. File t\u1EA1m \u0111\xE3 \u0111\u01B0\u1EE3c d\u1ECDn d\u1EB9p."
          );
          return;
        }
        console.error("[Full Export]", error);
        postWebviewToast(
          panel,
          "error",
          `Export th\u1EA5t b\u1EA1i: ${getErrorMessage(error)}`
        );
      }
    }
  );
}
async function exportFullTableToFile(panel, cfg, tableName, format, defaultBaseName) {
  await runFullExport(
    panel,
    format,
    defaultBaseName,
    `\u0110ang Export to\xE0n b\u1ED9 b\u1EA3ng ${tableName}...`,
    (options) => streamFullTableData(
      cfg,
      tableName,
      options
    )
  );
}
async function exportFullQueryToFile(panel, cfg, query, format, defaultBaseName) {
  if (!query || !query.trim()) {
    postWebviewToast(
      panel,
      "error",
      "Kh\xF4ng t\xECm th\u1EA5y c\xE2u SQL \u0111\xE3 th\u1EF1c thi \u0111\u1EC3 Export."
    );
    return;
  }
  await runFullExport(
    panel,
    format,
    defaultBaseName,
    "\u0110ang Export to\xE0n b\u1ED9 k\u1EBFt qu\u1EA3 SQL...",
    (options) => streamFullCustomQueryData(
      cfg,
      query,
      options
    )
  );
}

// src/commands/tableGridPanel.ts
async function openTableGrid(context, selectedConfig, tableName) {
  const dbLabel = selectedConfig.name || selectedConfig.database || "SQL Server";
  const defaultQuery = `SELECT TOP 200 * FROM ${tableName}`;
  let lastExecutedQuery;
  await vscode6.window.withProgress(
    {
      location: vscode6.ProgressLocation.Notification,
      title: `\u0110ang t\u1EA3i ${tableName} (${dbLabel})...`,
      cancellable: false
    },
    async () => {
      try {
        const [{ rows, fromCache, timestamp }, primaryKeys, schemas, tableNames] = await Promise.all([
          fetchTableData(selectedConfig, tableName, false),
          fetchPrimaryKeys(selectedConfig, tableName),
          fetchTableSchema(selectedConfig, tableName),
          getCachedOrLiveTables(context, selectedConfig)
        ]);
        const panel = vscode6.window.createWebviewPanel(
          "sqlDataGrid",
          `[${dbLabel}] ${tableName}`,
          vscode6.ViewColumn.One,
          {
            enableScripts: true,
            localResourceRoots: [vscode6.Uri.joinPath(context.extensionUri, "wwwroot")]
          }
        );
        const renderTable = (dataRows, isCached, ts) => {
          panel.webview.html = getWebviewContent(
            panel.webview,
            context.extensionUri,
            `${dbLabel} - ${tableName}`,
            dataRows,
            isCached,
            ts,
            primaryKeys,
            schemas,
            defaultQuery,
            false,
            tableNames,
            tableName
          );
        };
        renderTable(rows, fromCache, timestamp);
        panel.webview.onDidReceiveMessage(
          async (message) => {
            if (message.command === "refresh") {
              try {
                const fresh = await fetchTableData(selectedConfig, tableName, true);
                renderTable(fresh.rows, fresh.fromCache, fresh.timestamp);
                postWebviewToast(panel, "info", `\u0110\xE3 l\xE0m m\u1EDBi d\u1EEF li\u1EC7u b\u1EA3ng ${tableName}`);
              } catch (err) {
                postWebviewToast(panel, "error", `L\u1ED7i l\xE0m m\u1EDBi: ${err.message}`);
              }
            } else if (message.command === "saveAll") {
              try {
                let inserted = 0;
                let updated = 0;
                let deleted = 0;
                const summary = await saveTableChanges(
                  selectedConfig,
                  tableName,
                  {
                    creates: message.creates || [],
                    edits: message.edits || [],
                    deletes: message.deletes || []
                  },
                  schemas,
                  primaryKeys
                );
                inserted = summary.inserted;
                updated = summary.updated;
                deleted = summary.deleted;
                const fresh = await fetchTableData(selectedConfig, tableName, true);
                renderTable(fresh.rows, fresh.fromCache, fresh.timestamp);
                postWebviewToast(
                  panel,
                  "success",
                  `\u0110\xE3 l\u01B0u th\xE0nh c\xF4ng: Th\xEAm ${inserted}, S\u1EEDa ${updated}, X\xF3a ${deleted} d\xF2ng.`
                );
              } catch (err) {
                postWebviewToast(panel, "error", `L\u1ED7i SQL: ${err.message}`);
              }
            } else if (message.command === "runCustomSql") {
              try {
                const queryText = typeof message.query === "string" ? message.query : "";
                const detectedTable = extractSingleTableName(queryText);
                const targetTable = detectedTable || tableName;
                const [queryResult, detectedPks, detectedSchemas] = await Promise.all([
                  executeCustomSql(selectedConfig, queryText, message.page || 1),
                  detectedTable ? fetchPrimaryKeys(selectedConfig, detectedTable) : Promise.resolve(primaryKeys),
                  detectedTable ? fetchTableSchema(selectedConfig, detectedTable) : Promise.resolve(schemas)
                ]);
                lastExecutedQuery = queryText;
                const displayRows = queryResult.rows.length > 0 ? queryResult.rows : rows;
                panel.webview.html = getWebviewContent(
                  panel.webview,
                  context.extensionUri,
                  `${dbLabel} - ${targetTable}`,
                  displayRows,
                  false,
                  Date.now(),
                  detectedPks,
                  detectedSchemas,
                  queryText,
                  true,
                  tableNames,
                  targetTable,
                  queryResult
                );
                const msg = queryResult.isPaginated ? `Trang ${queryResult.page} (${queryResult.rows.length}/${queryResult.totalRows} d\xF2ng).` : queryResult.rows.length > 0 ? `Truy v\u1EA5n tr\u1EA3 v\u1EC1 ${queryResult.rows.length} d\xF2ng.` : `Th\u1EF1c thi th\xE0nh c\xF4ng (${queryResult.rowsAffected} d\xF2ng b\u1ECB \u1EA3nh h\u01B0\u1EDFng).`;
                postWebviewToast(panel, "success", msg);
              } catch (err) {
                postWebviewToast(panel, "error", `L\u1ED7i SQL: ${err.message}`);
              }
            } else if (message.command === "exportData") {
              await handleExportMessage(
                panel,
                message,
                `${dbLabel}_${tableName}`
              );
            } else if (message.command === "exportFullTable") {
              await exportFullTableToFile(
                panel,
                selectedConfig,
                tableName,
                message.format,
                `${dbLabel}_${tableName}`
              );
            } else if (message.command === "exportFullQuery") {
              if (!lastExecutedQuery) {
                postWebviewToast(
                  panel,
                  "error",
                  "Ch\u01B0a c\xF3 c\xE2u SQL n\xE0o \u0111\u01B0\u1EE3c th\u1EF1c thi th\xE0nh c\xF4ng."
                );
                return;
              }
              await exportFullQueryToFile(
                panel,
                selectedConfig,
                lastExecutedQuery,
                message.format,
                `${dbLabel}_query_result`
              );
            }
          },
          void 0,
          context.subscriptions
        );
      } catch (err) {
        vscode6.window.showErrorMessage(`L\u1ED7i SQL Server: ${err.message}`);
      }
    }
  );
}

// src/commands/queryEditorPanel.ts
var vscode7 = __toESM(require("vscode"));

// src/commands/queryEditor/queryEditorSession.ts
var QueryEditorSession = class {
  lastExecutedQuery;
  currentResultSets = [];
  lastExecutedPage = 1;
  queryGeneration = 0;
  /**
   * Bắt đầu một lần thực thi SQL mới.
   *
   * Tăng generation và xóa kết quả cũ ngay lập tức,
   * tránh Export nhầm dữ liệu của truy vấn trước.
   */
  beginExecution(page = 1) {
    this.queryGeneration++;
    this.lastExecutedQuery = void 0;
    this.currentResultSets = [];
    this.lastExecutedPage = this.normalizePage(page);
    return this.queryGeneration;
  }
  /**
   * Kiểm tra generation có còn là phiên hiện tại không.
   */
  isCurrent(generation) {
    return generation === this.queryGeneration;
  }
  /**
   * Hoàn tất một lần thực thi SQL.
   *
   * Nếu generation đã thay đổi, bỏ qua kết quả cũ.
   */
  completeExecution(generation, query, resultSets, page = 1) {
    if (!this.isCurrent(generation)) {
      return false;
    }
    this.currentResultSets = Array.isArray(resultSets) ? resultSets : [];
    this.lastExecutedQuery = this.currentResultSets.length > 0 ? query : void 0;
    this.lastExecutedPage = this.normalizePage(page);
    return true;
  }
  /**
   * Cập nhật Result Sets sau khi Save hoặc Refresh.
   *
   * Không thay đổi câu SQL và generation.
   */
  replaceResultSets(generation, resultSets) {
    if (!this.isCurrent(generation)) {
      return false;
    }
    this.currentResultSets = Array.isArray(resultSets) ? resultSets : [];
    return true;
  }
  /**
   * Cập nhật một Result Set cụ thể.
   */
  replaceResultSet(generation, index, resultSet) {
    if (!this.isCurrent(generation)) {
      return false;
    }
    if (!Number.isInteger(index) || index < 0 || index >= this.currentResultSets.length) {
      return false;
    }
    const nextResultSets = this.currentResultSets.slice();
    nextResultSets[index] = resultSet;
    this.currentResultSets = nextResultSets;
    return true;
  }
  /**
   * Xóa trạng thái nếu generation vẫn còn hợp lệ.
   */
  clearIfCurrent(generation) {
    if (!this.isCurrent(generation)) {
      return false;
    }
    this.lastExecutedQuery = void 0;
    this.currentResultSets = [];
    this.lastExecutedPage = 1;
    return true;
  }
  /**
   * Lấy câu SQL gần nhất đã thực thi thành công.
   */
  getLastExecutedQuery() {
    return this.lastExecutedQuery;
  }
  /**
   * Lấy danh sách Result Sets.
   *
   * Trả về bản sao mảng để tránh thay đổi trực tiếp
   * danh sách nội bộ của Session.
   */
  getResultSets() {
    return this.currentResultSets.slice();
  }
  /**
   * Lấy một Result Set theo index.
   */
  getResultSet(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.currentResultSets.length) {
      return void 0;
    }
    return this.currentResultSets[index];
  }
  /**
   * Lấy trang thực thi gần nhất.
   */
  getLastExecutedPage() {
    return this.lastExecutedPage;
  }
  /**
   * Lấy generation hiện tại.
   */
  getGeneration() {
    return this.queryGeneration;
  }
  /**
   * Lấy snapshot trạng thái Session.
   */
  getState() {
    return {
      lastExecutedQuery: this.lastExecutedQuery,
      currentResultSets: this.currentResultSets.slice(),
      lastExecutedPage: this.lastExecutedPage,
      queryGeneration: this.queryGeneration
    };
  }
  normalizePage(page) {
    if (!Number.isFinite(page) || page < 1) {
      return 1;
    }
    return Math.floor(page);
  }
};

// src/commands/queryEditor/resultSetMetadata.ts
function normalizeColumnName(name) {
  return String(name ?? "").trim().toLowerCase();
}
function hasDuplicateColumns(columns) {
  const seen = /* @__PURE__ */ new Set();
  for (const column of columns) {
    const normalized = normalizeColumnName(column);
    if (!normalized || seen.has(normalized)) {
      return true;
    }
    seen.add(normalized);
  }
  return false;
}
function validateResultColumns(resultColumns, schema) {
  if (!resultColumns.length || !schema.length) {
    return false;
  }
  const schemaColumns = new Set(
    schema.map(
      (column) => normalizeColumnName(column.columnName)
    )
  );
  return resultColumns.every(
    (column) => schemaColumns.has(normalizeColumnName(column))
  );
}
function containsAllPrimaryKeys(resultColumns, primaryKeys) {
  if (!primaryKeys.length) {
    return false;
  }
  const resultColumnSet = new Set(
    resultColumns.map(normalizeColumnName)
  );
  return primaryKeys.every(
    (key) => resultColumnSet.has(normalizeColumnName(key))
  );
}
function createReadOnlyResult(resultSet, reason, sourceTable, primaryKeys, schema) {
  return {
    ...resultSet,
    sourceTable: sourceTable ?? resultSet.sourceTable,
    primaryKeys: primaryKeys ?? resultSet.primaryKeys ?? [],
    schema: schema ?? resultSet.schema ?? [],
    canEdit: false,
    readOnlyReason: reason
  };
}
async function enrichSingleResultSet(config, resultSet, statement, metadataCache) {
  const sourceTable = extractEditableTableSource(statement);
  if (!sourceTable) {
    return createReadOnlyResult(
      resultSet,
      "Truy v\u1EA5n kh\xF4ng ph\u1EA3i SELECT \u0111\u01A1n b\u1EA3ng c\xF3 th\u1EC3 ch\u1EC9nh s\u1EEDa."
    );
  }
  const cacheKey = sourceTable.toLowerCase();
  let metadataPromise = metadataCache.get(cacheKey);
  if (!metadataPromise) {
    metadataPromise = Promise.all([
      fetchPrimaryKeys(config, sourceTable),
      fetchTableSchema(config, sourceTable)
    ]).then(([primaryKeys2, schema2]) => ({
      primaryKeys: primaryKeys2,
      schema: schema2
    }));
    metadataCache.set(cacheKey, metadataPromise);
  }
  let metadata;
  try {
    metadata = await metadataPromise;
  } catch {
    return createReadOnlyResult(
      resultSet,
      `Kh\xF4ng th\u1EC3 t\u1EA3i metadata c\u1EE7a b\u1EA3ng ${sourceTable}.`,
      sourceTable
    );
  }
  const { primaryKeys, schema } = metadata;
  if (!schema.length) {
    return createReadOnlyResult(
      resultSet,
      `Kh\xF4ng t\xECm th\u1EA5y schema c\u1EE7a b\u1EA3ng ${sourceTable}.`,
      sourceTable,
      primaryKeys,
      schema
    );
  }
  if (!primaryKeys.length) {
    return createReadOnlyResult(
      resultSet,
      `B\u1EA3ng ${sourceTable} kh\xF4ng c\xF3 kh\xF3a ch\xEDnh.`,
      sourceTable,
      primaryKeys,
      schema
    );
  }
  const columns = Array.isArray(resultSet.columns) ? resultSet.columns : [];
  if (!columns.length) {
    return createReadOnlyResult(
      resultSet,
      "Result Set kh\xF4ng c\xF3 th\xF4ng tin c\u1ED9t.",
      sourceTable,
      primaryKeys,
      schema
    );
  }
  if (hasDuplicateColumns(columns)) {
    return createReadOnlyResult(
      resultSet,
      "Result Set c\xF3 t\xEAn c\u1ED9t tr\xF9ng nhau.",
      sourceTable,
      primaryKeys,
      schema
    );
  }
  if (!validateResultColumns(columns, schema)) {
    return createReadOnlyResult(
      resultSet,
      "Result Set ch\u1EE9a c\u1ED9t kh\xF4ng \xE1nh x\u1EA1 tr\u1EF1c ti\u1EBFp \u0111\u01B0\u1EE3c v\xE0o b\u1EA3ng ngu\u1ED3n.",
      sourceTable,
      primaryKeys,
      schema
    );
  }
  if (!containsAllPrimaryKeys(columns, primaryKeys)) {
    return createReadOnlyResult(
      resultSet,
      "Result Set kh\xF4ng ch\u1EE9a \u0111\u1EA7y \u0111\u1EE7 c\xE1c c\u1ED9t kh\xF3a ch\xEDnh.",
      sourceTable,
      primaryKeys,
      schema
    );
  }
  return {
    ...resultSet,
    sourceTable,
    primaryKeys,
    schema,
    canEdit: true,
    readOnlyReason: void 0
  };
}
async function enrichResultSets(config, queryText, resultSets) {
  if (!Array.isArray(resultSets) || resultSets.length === 0) {
    return [];
  }
  let analysis;
  try {
    analysis = analyzeSqlBatch(queryText);
  } catch {
    return resultSets.map(
      (resultSet) => createReadOnlyResult(
        resultSet,
        "Kh\xF4ng th\u1EC3 ph\xE2n t\xEDch SQL batch \u0111\u1EC3 x\xE1c \u0111\u1ECBnh mapping an to\xE0n."
      )
    );
  }
  if (!analysis.isMappingSafe || !Array.isArray(analysis.resultStatements) || analysis.resultStatements.length !== resultSets.length) {
    return resultSets.map(
      (resultSet) => createReadOnlyResult(
        resultSet,
        "Kh\xF4ng th\u1EC3 x\xE1c \u0111\u1ECBnh mapping SQL statement v\xE0 Result Set m\u1ED9t c\xE1ch an to\xE0n."
      )
    );
  }
  const metadataCache = /* @__PURE__ */ new Map();
  const enriched = [];
  for (let index = 0; index < resultSets.length; index++) {
    const resultSet = resultSets[index];
    const statementInfo = analysis.resultStatements[index];
    if (!statementInfo || statementInfo.kind !== "select") {
      enriched.push(
        createReadOnlyResult(
          resultSet,
          "Statement t\u01B0\u01A1ng \u1EE9ng kh\xF4ng ph\u1EA3i SELECT."
        )
      );
      continue;
    }
    try {
      const result = await enrichSingleResultSet(
        config,
        resultSet,
        statementInfo.text,
        metadataCache
      );
      enriched.push(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      enriched.push(
        createReadOnlyResult(
          resultSet,
          `L\u1ED7i ph\xE2n t\xEDch metadata: ${message}`
        )
      );
    }
  }
  return enriched;
}

// src/commands/queryEditor/queryExecution.ts
var QueryExecution = class {
  constructor(config, session) {
    this.config = config;
    this.session = session;
  }
  config;
  session;
  async execute(queryText, page = 1) {
    const generation = this.session.beginExecution(page);
    try {
      const queryResult = await executeCustomSqlWithResultSets(
        this.config,
        queryText,
        page
      );
      if (!this.session.isCurrent(generation)) {
        return null;
      }
      const rawResultSets = Array.isArray(queryResult.resultSets) ? queryResult.resultSets : [];
      const resultSets = await enrichResultSets(
        this.config,
        queryText,
        rawResultSets
      );
      if (!this.session.isCurrent(generation)) {
        return null;
      }
      const accepted = this.session.completeExecution(
        generation,
        queryText,
        resultSets,
        page
      );
      if (!accepted) {
        return null;
      }
      return {
        queryResult,
        resultSets,
        generation
      };
    } catch (error) {
      if (!this.session.isCurrent(generation)) {
        return null;
      }
      this.session.clearIfCurrent(generation);
      throw error;
    }
  }
  isCurrent(generation) {
    return this.session.isCurrent(generation);
  }
  getGeneration() {
    return this.session.getGeneration();
  }
  getLastExecutedQuery() {
    return this.session.getLastExecutedQuery();
  }
  getResultSets() {
    return this.session.getResultSets();
  }
  getResultSet(index) {
    return this.session.getResultSet(index);
  }
  getLastExecutedPage() {
    return this.session.getLastExecutedPage();
  }
  getSessionState() {
    return this.session.getState();
  }
};

// src/commands/queryEditor/queryEditorView.ts
var QueryEditorView = class {
  panel;
  extensionUri;
  dbLabel;
  tableNames;
  constructor(options) {
    this.panel = options.panel;
    this.extensionUri = options.extensionUri;
    this.dbLabel = options.dbLabel;
    this.tableNames = options.tableNames;
  }
  render(options) {
    const {
      titleSuffix,
      resultRows = [],
      queryText,
      detectedTable = "dbo.TenBang",
      detectedPks = [],
      detectedSchemas = [],
      pagination,
      resultSets
    } = options;
    const queryCanEdit = resultSets?.length === 1 && resultSets[0].canEdit === true;
    this.panel.webview.html = getWebviewContent(
      this.panel.webview,
      this.extensionUri,
      `${this.dbLabel} - ${titleSuffix}`,
      resultRows,
      false,
      Date.now(),
      detectedPks,
      detectedSchemas,
      queryText,
      !queryCanEdit,
      this.tableNames,
      detectedTable,
      pagination,
      resultSets,
      "query"
    );
  }
  renderEmpty(queryText) {
    this.render({
      titleSuffix: "SQL Query",
      resultRows: [],
      queryText
    });
  }
};

// src/commands/queryEditor/queryEditorRunner.ts
var QueryEditorRunner = class {
  panel;
  session;
  execution;
  view;
  constructor(options) {
    this.panel = options.panel;
    this.session = options.session;
    this.execution = options.execution;
    this.view = options.view;
  }
  async run(queryText, page = 1) {
    const expectedGeneration = this.execution.getGeneration() + 1;
    try {
      const outcome = await this.execution.execute(
        queryText,
        page
      );
      if (!outcome) {
        return false;
      }
      if (!this.execution.isCurrent(outcome.generation)) {
        return false;
      }
      const {
        queryResult,
        resultSets
      } = outcome;
      const isMultiResult = resultSets.length > 1;
      const firstResult = resultSets[0];
      const detectedTable = resultSets.length === 1 ? firstResult.sourceTable : void 0;
      const detectedPks = resultSets.length === 1 ? firstResult.primaryKeys || [] : [];
      const detectedSchemas = resultSets.length === 1 ? firstResult.schema || [] : [];
      const pagination = resultSets.length === 1 ? {
        rows: firstResult.rows,
        columns: firstResult.columns,
        rowsAffected: firstResult.rowCount,
        isPaginated: queryResult.isPaginated,
        page: queryResult.page,
        pageSize: queryResult.pageSize,
        totalRows: queryResult.totalRows
      } : void 0;
      const titleSuffix = isMultiResult ? `${resultSets.length} Result Sets` : detectedTable ? `Query: ${detectedTable}` : "K\u1EBFt qu\u1EA3 truy v\u1EA5n";
      this.view.render({
        titleSuffix,
        resultRows: firstResult?.rows || [],
        queryText,
        detectedTable: detectedTable || "dbo.TenBang",
        detectedPks,
        detectedSchemas,
        pagination,
        resultSets
      });
      let messageText;
      if (isMultiResult) {
        messageText = `Truy v\u1EA5n tr\u1EA3 v\u1EC1 ${resultSets.length} Result Sets.`;
      } else if (queryResult.isPaginated && firstResult) {
        messageText = `Trang ${queryResult.page} (${firstResult.rowCount}/${queryResult.totalRows} d\xF2ng).`;
      } else if (firstResult) {
        messageText = `Truy v\u1EA5n tr\u1EA3 v\u1EC1 ${firstResult.rowCount} d\xF2ng.`;
      } else {
        const affected = queryResult.rowsAffected.reduce(
          (sum, value) => sum + value,
          0
        );
        messageText = `Th\u1EF1c thi th\xE0nh c\xF4ng (${affected} d\xF2ng b\u1ECB \u1EA3nh h\u01B0\u1EDFng).`;
      }
      postWebviewToast(
        this.panel,
        "success",
        messageText
      );
      return true;
    } catch (error) {
      if (this.execution.getGeneration() !== expectedGeneration) {
        return false;
      }
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.view.renderEmpty(queryText);
      postWebviewToast(
        this.panel,
        "error",
        `L\u1ED7i SQL: ${errorMessage}`
      );
      return false;
    }
  }
  getGeneration() {
    return this.session.getGeneration();
  }
};

// src/commands/queryEditor/resultSetRefresh.ts
var ResultSetRefresh = class {
  config;
  session;
  constructor(options) {
    this.config = options.config;
    this.session = options.session;
  }
  async refresh(resultSetIndex, generation) {
    if (!this.session.isCurrent(generation)) {
      throw new Error(
        "Query \u0111\xE3 thay \u0111\u1ED5i. Kh\xF4ng th\u1EC3 Refresh Result Set c\u0169."
      );
    }
    const queryText = this.session.getLastExecutedQuery();
    if (!queryText || !queryText.trim()) {
      throw new Error(
        "Kh\xF4ng t\xECm th\u1EA5y SQL \u0111\xE3 th\u1EF1c thi."
      );
    }
    const currentResultSets = this.session.getResultSets();
    if (!Number.isInteger(resultSetIndex) || resultSetIndex < 0 || resultSetIndex >= currentResultSets.length) {
      throw new Error(
        "Result Set index kh\xF4ng h\u1EE3p l\u1EC7."
      );
    }
    const originalResultSet = currentResultSets[resultSetIndex];
    const analysis = analyzeSqlBatch(queryText);
    if (!analysis.isMappingSafe) {
      throw new Error(
        analysis.reason || "Kh\xF4ng th\u1EC3 \xE1nh x\u1EA1 an to\xE0n SQL batch."
      );
    }
    if (analysis.resultStatements.length !== currentResultSets.length) {
      throw new Error(
        "S\u1ED1 l\u01B0\u1EE3ng SQL Statement kh\xF4ng kh\u1EDBp Result Sets."
      );
    }
    const statement = analysis.resultStatements[resultSetIndex];
    if (!statement || statement.kind !== "select") {
      throw new Error(
        "Result Set kh\xF4ng t\u01B0\u01A1ng \u1EE9ng v\u1EDBi SELECT."
      );
    }
    const queryResult = await executeCustomSqlWithResultSets(
      this.config,
      statement.text,
      this.session.getLastExecutedPage()
    );
    if (!this.session.isCurrent(generation)) {
      throw new Error(
        "Query \u0111\xE3 thay \u0111\u1ED5i trong khi Refresh."
      );
    }
    const rawResultSets = queryResult.resultSets;
    if (!Array.isArray(rawResultSets) || rawResultSets.length !== 1) {
      throw new Error(
        "SELECT Refresh kh\xF4ng tr\u1EA3 v\u1EC1 \u0111\xFAng m\u1ED9t Result Set."
      );
    }
    const enriched = await enrichResultSets(
      this.config,
      statement.text,
      rawResultSets
    );
    if (!this.session.isCurrent(generation)) {
      throw new Error(
        "Query \u0111\xE3 thay \u0111\u1ED5i trong khi \u0111\u1ECDc metadata."
      );
    }
    const refreshed = enriched[0];
    if (!refreshed) {
      throw new Error(
        "Kh\xF4ng nh\u1EADn \u0111\u01B0\u1EE3c d\u1EEF li\u1EC7u Result Set sau Refresh."
      );
    }
    return {
      ...originalResultSet,
      ...refreshed,
      index: originalResultSet.index,
      name: originalResultSet.name
    };
  }
};

// src/commands/queryEditor/resultSetCrud.ts
var ResultSetCrud = class {
  constructor(config, session, refreshHandler) {
    this.config = config;
    this.session = session;
    this.refreshHandler = refreshHandler;
  }
  config;
  session;
  refreshHandler;
  /**
   * Lưu thay đổi của một Result Set.
   */
  async save(resultSetIndex, changes) {
    const generation = this.session.getGeneration();
    const resultSet = this.session.getResultSet(resultSetIndex);
    if (!resultSet) {
      return {
        success: false,
        stale: false,
        resultSetIndex,
        committed: false,
        error: new Error("Result Set kh\xF4ng t\u1ED3n t\u1EA1i.")
      };
    }
    if (!resultSet.canEdit || !resultSet.sourceTable) {
      return {
        success: false,
        stale: false,
        resultSetIndex,
        committed: false,
        error: new Error(
          resultSet.readOnlyReason || "Result Set hi\u1EC7n t\u1EA1i ch\u1EC9 cho ph\xE9p \u0111\u1ECDc."
        )
      };
    }
    const creates = Array.isArray(changes?.creates) ? changes.creates : [];
    const edits = Array.isArray(changes?.edits) ? changes.edits : [];
    const deletes = Array.isArray(changes?.deletes) ? changes.deletes : [];
    if (creates.length === 0 && edits.length === 0 && deletes.length === 0) {
      return {
        success: true,
        stale: false,
        resultSetIndex,
        committed: true,
        refreshed: true,
        summary: {
          inserted: 0,
          updated: 0,
          deleted: 0
        }
      };
    }
    let summary;
    try {
      summary = await saveTableChanges(
        this.config,
        resultSet.sourceTable,
        {
          creates,
          edits,
          deletes
        },
        resultSet.schema,
        resultSet.primaryKeys
      );
    } catch (error) {
      return {
        success: false,
        stale: !this.session.isCurrent(generation),
        resultSetIndex,
        committed: false,
        error
      };
    }
    if (!this.session.isCurrent(generation)) {
      return {
        success: true,
        stale: true,
        resultSetIndex,
        committed: true,
        refreshed: false,
        summary
      };
    }
    try {
      const refreshedResultSet = await this.refreshHandler(
        resultSetIndex,
        generation
      );
      if (!this.session.isCurrent(generation)) {
        return {
          success: true,
          stale: true,
          resultSetIndex,
          committed: true,
          refreshed: false,
          summary
        };
      }
      const updated = this.session.replaceResultSet(
        generation,
        resultSetIndex,
        refreshedResultSet
      );
      if (!updated) {
        return {
          success: true,
          stale: true,
          resultSetIndex,
          committed: true,
          refreshed: false,
          summary
        };
      }
      return {
        success: true,
        stale: false,
        resultSetIndex,
        committed: true,
        refreshed: true,
        summary
      };
    } catch (refreshError) {
      return {
        success: true,
        stale: !this.session.isCurrent(generation),
        resultSetIndex,
        committed: true,
        refreshed: false,
        summary,
        refreshError
      };
    }
  }
  /**
   * Refresh riêng một Result Set.
   */
  async refresh(resultSetIndex) {
    const generation = this.session.getGeneration();
    if (!this.session.getResultSet(resultSetIndex)) {
      return {
        success: false,
        stale: false,
        resultSetIndex,
        error: new Error("Result Set kh\xF4ng t\u1ED3n t\u1EA1i.")
      };
    }
    try {
      const refreshedResultSet = await this.refreshHandler(
        resultSetIndex,
        generation
      );
      if (!this.session.isCurrent(generation)) {
        return {
          success: false,
          stale: true,
          resultSetIndex
        };
      }
      const updated = this.session.replaceResultSet(
        generation,
        resultSetIndex,
        refreshedResultSet
      );
      if (!updated) {
        return {
          success: false,
          stale: true,
          resultSetIndex
        };
      }
      return {
        success: true,
        stale: false,
        resultSetIndex,
        resultSet: refreshedResultSet
      };
    } catch (error) {
      return {
        success: false,
        stale: !this.session.isCurrent(generation),
        resultSetIndex,
        error
      };
    }
  }
};

// src/commands/queryEditor/resultSetSaveHandler.ts
var ResultSetSaveHandler = class {
  panel;
  session;
  crud;
  webview;
  constructor(options) {
    this.panel = options.panel;
    this.session = options.session;
    this.crud = options.crud;
    this.webview = options.webview;
  }
  async save(message) {
    const index = Number(message.resultSetIndex);
    if (!Number.isInteger(index) || index < 0) {
      throw new Error(
        "Result Set index kh\xF4ng h\u1EE3p l\u1EC7."
      );
    }
    const changes = {
      creates: Array.isArray(message.creates) ? message.creates : [],
      edits: Array.isArray(message.edits) ? message.edits : [],
      deletes: Array.isArray(message.deletes) ? message.deletes : []
    };
    const outcome = await this.crud.save(
      index,
      changes
    );
    if (!outcome.success) {
      const errorMessage = outcome.error instanceof Error ? outcome.error.message : String(
        outcome.error || "Kh\xF4ng th\u1EC3 l\u01B0u d\u1EEF li\u1EC7u."
      );
      throw new Error(errorMessage);
    }
    const summary = outcome.summary || {
      inserted: 0,
      updated: 0,
      deleted: 0
    };
    if (outcome.stale) {
      postWebviewToast(
        this.panel,
        "info",
        "D\u1EEF li\u1EC7u \u0111\xE3 \u0111\u01B0\u1EE3c l\u01B0u v\xE0o database nh\u01B0ng truy v\u1EA5n hi\u1EC7n t\u1EA1i \u0111\xE3 thay \u0111\u1ED5i. Kh\xF4ng c\u1EADp nh\u1EADt Grid c\u0169."
      );
      return;
    }
    if (summary.inserted === 0 && summary.updated === 0 && summary.deleted === 0) {
      postWebviewToast(
        this.panel,
        "info",
        "Kh\xF4ng c\xF3 thay \u0111\u1ED5i c\u1EA7n l\u01B0u."
      );
      return;
    }
    if (outcome.committed && !outcome.refreshed) {
      await this.webview.postResultSetCommitted(index);
      const refreshMessage = outcome.refreshError instanceof Error ? outcome.refreshError.message : "Kh\xF4ng th\u1EC3 t\u1EA3i l\u1EA1i d\u1EEF li\u1EC7u.";
      console.error(
        "[Result Set Refresh]",
        outcome.refreshError
      );
      postWebviewToast(
        this.panel,
        "info",
        `D\u1EEF li\u1EC7u \u0111\xE3 \u0111\u01B0\u1EE3c l\u01B0u nh\u01B0ng Refresh th\u1EA5t b\u1EA1i: ${refreshMessage}. H\xE3y ch\u1EA1y l\u1EA1i SQL.`
      );
      return;
    }
    const refreshed = this.session.getResultSet(index);
    if (!refreshed) {
      await this.webview.postResultSetCommitted(index);
      postWebviewToast(
        this.panel,
        "info",
        "D\u1EEF li\u1EC7u \u0111\xE3 \u0111\u01B0\u1EE3c l\u01B0u nh\u01B0ng kh\xF4ng t\xECm th\u1EA5y Result Set m\u1EDBi."
      );
      return;
    }
    const accepted = await this.webview.postResultSetRefreshed(
      index,
      {
        index: refreshed.index,
        name: refreshed.name,
        columns: refreshed.columns,
        rows: refreshed.rows,
        rowCount: refreshed.rowCount,
        sourceTable: refreshed.sourceTable,
        primaryKeys: refreshed.primaryKeys,
        schema: refreshed.schema,
        canEdit: refreshed.canEdit,
        readOnlyReason: refreshed.readOnlyReason
      }
    );
    if (!accepted) {
      await this.webview.postResultSetCommitted(index);
      postWebviewToast(
        this.panel,
        "info",
        "D\u1EEF li\u1EC7u \u0111\xE3 \u0111\u01B0\u1EE3c l\u01B0u nh\u01B0ng Webview kh\xF4ng nh\u1EADn \u0111\u01B0\u1EE3c k\u1EBFt qu\u1EA3 Refresh."
      );
      return;
    }
    postWebviewToast(
      this.panel,
      "success",
      `\u0110\xE3 l\u01B0u ${refreshed.name}: Th\xEAm ${summary.inserted}, S\u1EEDa ${summary.updated}, X\xF3a ${summary.deleted} d\xF2ng.`
    );
  }
};

// src/commands/queryEditor/queryExport.ts
var QueryExport = class {
  constructor(config, session, gridExportHandler, fullExportHandler) {
    this.config = config;
    this.session = session;
    this.gridExportHandler = gridExportHandler;
    this.fullExportHandler = fullExportHandler;
  }
  config;
  session;
  gridExportHandler;
  fullExportHandler;
  /**
   * Kiểm tra định dạng Export.
   */
  validateFormat(format) {
    if (format !== "csv" && format !== "json") {
      throw new Error("\u0110\u1ECBnh d\u1EA1ng Export kh\xF4ng h\u1EE3p l\u1EC7.");
    }
  }
  /**
   * Export snapshot hiện tại của Grid.
   *
   * Không đọc lại SQL và không truy cập database.
   */
  async exportGrid(snapshot, format) {
    this.validateFormat(format);
    if (!snapshot || !Array.isArray(snapshot.columns) || !Array.isArray(snapshot.rows)) {
      throw new Error("Grid Export snapshot kh\xF4ng h\u1EE3p l\u1EC7.");
    }
    await this.gridExportHandler(snapshot, format);
  }
  /**
   * Xác định SELECT tương ứng với Result Set.
   *
   * Không sử dụng splitSqlStatements() để đoán mapping.
   * Chỉ chấp nhận kết quả phân tích batch an toàn.
   */
  getQueryForResultSet(resultSetIndex, resultSetCount, queryText) {
    let analysis;
    try {
      analysis = analyzeSqlBatch(queryText);
    } catch {
      throw new Error(
        "Kh\xF4ng th\u1EC3 ph\xE2n t\xEDch SQL batch \u0111\u1EC3 x\xE1c \u0111\u1ECBnh c\xE2u SELECT an to\xE0n."
      );
    }
    if (!analysis.isMappingSafe) {
      throw new Error(
        "SQL batch kh\xF4ng h\u1ED7 tr\u1EE3 mapping an to\xE0n gi\u1EEFa c\xE2u SQL v\xE0 Result Set."
      );
    }
    if (!Array.isArray(analysis.resultStatements) || analysis.resultStatements.length !== resultSetCount) {
      throw new Error(
        "S\u1ED1 l\u01B0\u1EE3ng c\xE2u SQL kh\xF4ng kh\u1EDBp v\u1EDBi s\u1ED1 l\u01B0\u1EE3ng Result Sets."
      );
    }
    const statement = analysis.resultStatements[resultSetIndex];
    if (!statement || statement.kind !== "select") {
      throw new Error(
        "Result Set \u0111\u01B0\u1EE3c ch\u1ECDn kh\xF4ng t\u01B0\u01A1ng \u1EE9ng v\u1EDBi m\u1ED9t c\xE2u SELECT an to\xE0n."
      );
    }
    const query = statement.text;
    if (typeof query !== "string" || !query.trim()) {
      throw new Error(
        "Kh\xF4ng x\xE1c \u0111\u1ECBnh \u0111\u01B0\u1EE3c c\xE2u SELECT h\u1EE3p l\u1EC7 cho Result Set."
      );
    }
    return query.trim();
  }
  /**
   * Export toàn bộ dữ liệu DB của một Result Set.
   *
   * Chỉ chạy lại SELECT tương ứng với Result Set đang chọn.
   * Không bao gồm Pending Edits chưa Save trên Grid.
   */
  async exportFullResult(request) {
    this.validateFormat(request.format);
    if (!Number.isInteger(request.resultSetIndex) || request.resultSetIndex < 0) {
      throw new Error("Result Set index kh\xF4ng h\u1EE3p l\u1EC7.");
    }
    const generation = this.session.getGeneration();
    const resultSets = this.session.getResultSets();
    const resultSet = resultSets[request.resultSetIndex];
    if (!resultSet) {
      throw new Error("Result Set kh\xF4ng t\u1ED3n t\u1EA1i.");
    }
    const queryText = this.session.getLastExecutedQuery();
    if (!queryText || !queryText.trim()) {
      throw new Error(
        "Kh\xF4ng c\xF3 c\xE2u SQL h\u1EE3p l\u1EC7 \u0111\u1EC3 th\u1EF1c hi\u1EC7n Full Export."
      );
    }
    if (!this.session.isCurrent(generation)) {
      throw new Error(
        "Query \u0111\xE3 thay \u0111\u1ED5i. Vui l\xF2ng th\u1EF1c hi\u1EC7n l\u1EA1i Export."
      );
    }
    const query = this.getQueryForResultSet(
      request.resultSetIndex,
      resultSets.length,
      queryText
    );
    if (!this.session.isCurrent(generation)) {
      throw new Error(
        "Query \u0111\xE3 thay \u0111\u1ED5i. Vui l\xF2ng th\u1EF1c hi\u1EC7n l\u1EA1i Export."
      );
    }
    await this.fullExportHandler(
      this.config,
      query,
      resultSet,
      request
    );
  }
};

// src/commands/queryEditor/queryExportHandler.ts
var QueryExportHandler = class {
  panel;
  queryExport;
  dbLabel;
  constructor(options) {
    this.panel = options.panel;
    this.queryExport = options.queryExport;
    this.dbLabel = options.dbLabel;
  }
  /**
   * Grid Export sử dụng snapshot do Webview gửi lên.
   * Không thực thi lại SQL.
   */
  async exportGrid(message) {
    await handleExportMessage(
      this.panel,
      message,
      `${this.dbLabel}_query_result`
    );
  }
  /**
   * Full Result Export chạy lại SELECT tương ứng
   * với Result Set đang được chọn.
   */
  async exportFullResult(message) {
    try {
      const resultSetIndex = Number(
        message.resultSetIndex
      );
      await this.queryExport.exportFullResult({
        resultSetIndex,
        format: message.format
      });
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      postWebviewToast(
        this.panel,
        "error",
        `Kh\xF4ng th\u1EC3 Export Result: ${errorMessage}`
      );
    }
  }
};

// src/commands/queryEditor/queryWebview.ts
var QueryWebview = class {
  constructor(panel) {
    this.panel = panel;
  }
  panel;
  /**
   * Gửi message đến Webview.
   */
  async postMessage(message) {
    try {
      return await this.panel.webview.postMessage(message);
    } catch (error) {
      console.error(
        "[QueryWebview] Failed to post message:",
        error
      );
      return false;
    }
  }
  /**
   * Thông báo Result Set đã được Refresh.
   *
   * Giữ nguyên command và payload contract hiện tại.
   */
  async postResultSetRefreshed(resultSetIndex, result) {
    return this.postMessage({
      command: "resultSetRefreshed",
      resultSetIndex,
      result
    });
  }
  /**
   * Thông báo SQL đã commit thành công.
   *
   * Dùng khi transaction đã commit nhưng không thể
   * refresh Grid sau đó.
   */
  async postResultSetCommitted(resultSetIndex) {
    return this.postMessage({
      command: "resultSetCommitted",
      resultSetIndex
    });
  }
};

// src/commands/queryEditor/queryMessageHandler.ts
var QueryMessageHandler = class {
  panel;
  subscriptions;
  runner;
  saveHandler;
  exportHandler;
  getTableSchemas;
  constructor(options) {
    this.panel = options.panel;
    this.subscriptions = options.subscriptions;
    this.runner = options.runner;
    this.saveHandler = options.saveHandler;
    this.exportHandler = options.exportHandler;
    this.getTableSchemas = options.getTableSchemas;
  }
  register() {
    const disposable = this.panel.webview.onDidReceiveMessage(
      async (message) => {
        console.log("[SQL Metadata] Incoming message:", message?.command);
        if (!message || typeof message !== "object") {
          return;
        }
        switch (message.command) {
          case "runCustomSql": {
            if (typeof message.query !== "string") {
              postWebviewToast(
                this.panel,
                "error",
                "C\xE2u SQL kh\xF4ng h\u1EE3p l\u1EC7."
              );
              return;
            }
            const requestedPage = Number(message.page);
            const page = Number.isFinite(requestedPage) && requestedPage > 0 ? Math.floor(requestedPage) : 1;
            await this.runner.run(
              message.query,
              page
            );
            break;
          }
          case "exportData": {
            try {
              await this.exportHandler.exportGrid(message);
            } catch (error) {
              const errorMessage = error instanceof Error ? error.message : String(error);
              postWebviewToast(
                this.panel,
                "error",
                `Kh\xF4ng th\u1EC3 Export Grid: ${errorMessage}`
              );
            }
            break;
          }
          case "exportFullQuery": {
            await this.exportHandler.exportFullResult(message);
            break;
          }
          case "saveAll": {
            try {
              await this.saveHandler.save(message);
            } catch (error) {
              const errorMessage = error instanceof Error ? error.message : String(error);
              postWebviewToast(
                this.panel,
                "error",
                `L\u1ED7i l\u01B0u d\u1EEF li\u1EC7u: ${errorMessage}`
              );
            }
            break;
          }
          case "getSqlTableMetadata": {
            const payload = message;
            const requestId = typeof payload.requestId === "string" ? payload.requestId : "";
            const requestedTables = Array.isArray(payload.tables) ? [
              ...new Set(
                payload.tables.filter(
                  (name) => typeof name === "string" && name.trim().length > 0
                ).map((name) => name.trim())
              )
            ].slice(0, 20) : [];
            console.log("[SQL Metadata] 1. Request received:", {
              requestId,
              requestedTables
            });
            try {
              console.log("[SQL Metadata] 2. Calling getTableSchemas");
              const metadata = await this.getTableSchemas(
                requestedTables
              );
              console.log("[SQL Metadata] 3. Metadata fetched:", {
                tables: Object.keys(metadata),
                columnCounts: Object.fromEntries(
                  Object.entries(metadata).map(([table, schema]) => [
                    table,
                    schema.length
                  ])
                )
              });
              const sent = await this.panel.webview.postMessage({
                command: "sqlTableMetadataResult",
                requestId,
                metadata
              });
              console.log("[SQL Metadata] 4. Response posted:", sent);
            } catch (error) {
              const errorMessage = error instanceof Error ? error.message : String(error);
              console.error("[SQL Metadata] ERROR:", errorMessage);
              await this.panel.webview.postMessage({
                command: "sqlTableMetadataResult",
                requestId,
                metadata: {},
                error: errorMessage
              });
            }
            break;
          }
          default:
            break;
        }
      },
      void 0,
      this.subscriptions
    );
    return disposable;
  }
};

// src/commands/queryEditorPanel.ts
async function openCustomQueryEditor(context, selectedConfig, initialQuery, autoExecute = false) {
  const dbLabel = selectedConfig.name || selectedConfig.database || "SQL Server";
  const defaultSql = initialQuery !== void 0 ? initialQuery : `-- Truy v\u1EA5n tr\xEAn database [${selectedConfig.database}]
SELECT TOP 100 * FROM INFORMATION_SCHEMA.TABLES`;
  const tableNames = await getCachedOrLiveTables(
    context,
    selectedConfig
  );
  const panel = vscode7.window.createWebviewPanel(
    "sqlCustomQuery",
    `[${dbLabel}] SQL Query`,
    vscode7.ViewColumn.One,
    {
      enableScripts: true,
      localResourceRoots: [
        vscode7.Uri.joinPath(
          context.extensionUri,
          "wwwroot"
        )
      ]
    }
  );
  const webview = new QueryWebview(panel);
  const session = new QueryEditorSession();
  const execution = new QueryExecution(
    selectedConfig,
    session
  );
  const view = new QueryEditorView({
    panel,
    extensionUri: context.extensionUri,
    dbLabel,
    tableNames
  });
  const runner = new QueryEditorRunner({
    panel,
    session,
    execution,
    view
  });
  const resultSetRefresh = new ResultSetRefresh({
    config: selectedConfig,
    session
  });
  const crud = new ResultSetCrud(
    selectedConfig,
    session,
    (resultSetIndex, generation) => resultSetRefresh.refresh(
      resultSetIndex,
      generation
    )
  );
  const saveHandler = new ResultSetSaveHandler({
    panel,
    session,
    crud,
    webview
  });
  const queryExport = new QueryExport(
    selectedConfig,
    session,
    // Grid Export được xử lý riêng bởi Webview snapshot.
    async () => {
      throw new Error(
        "Grid Export ph\u1EA3i s\u1EED d\u1EE5ng Webview snapshot."
      );
    },
    async (config, query, resultSet, request) => {
      const resultName = resultSet.name || `Result_${request.resultSetIndex + 1}`;
      const safeResultName = resultName.replace(
        /[^a-zA-Z0-9_-]/g,
        "_"
      );
      await exportFullQueryToFile(
        panel,
        config,
        query,
        request.format,
        `${dbLabel}_${safeResultName}`
      );
    }
  );
  const exportHandler = new QueryExportHandler({
    panel,
    queryExport,
    dbLabel
  });
  const messageHandler = new QueryMessageHandler({
    panel,
    subscriptions: context.subscriptions,
    runner,
    saveHandler,
    exportHandler,
    getTableSchemas: async (tableNames2) => {
      const metadata = {};
      const uniqueTableNames = [
        ...new Set(
          tableNames2.map((name) => name.trim()).filter(Boolean)
        )
      ];
      await Promise.all(
        uniqueTableNames.map(async (tableName) => {
          metadata[tableName] = await getCachedOrLiveTableSchema(
            context,
            selectedConfig,
            tableName
          );
        })
      );
      return metadata;
    }
  });
  messageHandler.register();
  if (autoExecute && defaultSql.trim()) {
    await runner.run(
      defaultSql,
      1
    );
  } else {
    view.renderEmpty(defaultSql);
  }
}

// src/commands/dbCommands.ts
function registerDbCommands(context) {
  const treeProvider = new SqlTreeDataProvider(context);
  vscode8.window.registerTreeDataProvider("sqlConnectionsView", treeProvider);
  const openFromTreeCmd = vscode8.commands.registerCommand(
    "sql-table-reader.openTableFromTree",
    async (cfg, tableName) => {
      if (cfg && tableName) {
        await openTableGrid(context, cfg, tableName);
      }
    }
  );
  const openQueryEditorCmd = vscode8.commands.registerCommand(
    "sql-table-reader.openQueryEditor",
    async (treeItem) => {
      const cfg = treeItem?.dbConfig || await selectDatabaseConfig();
      if (cfg) {
        await openCustomQueryEditor(context, cfg);
      }
    }
  );
  const refreshTreeCmd = vscode8.commands.registerCommand("sql-table-reader.refreshTree", async () => {
    await treeProvider.refresh();
    vscode8.window.showInformationMessage("\u0110\xE3 l\xE0m m\u1EDBi danh s\xE1ch b\u1EA3ng t\u1EEB SQL Server.");
  });
  const filterTablesCmd = vscode8.commands.registerCommand("sql-table-reader.filterTables", async () => {
    const keyword = await vscode8.window.showInputBox({
      prompt: "Nh\u1EADp t\u1EEB kh\xF3a \u0111\u1EC3 l\u1ECDc danh s\xE1ch b\u1EA3ng (\u0111\u1EC3 tr\u1ED1ng \u0111\u1EC3 hi\u1EC3n th\u1ECB t\u1EA5t c\u1EA3)",
      placeHolder: "V\xED d\u1EE5: PushNotify, Users, dbo...",
      value: treeProvider.getFilter()
    });
    if (keyword !== void 0) {
      await treeProvider.setFilter(keyword);
    }
  });
  const clearFilterCmd = vscode8.commands.registerCommand("sql-table-reader.clearFilter", async () => {
    await treeProvider.setFilter("");
  });
  const readCmd = vscode8.commands.registerCommand("sql-table-reader.readTable", async () => {
    const selectedConfig = await selectDatabaseConfig();
    if (!selectedConfig) {
      return;
    }
    const tableName = await vscode8.window.showInputBox({
      prompt: `[${selectedConfig.name || selectedConfig.database}] Nh\u1EADp t\xEAn b\u1EA3ng mu\u1ED1n \u0111\u1ECDc`,
      placeHolder: "dbo.TenBang"
    });
    if (tableName) {
      await openTableGrid(context, selectedConfig, tableName);
    }
  });
  const clearCacheCmd = vscode8.commands.registerCommand("sql-table-reader.clearCache", async () => {
    await clearAllPoolsAndCache();
    await treeProvider.refresh();
    vscode8.window.showInformationMessage("\u0110\xE3 x\xF3a to\xE0n b\u1ED9 Cache v\xE0 \u0111\xF3ng k\u1EBFt n\u1ED1i SQL Server.");
  });
  const openSettingsCmd = vscode8.commands.registerCommand("sql-table-reader.openSettings", async () => {
    await vscode8.commands.executeCommand("workbench.action.openSettings", "sql-table-reader.connections");
  });
  const configChangeListener = vscode8.workspace.onDidChangeConfiguration(async (e) => {
    if (e.affectsConfiguration("sql-table-reader.connections")) {
      await clearAllPoolsAndCache();
      await treeProvider.refresh();
    }
  });
  context.subscriptions.push(
    openFromTreeCmd,
    openQueryEditorCmd,
    refreshTreeCmd,
    filterTablesCmd,
    clearFilterCmd,
    readCmd,
    clearCacheCmd,
    openSettingsCmd,
    configChangeListener
  );
}

// src/commands/fileCommands.ts
var vscode10 = __toESM(require("vscode"));
var fs4 = __toESM(require("fs"));
var path4 = __toESM(require("path"));

// src/fileTreeProvider.ts
var vscode9 = __toESM(require("vscode"));
var fs3 = __toESM(require("fs"));
var path3 = __toESM(require("path"));
var FileTreeItem = class extends vscode9.TreeItem {
  constructor(label, fullPath, isDirectory) {
    super(
      label,
      isDirectory ? vscode9.TreeItemCollapsibleState.Collapsed : vscode9.TreeItemCollapsibleState.None
    );
    this.label = label;
    this.fullPath = fullPath;
    this.isDirectory = isDirectory;
    this.resourceUri = vscode9.Uri.file(fullPath);
    this.tooltip = fullPath;
    if (isDirectory) {
      this.contextValue = "folderItem";
      this.iconPath = vscode9.ThemeIcon.Folder;
    } else {
      this.contextValue = "fileItem";
      this.iconPath = vscode9.ThemeIcon.File;
      this.command = {
        command: "vscode.open",
        title: "M\u1EDF t\u1EC7p",
        arguments: [this.resourceUri]
      };
    }
  }
  label;
  fullPath;
  isDirectory;
};
var SqlFileTreeProvider = class {
  constructor(context) {
    this.context = context;
  }
  context;
  _onDidChangeTreeData = new vscode9.EventEmitter();
  onDidChangeTreeData = this._onDidChangeTreeData.event;
  /**
   * Xác định thư mục gốc quản lý file:
   * - Ưu tiên thư mục Workspace đang mở
   * - Nếu không mở thư mục nào -> tự tạo thư mục lưu trữ chung của Extension (globalStorageUri)
   */
  getRootFolderPath() {
    const workspaceFolders = vscode9.workspace.workspaceFolders;
    if (workspaceFolders && workspaceFolders.length > 0) {
      return workspaceFolders[0].uri.fsPath;
    }
    const globalDir = path3.join(this.context.globalStorageUri.fsPath, "sql-scripts");
    if (!fs3.existsSync(globalDir)) {
      fs3.mkdirSync(globalDir, { recursive: true });
    }
    return globalDir;
  }
  refresh() {
    this._onDidChangeTreeData.fire();
  }
  getTreeItem(element) {
    return element;
  }
  async getChildren(element) {
    const targetDir = element ? element.fullPath : this.getRootFolderPath();
    if (!fs3.existsSync(targetDir)) {
      return [];
    }
    try {
      const entries = fs3.readdirSync(targetDir, { withFileTypes: true });
      const filtered = entries.filter(
        (entry) => entry.name !== "node_modules" && entry.name !== ".git"
      );
      filtered.sort((a, b) => {
        if (a.isDirectory() && !b.isDirectory()) {
          return -1;
        }
        if (!a.isDirectory() && b.isDirectory()) {
          return 1;
        }
        return a.name.localeCompare(b.name);
      });
      return filtered.map(
        (entry) => new FileTreeItem(
          entry.name,
          path3.join(targetDir, entry.name),
          entry.isDirectory()
        )
      );
    } catch (err) {
      vscode9.window.showErrorMessage(`L\u1ED7i \u0111\u1ECDc th\u01B0 m\u1EE5c: ${err.message}`);
      return [];
    }
  }
};

// src/commands/fileCommands.ts
function registerFileCommands(context) {
  const fileTreeProvider = new SqlFileTreeProvider(context);
  vscode10.window.registerTreeDataProvider("sqlFilesView", fileTreeProvider);
  const createFileCmd = vscode10.commands.registerCommand(
    "sql-table-reader.createSqlFile",
    async (targetItem) => {
      const baseDir = targetItem?.isDirectory ? targetItem.fullPath : fileTreeProvider.getRootFolderPath();
      const fileName = await vscode10.window.showInputBox({
        prompt: "Nh\u1EADp t\xEAn t\u1EC7p m\u1EDBi (m\u1EB7c \u0111\u1ECBnh \u0111u\xF4i .sql n\u1EBFu kh\xF4ng nh\u1EADp \u0111u\xF4i)",
        placeHolder: "truy_van_bao_cao.sql"
      });
      if (!fileName) {
        return;
      }
      const finalName = fileName.includes(".") ? fileName : `${fileName}.sql`;
      const fullPath = path4.join(baseDir, finalName);
      if (fs4.existsSync(fullPath)) {
        vscode10.window.showErrorMessage(`T\u1EC7p "${finalName}" \u0111\xE3 t\u1ED3n t\u1EA1i!`);
        return;
      }
      fs4.writeFileSync(fullPath, "-- Vi\u1EBFt c\xE2u l\u1EC7nh SQL c\u1EE7a b\u1EA1n t\u1EA1i \u0111\xE2y\n", "utf8");
      fileTreeProvider.refresh();
      const doc = await vscode10.workspace.openTextDocument(fullPath);
      await vscode10.window.showTextDocument(doc);
    }
  );
  const createFolderCmd = vscode10.commands.registerCommand(
    "sql-table-reader.createSqlFolder",
    async (targetItem) => {
      const baseDir = targetItem?.isDirectory ? targetItem.fullPath : fileTreeProvider.getRootFolderPath();
      const folderName = await vscode10.window.showInputBox({
        prompt: "Nh\u1EADp t\xEAn th\u01B0 m\u1EE5c m\u1EDBi",
        placeHolder: "BaoCaoThang"
      });
      if (!folderName) {
        return;
      }
      const fullPath = path4.join(baseDir, folderName);
      if (fs4.existsSync(fullPath)) {
        vscode10.window.showErrorMessage(`Th\u01B0 m\u1EE5c "${folderName}" \u0111\xE3 t\u1ED3n t\u1EA1i!`);
        return;
      }
      fs4.mkdirSync(fullPath, { recursive: true });
      fileTreeProvider.refresh();
    }
  );
  const renameFileItemCmd = vscode10.commands.registerCommand(
    "sql-table-reader.renameFileItem",
    async (item) => {
      if (!item) {
        return;
      }
      const newName = await vscode10.window.showInputBox({
        prompt: `\u0110\u1ED5i t\xEAn "${item.label}" th\xE0nh:`,
        value: item.label
      });
      if (!newName || newName === item.label) {
        return;
      }
      const newPath = path4.join(path4.dirname(item.fullPath), newName);
      if (fs4.existsSync(newPath)) {
        vscode10.window.showErrorMessage(`T\xEAn "${newName}" \u0111\xE3 t\u1ED3n t\u1EA1i!`);
        return;
      }
      fs4.renameSync(item.fullPath, newPath);
      fileTreeProvider.refresh();
    }
  );
  const deleteFileItemCmd = vscode10.commands.registerCommand(
    "sql-table-reader.deleteFileItem",
    async (item) => {
      if (!item) {
        return;
      }
      const confirm = await vscode10.window.showWarningMessage(
        `B\u1EA1n c\xF3 ch\u1EAFc ch\u1EAFn mu\u1ED1n x\xF3a ${item.isDirectory ? "th\u01B0 m\u1EE5c" : "t\u1EC7p"} "${item.label}"?`,
        { modal: true },
        "X\xF3a"
      );
      if (confirm !== "X\xF3a") {
        return;
      }
      fs4.rmSync(item.fullPath, { recursive: true, force: true });
      fileTreeProvider.refresh();
    }
  );
  const refreshFilesCmd = vscode10.commands.registerCommand("sql-table-reader.refreshFiles", () => {
    fileTreeProvider.refresh();
  });
  const runSqlFileNowCmd = vscode10.commands.registerCommand(
    "sql-table-reader.runSqlFileNow",
    async (targetItem) => {
      let sqlText = "";
      if (targetItem && typeof targetItem.fsPath === "string") {
        const editor = vscode10.window.activeTextEditor;
        if (editor && editor.document.uri.fsPath === targetItem.fsPath && !editor.selection.isEmpty) {
          sqlText = editor.document.getText(editor.selection);
        } else {
          sqlText = fs4.readFileSync(targetItem.fsPath, "utf8");
        }
      } else if (targetItem && typeof targetItem.fullPath === "string" && !targetItem.isDirectory) {
        sqlText = fs4.readFileSync(targetItem.fullPath, "utf8");
      } else {
        const editor = vscode10.window.activeTextEditor;
        if (!editor) {
          vscode10.window.showWarningMessage("Vui l\xF2ng m\u1EDF m\u1ED9t t\u1EC7p .sql \u0111\u1EC3 th\u1EF1c thi.");
          return;
        }
        const selection = editor.selection;
        sqlText = !selection.isEmpty ? editor.document.getText(selection) : editor.document.getText();
      }
      if (!sqlText.trim()) {
        vscode10.window.showWarningMessage("N\u1ED9i dung t\u1EC7p SQL \u0111ang tr\u1ED1ng.");
        return;
      }
      const selectedConfig = await selectDatabaseConfig();
      if (!selectedConfig) {
        return;
      }
      let selectedSchema = "dbo";
      try {
        const pool = await getOrCreatePool(selectedConfig);
        const schemaRes = await pool.request().query(`
                    SELECT DISTINCT TABLE_SCHEMA AS SchemaName
                    FROM INFORMATION_SCHEMA.TABLES
                    ORDER BY TABLE_SCHEMA
                `);
        const schemas = schemaRes.recordset.map((r) => r.SchemaName);
        if (!schemas.includes("dbo")) {
          schemas.unshift("dbo");
        }
        const pickedSchema = await vscode10.window.showQuickPick(
          schemas.map((s) => ({
            label: `$(symbol-namespace) ${s}`,
            description: s === "dbo" ? "Schema m\u1EB7c \u0111\u1ECBnh" : "",
            schemaName: s
          })),
          {
            placeHolder: `[${selectedConfig.name || selectedConfig.database}] Ch\u1ECDn Schema m\u1EB7c \u0111\u1ECBnh cho phi\xEAn ch\u1EA1y n\xE0y...`
          }
        );
        if (!pickedSchema) {
          return;
        }
        selectedSchema = pickedSchema.schemaName;
      } catch (err) {
        vscode10.window.showErrorMessage(`L\u1ED7i k\u1EBFt n\u1ED1i SQL Server: ${err.message}`);
        return;
      }
      let finalQuery = sqlText.replace(/\{\{schema\}\}/gi, selectedSchema);
      if (selectedSchema !== "dbo" && !finalQuery.toLowerCase().includes(`${selectedSchema.toLowerCase()}.`)) {
        finalQuery = `-- Schema ng\u1EEF c\u1EA3nh: [${selectedSchema}]
${finalQuery}`;
      }
      await openCustomQueryEditor(context, selectedConfig, finalQuery, true);
    }
  );
  context.subscriptions.push(
    createFileCmd,
    createFolderCmd,
    renameFileItemCmd,
    deleteFileItemCmd,
    refreshFilesCmd,
    runSqlFileNowCmd
  );
}

// src/extension.ts
function activate(context) {
  registerDbCommands(context);
  registerFileCommands(context);
}
async function deactivate() {
  await clearAllPoolsAndCache();
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  activate,
  deactivate
});
//# sourceMappingURL=extension.js.map
