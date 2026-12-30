
import type { ISqlDialect } from '../contracts/ISqlDialect';

export class MySqlDialect implements ISqlDialect {
    readonly name = 'mysql';

    quoteIdentifier(identifier: string): string {
        const value = identifier.trim();

        if (!value) {
            throw new Error('Identifier must not be empty.');
        }

        return `\`${value.replace(/`/g, '``')}\``;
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
            throw new Error(
                'Parameter index must be a non-negative integer.'
            );
        }

        return '?';
    }

    parameterPlaceholderFor(name: string): string {
        const value = name.trim();

        if (!/^[_A-Za-z][_A-Za-z0-9]*$/.test(value)) {
            throw new Error(`Invalid parameter name: ${name}`);
        }

        return '?';
    }

    paginationClause(limit: number, offset: number): string {
        if (!Number.isSafeInteger(limit) || limit < 0) {
            throw new Error(
                'limit must be a non-negative safe integer.'
            );
        }

        if (!Number.isSafeInteger(offset) || offset < 0) {
            throw new Error(
                'offset must be a non-negative safe integer.'
            );
        }

        return `LIMIT ${offset}, ${limit}`;
    }

    getCurrentTimestamp(): string {
        return 'CURRENT_TIMESTAMP';
    }

    buildReturning(columns: string[]): string {
        void columns;
        return '';
    }
}
