import type { Client } from 'pg';

import type { ITransaction } from '../contracts/ITransaction';
import type { CrudStatementExecutor } from '../contracts/ICrudProvider';
import { toDatabaseError } from '../common/errors';

export class PostgresTransaction
    implements ITransaction, CrudStatementExecutor {

    private active = true;

    constructor(
        private readonly client: Client,
        private readonly onDiscard?: () => Promise<void>
    ) { }

    get isActive(): boolean {
        return this.active;
    }

    async execute(
        sql: string,
        values: unknown[]
    ): Promise<{
        rowsAffected: number;
        rows: Record<string, unknown>[];
    }> {
        if (!this.active) {
            throw new Error('Transaction is no longer active.');
        }

        try {
            const result = await this.client.query({
                text: sql,
                values
            });

            return {
                rowsAffected: result.rowCount ?? result.rows.length,
                rows: result.rows as Record<string, unknown>[]
            };
        } catch (error) {
            throw toDatabaseError(
                error,
                'Execute transaction query',
                'QUERY_FAILED',
                'postgres'
            );
        }
    }

    async commit(): Promise<void> {
        if (!this.active) {
            return;
        }

        try {
            await this.client.query('COMMIT');
            this.active = false;
        } catch (error) {
            this.active = false;
            await this.onDiscard?.();
            throw toDatabaseError(
                error,
                'COMMIT TRANSACTION',
                'TRANSACTION_FAILED',
                'postgres'
            );
        }
    }

    async rollback(): Promise<void> {
        if (!this.active) {
            return;
        }

        try {
            await this.client.query('ROLLBACK');
        } catch (error) {
            await this.onDiscard?.();
            throw toDatabaseError(
                error,
                'ROLLBACK TRANSACTION',
                'TRANSACTION_FAILED',
                'postgres'
            );
        } finally {
            this.active = false;
        }
    }
}