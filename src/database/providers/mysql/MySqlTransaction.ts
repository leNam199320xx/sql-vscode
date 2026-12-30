
import type { PoolConnection } from 'mysql2/promise';

import type { ITransaction } from '../contracts/ITransaction';
import type { CrudStatementExecutor } from '../contracts/ICrudProvider';
import { toDatabaseError } from '../common/errors';

export class MySqlTransaction
    implements ITransaction, CrudStatementExecutor {

    private active = true;

    constructor(
        private readonly connection: PoolConnection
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
                sql,
                values as any[]
            );

            return {
                rowsAffected:
                    'affectedRows' in result
                        ? Number(result.affectedRows)
                        : 0
            };
        } catch (error) {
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
            let rollbackFailed = false;

            try {
                await this.connection.rollback();
            } catch (rollbackError) {
                rollbackFailed = true;

                console.error(
                    '[MySQL Transaction] Rollback after commit failure:',
                    rollbackError
                );
            } finally {
                this.active = false;

                if (rollbackFailed) {
                    this.connection.destroy();
                } else {
                    this.connection.release();
                }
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
