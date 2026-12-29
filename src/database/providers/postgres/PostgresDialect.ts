import type { ISqlDialect } from '../contracts/ISqlDialect';

export class PostgresDialect implements ISqlDialect {
    readonly name = 'postgres';

    quoteIdentifier(identifier: string): string {
        const value = identifier.trim();

        if (!value) {
            throw new Error('Identifier must not be empty.');
        }

        return `"${value.replace(/"/g, '""')}"`;
    }

    quoteQualifiedName(parts: string[]): string {
        if (parts.length === 0) {
            throw new Error('At least one name part is required.');
        }

        return parts
            .map(part => this.quoteIdentifier(part))
            .join('.');
    }

    parameterPlaceholder(index: number): string {
        if (!Number.isInteger(index) || index < 0) {
            throw new Error('Parameter index must be a non-negative integer.');
        }

        return `$${index + 1}`;
    }

    parameterPlaceholderFor(name: string): string {
        const value = name.trim();

        if (!/^[_A-Za-z][_A-Za-z0-9]*$/.test(value)) {
            throw new Error(`Invalid parameter name: ${name}`);
        }

        return '$1';
    }

    paginationClause(limit: number, offset: number): string {
        if (!Number.isFinite(limit) || limit < 0) {
            throw new Error('limit must be a non-negative number.');
        }

        if (!Number.isFinite(offset) || offset < 0) {
            throw new Error('offset must be a non-negative number.');
        }

        return `LIMIT ${limit} OFFSET ${offset}`;
    }

    getCurrentTimestamp(): string {
        return 'CURRENT_TIMESTAMP';
    }

    buildReturning(columns: string[]): string {
        if (columns.length === 0) {
            return '';
        }

        return `RETURNING ${columns
            .map(column => this.quoteIdentifier(column))
            .join(', ')}`;
    }
}