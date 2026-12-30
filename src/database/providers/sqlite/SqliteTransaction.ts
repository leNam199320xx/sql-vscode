
import type { ITransaction } from '../contracts/ITransaction';
import type { CrudStatementExecutor } from '../contracts/ICrudProvider';
import { DatabaseError } from '../contracts/providerTypes';
import type Database from 'better-sqlite3';

export class SqliteTransaction implements ITransaction, CrudStatementExecutor {
    private finalized = false;

    constructor(
        private readonly db: Database.Database,
        private readonly onDiscard?: () => Promise<void>
    ) {}

    async execute(
        sql: string,
        values: unknown[]
    ): Promise<{ rowsAffected: number; rows?: Record<string, unknown>[] }> {
        if (this.finalized) {
            throw new DatabaseError(
                'Transaction is already finalized.',
                'TRANSACTION_FAILED',
                { provider: 'sqlite' }
            );
        }

        try {
            const statement = this.db.prepare(sql);
            if (statement.reader || /\bRETURNING\b/i.test(sql)) {
                const rows = statement.all(...values) as Record<string, unknown>[];
                return { rowsAffected: rows.length, rows };
            }
            const result = statement.run(...values);
            return { rowsAffected: result.changes };
        } catch (error) {
            throw new DatabaseError(
                `Transaction query failed: ${error instanceof Error ? error.message : String(error)}`,
                'QUERY_FAILED',
                { provider: 'sqlite', cause: error }
            );
        }
    }

    get isActive(): boolean {
        return !this.finalized;
    }

    async commit(): Promise<void> {
        if (this.finalized) {
            return;
        }

        try {
            this.db.exec('COMMIT');
            this.finalized = true;
        } catch (error) {
            this.finalized = true;
            await this.onDiscard?.();
            throw new DatabaseError(
                `COMMIT failed: ${error instanceof Error ? error.message : String(error)}`,
                'TRANSACTION_FAILED',
                { provider: 'sqlite', cause: error }
            );
        }
    }

    async rollback(): Promise<void> {
        if (this.finalized) {
            return;
        }

        try {
            this.db.exec('ROLLBACK');
            this.finalized = true;
        } catch (error) {
            this.finalized = true;
            await this.onDiscard?.();
            throw new DatabaseError(
                `ROLLBACK failed: ${error instanceof Error ? error.message : String(error)}`,
                'TRANSACTION_FAILED',
                { provider: 'sqlite', cause: error }
            );
        }
    }
}
