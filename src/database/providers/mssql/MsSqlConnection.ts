import type * as sql from 'mssql';

import type { IConnection } from '../contracts/IConnection';
import type { NamedSqlConfig } from '../../types';

import {
    closePool,
    getOrCreatePool
} from '../../connectionPool';

export class MsSqlConnection implements IConnection {
    constructor(private readonly config: NamedSqlConfig) {}

    async connect(): Promise<void> {
        await getOrCreatePool(this.config);
    }

    async disconnect(): Promise<void> {
        await closePool(this.config);
    }

    async testConnection(): Promise<boolean> {
        try {
            const pool = await getOrCreatePool(this.config);
            await pool.request().query('SELECT 1 AS ok');
            return true;
        } catch {
            return false;
        }
    }

    async getPool(): Promise<sql.ConnectionPool> {
        return getOrCreatePool(this.config);
    }
}