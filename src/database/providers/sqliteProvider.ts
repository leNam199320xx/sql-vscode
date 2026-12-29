import Database from 'better-sqlite3';

export class SqliteProvider {
    private db: Database.Database | null = null;
    constructor(private cfg: any) {}
    async connect() {
        this.db = new Database(this.cfg.database);
    }
    async query(sqlText: string) {
        if (!this.db) {
            await this.connect();
        }
        const stmt = this.db!.prepare(sqlText);
        if (/^\s*(select|pragma)/i.test(sqlText)) {
            return { rows: stmt.all(), columns: stmt.columns().map((c: any) => c.name) };
        }
        const info = stmt.run();
        return { rows: [], rowsAffected: info.changes };
    }
    async close() {
        this.db?.close();
        this.db = null;
    }
}