import type { ITransaction } from '../contracts/ITransaction';
import { DatabaseError } from '../contracts/providerTypes';
import type Database from 'better-sqlite3';

export class SqliteTransaction implements ITransaction {
    private finalized = false;

    constructor(private readonly db: Database.Database) {}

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
        } catch (error) {
            throw new DatabaseError(
                `ROLLBACK failed: ${error instanceof Error ? error.message : String(error)}`,
                'TRANSACTION_FAILED',
                { provider: 'sqlite', cause: error }
            );
        } finally {
            this.finalized = true;
        }
    }
}