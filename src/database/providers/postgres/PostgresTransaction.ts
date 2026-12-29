import type { Client } from 'pg';

import type { ITransaction } from '../contracts/ITransaction';
import { toDatabaseError } from '../common/errors';

export class PostgresTransaction implements ITransaction {
    private active = true;

    constructor(private readonly client: Client) {}

    get isActive(): boolean {
        return this.active;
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