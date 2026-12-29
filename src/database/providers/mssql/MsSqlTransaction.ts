import * as sql from 'mssql';

import {
    DatabaseError
} from '../contracts/providerTypes';
import type { ITransaction } from '../contracts/ITransaction';

export class MsSqlTransaction implements ITransaction {
    private finalized = false;

    constructor(private readonly transaction: sql.Transaction) {}

    get isActive(): boolean {
        return !this.finalized;
    }

    async commit(): Promise<void> {
        if (this.finalized) {
            return;
        }

        try {
            await this.transaction.commit();
            this.finalized = true;
        } catch (error) {
            throw new DatabaseError(
                `COMMIT failed: ${error instanceof Error ? error.message : String(error)}`,
                'TRANSACTION_FAILED',
                { cause: error }
            );
        }
    }

    async rollback(): Promise<void> {
        if (this.finalized) {
            return;
        }

        try {
            await this.transaction.rollback();
        } catch (error) {
            throw new DatabaseError(
                `ROLLBACK failed: ${error instanceof Error ? error.message : String(error)}`,
                'TRANSACTION_FAILED',
                { cause: error }
            );
        } finally {
            this.finalized = true;
        }
    }
}