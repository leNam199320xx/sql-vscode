import type { PoolConnection } from 'mysql2/promise';

import type { ITransaction } from '../contracts/ITransaction';
import { DatabaseError } from '../contracts/providerTypes';
import { toDatabaseError } from '../common/errors';

export class MySqlTransaction implements ITransaction {
    private active = true;

    constructor(private readonly connection: PoolConnection) {}

    get isActive(): boolean {
        return this.active;
    }

    async commit(): Promise<void> {
        if (!this.active) {
            return;
        }

        try {
            await this.connection.query('COMMIT');
            this.active = false;
        } catch (error) {
            this.active = false;
            throw toDatabaseError(
                error,
                'COMMIT TRANSACTION',
                'TRANSACTION_FAILED',
                'mysql'
            );
        } finally {
            this.connection.release();
        }
    }

    async rollback(): Promise<void> {
        if (!this.active) {
            return;
        }

        try {
            await this.connection.query('ROLLBACK');
        } catch (error) {
            throw toDatabaseError(
                error,
                'ROLLBACK TRANSACTION',
                'TRANSACTION_FAILED',
                'mysql'
            );
        } finally {
            this.active = false;
            this.connection.release();
        }
    }
}