export function bindSqliteValue(value: unknown): unknown {
    if (value === undefined) {
        return null;
    }

    if (value instanceof Date) {
        return value.toISOString();
    }

    if (typeof value === 'bigint') {
        const number = Number(value);

        if (!Number.isSafeInteger(number)) {
            throw new Error('BigInt value is too large to bind.');
        }

        return number;
    }

    return value;
}