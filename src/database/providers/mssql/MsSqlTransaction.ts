import * as sql from 'mssql';

import { DatabaseError } from '../contracts/providerTypes';
import type { ITransaction } from '../contracts/ITransaction';
import type { CrudStatementExecutor } from '../contracts/ICrudProvider';
import { toDatabaseError } from '../common/errors';

export class MsSqlTransaction implements ITransaction, CrudStatementExecutor {
    private finalized = false;

    constructor(private readonly transaction: sql.Transaction) {}

    get isActive(): boolean {
        return !this.finalized;
    }

    async execute(
        query: string,
        values: unknown[] = []
    ): Promise<{ rowsAffected: number; rows?: Record<string, unknown>[] }> {
        if (this.finalized) {
            throw new DatabaseError(
                'Transaction has already been finalized.',
                'TRANSACTION_FAILED',
                { provider: 'mssql' }
            );
        }

        try {
            const request = new sql.Request(this.transaction);
            values.forEach((value, index) => {
                request.input(`p${index}`, value);
            });

            const result = await request.query(query);
            return {
                rowsAffected: result.rowsAffected.reduce(
                    (total, count) => total + count,
                    0
                ),
                rows: result.recordset as Record<string, unknown>[] | undefined
            };
        } catch (error) {
            throw toDatabaseError(
                error,
                'Transaction query failed',
                'QUERY_FAILED',
                'mssql'
            );
        }
    }

    async commit(): Promise<void> {
        if (this.finalized) return;

        try {
            await this.transaction.commit();
            this.finalized = true;
        } catch (error) {
            // Leave active until the caller attempts rollback. The outcome
            // of a failed COMMIT can be uncertain, so do not mark it retryable.
            throw new DatabaseError(
                `COMMIT failed: ${error instanceof Error ? error.message : String(error)}`,
                'TRANSACTION_FAILED',
                { provider: 'mssql', cause: error }
            );
        }
    }

    async rollback(): Promise<void> {
        if (this.finalized) return;

        try {
            await this.transaction.rollback();
        } catch (error) {
            throw new DatabaseError(
                `ROLLBACK failed: ${error instanceof Error ? error.message : String(error)}`,
                'TRANSACTION_FAILED',
                { provider: 'mssql', cause: error }
            );
        } finally {
            this.finalized = true;
        }
    }
}
