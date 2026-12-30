
import type { PoolConnection } from 'mysql2/promise';

import type { ITransaction } from '../contracts/ITransaction';
import type { CrudStatementExecutor } from '../contracts/ICrudProvider';
import { isDatabaseTimeout, toDatabaseError } from '../common/errors';

export class MySqlTransaction
    implements ITransaction, CrudStatementExecutor {

    private active = true;

    constructor(
        private readonly connection: PoolConnection,
        private readonly requestTimeout = 30000
    ) { }

    get isActive(): boolean {
        return this.active;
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
            await this.connection.query({
                sql: 'COMMIT',
                timeout: this.requestTimeout
            });
        } catch (error) {
            if (isDatabaseTimeout(error, 'mysql')) {
                this.active = false;
                // The client timeout does not prove whether COMMIT reached the server.
                // Discard the session rather than queueing another command behind it.
                this.connection.destroy();
                throw toDatabaseError(
                    error,
                    'COMMIT TRANSACTION',
                    'TRANSACTION_FAILED',
                    'mysql'
                );
            }

            try {
                await this.connection.query({
                    sql: 'ROLLBACK',
                    timeout: this.requestTimeout
                });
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
            await this.connection.query({
                sql: 'ROLLBACK',
                timeout: this.requestTimeout
            });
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
