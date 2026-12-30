import type { IConnection } from '../contracts/IConnection';
import type { SQLiteConnectionConfig } from '../contracts/providerTypes';
import { DatabaseError } from '../contracts/providerTypes';
import Database from 'better-sqlite3';

export class SqliteConnection implements IConnection {
    private db: Database.Database | null = null;

    constructor(private readonly config: SQLiteConnectionConfig) {}

    async connect(): Promise<void> {
        if (this.db) {
            return;
        }

        try {
            this.db = new Database(this.config.database, {
                readonly: this.config.readOnly ?? false
            });
            this.db.pragma(
                `busy_timeout = ${Math.max(0, this.config.busyTimeoutMs ?? 5000)}`
            );
        } catch (error) {
            this.db = null;
            throw new DatabaseError(
                `SQLite connection failed: ${error instanceof Error ? error.message : String(error)}`,
                'CONNECT_FAILED',
                { provider: 'sqlite', cause: error }
            );
        }
    }

    async disconnect(): Promise<void> {
        if (!this.db) {
            return;
        }

        const db = this.db;
        this.db = null;

        try {
            db.close();
        } catch {
            this.db = db;
        }
    }

    async testConnection(): Promise<boolean> {
        try {
            await this.connect();
            this.getDatabase().prepare('SELECT 1 AS ok').get();
            return true;
        } catch {
            return false;
        }
    }


    async discardDatabase(db: Database.Database): Promise<void> {
        if (this.db === db) {
            this.db = null;
        }

        try {
            db.close();
        } catch {
            // Do not reuse a connection whose transaction state is unknown.
        }
    }

    getDatabase(): Database.Database {
        if (!this.db) {
            throw new DatabaseError(
                'SQLite connection is not active.',
                'CONNECT_FAILED',
                { provider: 'sqlite' }
            );
        }

        return this.db;
    }
}