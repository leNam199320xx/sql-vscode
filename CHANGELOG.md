# Change Log

All notable changes to the "sql-vscode" extension will be documented in this file.

Check [Keep a Changelog](http://keepachangelog.com/) for recommendations on how to structure this file.

## [Unreleased]

### Thêm
- Provider abstraction hỗ trợ nhiều loại cơ sở dữ liệu: SQL Server (`mssql`), SQLite (`sqlite`), MySQL (`mysql`), PostgreSQL (`postgres`).
- Truyền trường `provider` trong cấu hình kết nối (`sql-table-reader.connections`); mặc định là `mssql` để tương thích ngược.
- Cấp provider: `ProviderRegistry`, `ProviderFactory`, `createProvider`, `createProviderForType`, `getRegisteredProviderTypes`.
- Hợp đồng provider: `IDatabaseProvider`, `IConnection`, `IQueryExecutor`, `IMetadataProvider`, `ICrudProvider`, `ITransaction`, `ISqlDialect`.
- Lớp chung: `toDatabaseError` (trong `src/database/providers/common/errors.ts`), `DatabaseError`.
- Provider SQLite: kết nối, metadata (pragma/sqlite_master), CRUD với `RETURNING`, transactions.
- Provider MySQL: kết nối qua `mysql2`, metadata qua `information_schema`, CRUD, transactions.
- Provider PostgreSQL: kết nối qua `pg`, metadata qua `information_schema`/`pg_catalog`, CRUD với `RETURNING`, transactions với isolation level.
- Lớp chuyển đổi config (`providerAdapters.ts`) và lớp dispatch dịch vụ (`providerService.ts`) để định tuyến呼叫 theo provider; MSSQL giữ nguyên đường dẫn legacy.
- Cập nhật schema cấu hình `sql-table-reader.connections` trong `package.json` (thêm `provider`, `ssl`, `readOnly`, `busyTimeoutMs`).
- Cập nhật `README.md` với hướng dẫn cấu hình kết nối cho từng provider.

### Đã sửa
- Sửa lỗi SQLite `INSERT/UPDATE/DELETE ... RETURNING` không trả về dòng (better-sqlite3 `run()` không trả về RETURNING rows; chuyển sang `all()` khi có `RETURNING`).
- Sửa lỗi `SqliteCrud.returningClause` trả về chuỗi rỗng khi không chỉ định `returningColumns` (mặc định trả về tất cả cột).

## [0.0.6] - Initial release