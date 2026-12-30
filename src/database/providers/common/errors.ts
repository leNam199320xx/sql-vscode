import {
    DatabaseError,
    type DatabaseErrorCode,
    type DatabaseProviderType
} from '../contracts/providerTypes';

function errorCode(error: unknown): string {
    if (!error || typeof error !== 'object') return '';
    const value = error as { code?: unknown };
    return String(value.code ?? '').toUpperCase();
}

export function isDatabaseTimeout(
    error: unknown,
    provider: DatabaseProviderType
): boolean {
    const code = errorCode(error);

    switch (provider) {
        case 'mysql':
            return code === 'PROTOCOL_SEQUENCE_TIMEOUT';
        case 'postgres':
            return code === '57014';
        case 'mssql':
            return code === 'ETIMEOUT';
        case 'sqlite':
            return false;
    }
}

function isRetryableDatabaseFailure(
    error: unknown,
    provider: DatabaseProviderType
): boolean {
    if (!error || typeof error !== 'object') {
        return false;
    }

    const value = error as {
        code?: unknown;
        errno?: unknown;
        number?: unknown;
    };

    const code = String(value.code ?? '').toUpperCase();
    const errno = Number(
        provider === 'mssql' ? value.number :
        provider === 'mysql' ? value.errno :
        Number.NaN
    );

    switch (provider) {
        case 'mysql':
            return (
                code === 'ER_LOCK_DEADLOCK' ||
                code === 'ER_LOCK_WAIT_TIMEOUT' ||
                errno === 1213 ||
                errno === 1205
            );

        case 'postgres':
            return code === '40001' || code === '40P01';

        case 'sqlite':
            return (
                code === 'SQLITE_BUSY' ||
                code === 'SQLITE_LOCKED' ||
                code.startsWith('SQLITE_BUSY_') ||
                code.startsWith('SQLITE_LOCKED_')
            );

        case 'mssql':
            return errno === 1205 || errno === 1222;
    }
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
    const timedOut = isDatabaseTimeout(error, provider);
    const detail = timedOut && provider === 'mysql'
        ? `${message} The client stopped waiting, but MySQL may still complete the statement; verify the data before retrying.`
        : message;

    return new DatabaseError(`${operation}: ${detail}`, timedOut ? 'TIMEOUT' : code, {
        provider,
        cause: error,
        // Retryable is metadata only; callers must still ensure the whole
        // transaction was rolled back before attempting a retry.
        retryable:
            !timedOut &&
            !/^\\s*(COMMIT|ROLLBACK)\\b/i.test(operation) &&
            isRetryableDatabaseFailure(error, provider)
    });
}
