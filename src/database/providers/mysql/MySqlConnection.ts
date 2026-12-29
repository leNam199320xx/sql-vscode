import type { Pool, PoolConnection } from 'mysql2/promise';
import { createPool } from 'mysql2/promise';

import type { IConnection } from '../contracts/IConnection';
import type {
    MySqlConnectionConfig
} from '../contracts/providerTypes';
import { DatabaseError } from '../contracts/providerTypes';
import { toDatabaseError } from '../common/errors';

export class MySqlConnection implements IConnection {
    private pool: Pool | null = null;

    constructor(private readonly config: MySqlConnectionConfig) {}

    async connect(): Promise<void> {
        if (this.pool) {
            return;
        }

        const pool = createPool({
            host: this.config.host,
            port: this.config.port ?? 3306,
            database: this.config.database,
            user: this.config.user,
            password: this.config.password,
            connectTimeout: this.config.connectTimeout ?? 10000,
            ssl: this.resolveSsl(this.config.ssl),
            waitForConnections: true,
            connectionLimit: 1,
            namedPlaceholders: false
        });

        try {
            const connection = await pool.getConnection();

            try {
                await connection.query('SELECT 1');
            } finally {
                connection.release();
            }
        } catch (error) {
            await pool.end().catch(() => undefined);
            throw new DatabaseError(
                `MySQL connection failed: ${error instanceof Error ? error.message : String(error)}`,
                'CONNECT_FAILED',
                { provider: 'mysql', cause: error }
            );
        }

        this.pool = pool;
    }

    async disconnect(): Promise<void> {
        if (!this.pool) {
            return;
        }

        const pool = this.pool;
        this.pool = null;

        try {
            await pool.end();
        } catch (error) {
            throw toDatabaseError(
                error,
                'Disconnect',
                'CONNECT_FAILED',
                'mysql'
            );
        }
    }

    async testConnection(): Promise<boolean> {
        try {
            await this.connect();
            const connection = await this.pool!.getConnection();

            try {
                await connection.query('SELECT 1');
            } finally {
                connection.release();
            }

            return true;
        } catch {
            return false;
        }
    }

    getPool(): Pool {
        if (!this.pool) {
            throw new DatabaseError(
                'MySQL connection is not active.',
                'CONNECT_FAILED',
                { provider: 'mysql' }
            );
        }

        return this.pool;
    }

    async getConnection(): Promise<PoolConnection> {
        const pool = this.getPool();

        try {
            return await pool.getConnection();
        } catch (error) {
            throw toDatabaseError(
                error,
                'Acquire MySQL connection',
                'CONNECT_FAILED',
                'mysql'
            );
        }
    }

    private resolveSsl(
        ssl: MySqlConnectionConfig['ssl']
    ): Record<string, unknown> | undefined {
        if (ssl === undefined || ssl === false) {
            return undefined;
        }

        if (ssl === true) {
            return {};
        }

        return ssl;
    }
}