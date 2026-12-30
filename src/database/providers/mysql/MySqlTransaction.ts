
import type { PoolConnection } from 'mysql2/promise';

import type { ITransaction } from '../contracts/ITransaction';
import type { CrudStatementExecutor } from '../contracts/ICrudProvider';
import { isDatabaseTimeout, toDatabaseError } from '../common/errors';

export class MySqlTransaction
    implements ITransaction, CrudStatementExecutor {

    private active = true;

    constructor(
        private readonly connection: PoolConnection
    ) { }

    get isActive(): boolean {
        return this.active;
    }

    private get requestTimeout(): number {
        return Math.max(1, Number((this.connection.config as { requestTimeout?: number }).requestTimeout ?? 30000));
    }

    /**
     * Thực thi SQL trên chính connection đang giữ transaction.
     */
    async execute(
        sql: string,
        values: unknown[]
    ): Promise<{ rowsAffected: number }> {
        if (!this.active) {
            throw new Error(
                'Cannot execute query: transaction is no longer active.'
            );
        }

        try {
            const [result] = await this.connection.execute(
                { sql, timeout: this.requestTimeout },
                values as any[]
            );

            return {
                rowsAffected:
                    'affectedRows' in result
                        ? Number(result.affectedRows)
                        : 0
            };
        } catch (error) {
            if (isDatabaseTimeout(error, 'mysql')) {
                this.active = false;
                this.connection.destroy();
            }
            throw toDatabaseError(
                error,
                'Execute transaction query',
                'QUERY_FAILED',
                'mysql'
            );
        }
    }

    /**
     * Commit transaction.
     */
    async commit(): Promise<void> {
        if (!this.active) {
            return;
        }

        try {
            await this.connection.commit();
        } catch (error) {
            try {
                await this.connection.rollback();
            } catch (rollbackError) {
                console.error(
                    '[MySQL Transaction] Rollback after commit failure:',
                    rollbackError
                );
            } finally {
                this.active = false;
                // COMMIT outcome is uncertain; never return this connection to the pool.
                this.connection.destroy();
            }

            throw toDatabaseError(
                error,
                'COMMIT TRANSACTION',
                'TRANSACTION_FAILED',
                'mysql'
            );
        }

        this.active = false;
        this.connection.release();
    }

    /**
     * Rollback transaction.
     */
    async rollback(): Promise<void> {
        if (!this.active) {
            return;
        }

        try {
            await this.connection.rollback();
        } catch (error) {
            this.active = false;
            this.connection.destroy();

            throw toDatabaseError(
                error,
                'ROLLBACK TRANSACTION',
                'TRANSACTION_FAILED',
                'mysql'
            );
        }

        this.active = false;
        this.connection.release();
    }
}
