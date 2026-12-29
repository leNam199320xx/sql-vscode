import {
    DatabaseError,
    type DatabaseErrorCode,
    type DatabaseProviderType
} from '../contracts/providerTypes';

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
        cause: error
    });
}