import type { Pool, PoolConnection } from 'mysql2/promise';
import { createPool } from 'mysql2/promise';

import type { IConnection } from '../contracts/IConnection';
import type {
    MySqlConnectionConfig
} from '../contracts/providerTypes';

import { DatabaseError } from '../contracts/providerTypes';
import { isDatabaseTimeout, toDatabaseError } from '../common/errors';

export class MySqlConnection implements IConnection {
    private pool: Pool | null = null;
    private disconnecting = false;

    constructor(private readonly config: MySqlConnectionConfig) {}

    get requestTimeout(): number {
        return Math.max(1, this.config.requestTimeout ?? 30000);
    }

    async connect(): Promise<void> {
        if (this.pool) return;

        if (this.disconnecting) {
            throw new DatabaseError(
                'MySQL connection is disconnecting.',
                'CONNECT_FAILED',
                { provider: 'mysql' }
            );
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
            connectionLimit: 5,
            flags: ['FOUND_ROWS'],
            namedPlaceholders: false
        });

        try {
            const connection = await pool.getConnection();
            let reusable = true;
            try {
                await connection.query({
                    sql: 'SELECT 1',
                    timeout: this.requestTimeout
                });
            } catch (error) {
                if (isDatabaseTimeout(error, 'mysql')) {
                    reusable = false;
                    connection.destroy();
                }
                throw error;
            } finally {
                if (reusable) connection.release();
            }
            this.pool = pool;
        } catch (error) {
            await pool.end().catch(() => undefined);
            throw toDatabaseError(error, 'MySQL connection check', 'CONNECT_FAILED', 'mysql');
        }
    }

    async disconnect(): Promise<void> {
        if (!this.pool) return;

        const pool = this.pool;
        this.disconnecting = true;

        try {
            await pool.end();
            if (this.pool === pool) this.pool = null;
        } catch (error) {
            throw toDatabaseError(error, 'Disconnect', 'CONNECT_FAILED', 'mysql');
        } finally {
            this.disconnecting = false;
        }
    }

    async testConnection(): Promise<boolean> {
        try {
            await this.connect();
            const connection = await this.getPool().getConnection();
            let reusable = true;
            try {
                await connection.query({
                    sql: 'SELECT 1',
                    timeout: this.requestTimeout
                });
            } catch (error) {
                if (isDatabaseTimeout(error, 'mysql')) {
                    reusable = false;
                    connection.destroy();
                }
                throw error;
            } finally {
                if (reusable) connection.release();
            }
            return true;
        } catch {
            return false;
        }
    }

    getPool(): Pool {
        if (!this.pool || this.disconnecting) {
            throw new DatabaseError(
                'MySQL connection is not active.',
                'CONNECT_FAILED',
                { provider: 'mysql' }
            );
        }
        return this.pool;
    }

    async getConnection(): Promise<PoolConnection> {
        try {
            return await this.getPool().getConnection();
        } catch (error) {
            throw toDatabaseError(error, 'Acquire MySQL connection', 'CONNECT_FAILED', 'mysql');
        }
    }

    private resolveSsl(
        ssl: MySqlConnectionConfig['ssl']
    ): Record<string, unknown> | undefined {
        if (ssl === undefined || ssl === false) return undefined;
        if (ssl === true) return {};
        return ssl;
    }
}
