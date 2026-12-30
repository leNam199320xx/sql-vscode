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

    private disconnecting = false;

    constructor(
        private readonly config: MySqlConnectionConfig
    ) { }

    async connect(): Promise<void> {
        if (this.pool) {
            return;
        }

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
            // UPDATE phải báo số dòng khớp WHERE, kể cả khi giá trị không đổi.
            // Khai báo tường minh để không phụ thuộc default FOUND_ROWS của mysql2.
            flags: ['FOUND_ROWS'],
            namedPlaceholders: false
        });

        try {
            const connection = await pool.getConnection();

            try {
                await connection.query('SELECT 1');
            } finally {
                connection.release();
            }

            this.pool = pool;
        } catch (error) {
            await pool.end().catch(() => undefined);

            throw new DatabaseError(
                `MySQL connection failed: ${error instanceof Error
                    ? error.message
                    : String(error)
                }`,
                'CONNECT_FAILED',
                {
                    provider: 'mysql',
                    cause: error
                }
            );
        }
    }

    async disconnect(): Promise<void> {
        if (!this.pool) {
            return;
        }

        const pool = this.pool;

        this.disconnecting = true;

        try {
            await pool.end();

            if (this.pool === pool) {
                this.pool = null;
            }
        } catch (error) {
            throw toDatabaseError(
                error,
                'Disconnect',
                'CONNECT_FAILED',
                'mysql'
            );
        } finally {
            this.disconnecting = false;
        }
    }

    async testConnection(): Promise<boolean> {
        try {
            await this.connect();

            const pool = this.getPool();
            const connection = await pool.getConnection();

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