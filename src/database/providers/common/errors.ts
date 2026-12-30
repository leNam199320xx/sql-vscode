import {
    DatabaseError,
    type DatabaseErrorCode,
    type DatabaseProviderType
} from '../contracts/providerTypes';

function isRetryableDatabaseFailure(error: unknown): boolean {
    if (!error || typeof error !== 'object') {
        return false;
    }

    const value = error as {
        code?: unknown;
        errno?: unknown;
        number?: unknown;
    };

    const code = String(value.code ?? '').toUpperCase();
    const errno = Number(value.errno ?? value.number);

    // MySQL: deadlock and lock wait timeout.
    if (
        code === 'ER_LOCK_DEADLOCK' ||
        code === 'ER_LOCK_WAIT_TIMEOUT' ||
        errno === 1213 ||
        errno === 1205
    ) {
        return true;
    }

    // PostgreSQL: serialization failure and deadlock detected.
    if (code === '40001' || code === '40P01') {
        return true;
    }

    // SQLite: database busy or locked.
    if (
        code === 'SQLITE_BUSY' ||
        code === 'SQLITE_LOCKED' ||
        code.startsWith('SQLITE_BUSY_') ||
        code.startsWith('SQLITE_LOCKED_')
    ) {
        return true;
    }

    // SQL Server: deadlock victim and lock request timeout.
    return errno === 1205 || errno === 1222;
}

export function toDatabaseError(
    error: unknown,
    operation: string,
    code: DatabaseErrorCode = 'QUERY_FAILED',
    provider: DatabaseProviderType = 'mssql'
): DatabaseError {
    if (error instanceof DatabaseError) {
        return error;
    }

    const message = error instanceof Error ? error.message : String(error);

    return new DatabaseError(`${operation}: ${message}`, code, {
        provider,
        cause: error,
        // Retryable is metadata only; callers must still ensure the whole
        // transaction was rolled back before attempting a retry.
        retryable: isRetryableDatabaseFailure(error)
    });
}