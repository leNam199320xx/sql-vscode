export interface ISqlDialect {
    readonly name: string;
    quoteIdentifier(identifier: string): string;
    quoteQualifiedName(parts: string[]): string;
    parameterPlaceholder(index: number): string;
    parameterPlaceholderFor(name: string): string;
    paginationClause(limit: number, offset: number): string;
    getCurrentTimestamp(): string;
    buildReturning(columns: string[]): string;
}