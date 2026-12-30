import { Client } from 'pg';

import type { IConnection } from '../contracts/IConnection';
import type {
    PostgresConnectionConfig
} from '../contracts/providerTypes';
import { DatabaseError } from '../contracts/providerTypes';
import { toDatabaseError } from '../common/errors';

export class PostgresConnection implements IConnection {
    private client: Client | null = null;

    constructor(private readonly config: PostgresConnectionConfig) {}

    async connect(): Promise<void> {
        if (this.client) {
            return;
        }

        const client = new Client({
            host: this.config.host,
            port: this.config.port ?? 5432,
            database: this.config.database,
            user: this.config.user,
            password: this.config.password,
            connectionTimeoutMillis: this.config.connectTimeout ?? 10000,
            statement_timeout: Math.max(1, this.config.requestTimeout ?? 30000),
            ssl: this.resolveSsl(this.config.ssl)
        });

        try {
            await client.connect();
            await client.query('SELECT 1');
        } catch (error) {
            await client.end().catch(() => undefined);
            throw new DatabaseError(
                `PostgreSQL connection failed: ${error instanceof Error ? error.message : String(error)}`,
                'CONNECT_FAILED',
                { provider: 'postgres', cause: error }
            );
        }

        this.client = client;
    }

    async disconnect(): Promise<void> {
        if (!this.client) {
            return;
        }

        const client = this.client;
        this.client = null;

        try {
            await client.end();
        } catch (error) {
            throw toDatabaseError(
                error,
                'Disconnect',
                'CONNECT_FAILED',
                'postgres'
            );
        }
    }

    async discardClient(client: Client): Promise<void> {
        if (this.client === client) {
            this.client = null;
        }

        await client.end().catch(() => undefined);
    }

    async testConnection(): Promise<boolean> {
        try {
            await this.connect();
            await this.client!.query('SELECT 1');
            return true;
        } catch {
            return false;
        }
    }

    getClient(): Client {
        if (!this.client) {
            throw new DatabaseError(
                'PostgreSQL connection is not active.',
                'CONNECT_FAILED',
                { provider: 'postgres' }
            );
        }

        return this.client;
    }

    private resolveSsl(
        ssl: PostgresConnectionConfig['ssl']
    ): false | Record<string, unknown> | undefined {
        if (ssl === undefined || ssl === false) {
            return undefined;
        }

        if (ssl === true) {
            return {};
        }

        return ssl;
    }
}