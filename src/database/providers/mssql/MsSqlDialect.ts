import type { ISqlDialect } from '../contracts/ISqlDialect';

export class MsSqlDialect implements ISqlDialect {
    readonly name = 'mssql';

    quoteIdentifier(identifier: string): string {
        const value = identifier.trim();

        if (!value) {
            throw new Error('Không được để trống identifier.');
        }

        return `[${value.replace(/]/g, ']]')}]`;
    }

    quoteQualifiedName(parts: string[]): string {
        if (parts.length === 0) {
            throw new Error('Cần ít nhất một phần tử tên.');
        }

        return parts
            .map(part => this.quoteIdentifier(part))
            .join('.');
    }

    parameterPlaceholder(index: number): string {
        if (!Number.isInteger(index) || index < 0) {
            throw new Error('Tham số phải là số nguyên không âm.');
        }

        return `@p${index + 1}`;
    }

    parameterPlaceholderFor(name: string): string {
        const value = name.trim();

        if (!/^[_A-Za-z][_A-Za-z0-9#$]*$/.test(value)) {
            throw new Error(`Tên tham số không hợp lệ: ${name}`);
        }

        return `@${value}`;
    }

    paginationClause(limit: number, offset: number): string {
        if (!Number.isFinite(limit) || limit < 0) {
            throw new Error('limit phải là số không âm.');
        }

        if (!Number.isFinite(offset) || offset < 0) {
            throw new Error('offset phải là số không âm.');
        }

        return `OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY`;
    }

    getCurrentTimestamp(): string {
        return 'GETDATE()';
    }

    buildReturning(columns: string[]): string {
        if (columns.length === 0) {
            return '';
        }

        return `OUTPUT INSERTED ${columns
            .map(column => this.quoteIdentifier(column))
            .join(', ')}`;
    }
}