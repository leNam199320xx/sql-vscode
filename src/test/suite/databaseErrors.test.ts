import * as assert from 'node:assert/strict';
import { toDatabaseError } from '../../database/providers/common/errors';

suite('Database error classification', () => {
    test('classifies MySQL deadlocks as retryable metadata', () => {
        const error = Object.assign(new Error('Deadlock'), {
            code: 'ER_LOCK_DEADLOCK',
            errno: 1213
        });

        assert.equal(
            toDatabaseError(error, 'UPDATE', 'QUERY_FAILED', 'mysql').retryable,
            true
        );
    });

    test('classifies PostgreSQL serialization and deadlock errors', () => {
        for (const code of ['40001', '40P01']) {
            const error = Object.assign(new Error(code), { code });
            assert.equal(
                toDatabaseError(error, 'UPDATE', 'QUERY_FAILED', 'postgres').retryable,
                true
            );
        }
    });

    test('classifies SQLite busy and locked errors', () => {
        for (const code of ['SQLITE_BUSY', 'SQLITE_BUSY_SNAPSHOT', 'SQLITE_LOCKED_SHAREDCACHE']) {
            const error = Object.assign(new Error(code), { code });
            assert.equal(
                toDatabaseError(error, 'UPDATE', 'QUERY_FAILED', 'sqlite').retryable,
                true
            );
        }
    });

    test('classifies SQL Server deadlock and lock timeout errors', () => {
        for (const number of [1205, 1222]) {
            const error = Object.assign(new Error(String(number)), { number });
            assert.equal(
                toDatabaseError(error, 'UPDATE', 'QUERY_FAILED', 'mssql').retryable,
                true
            );
        }
    });

    test('does not classify a provider-specific numeric field for another provider', () => {
        const error = Object.assign(new Error('not a MySQL errno'), {
            number: 1205
        });

        assert.equal(
            toDatabaseError(error, 'UPDATE', 'QUERY_FAILED', 'mysql').retryable,
            false
        );
    });

    test('maps MySQL client query timeout to non-retryable TIMEOUT', () => {
        const error = Object.assign(new Error('query timed out'), {
            code: 'PROTOCOL_SEQUENCE_TIMEOUT'
        });
        const mapped = toDatabaseError(error, 'INSERT', 'QUERY_FAILED', 'mysql');

        assert.equal(mapped.code, 'TIMEOUT');
        assert.equal(mapped.retryable, false);
        assert.match(mapped.message, /verify the data before retrying/i);
    });

    test('maps PostgreSQL statement timeout to TIMEOUT', () => {
        const error = Object.assign(new Error('statement timeout'), {
            code: '57014'
        });

        const mapped = toDatabaseError(error, 'SELECT', 'QUERY_FAILED', 'postgres');
        assert.equal(mapped.code, 'TIMEOUT');
        assert.equal(mapped.retryable, false);
    });

    test('does not mark COMMIT or ROLLBACK failures as retryable', () => {
        const error = Object.assign(new Error('deadlock'), {
            code: 'ER_LOCK_DEADLOCK',
            errno: 1213
        });

        assert.equal(
            toDatabaseError(error, 'COMMIT TRANSACTION', 'TRANSACTION_FAILED', 'mysql').retryable,
            false
        );
        assert.equal(
            toDatabaseError(error, 'ROLLBACK TRANSACTION', 'TRANSACTION_FAILED', 'mysql').retryable,
            false
        );
    });
});
