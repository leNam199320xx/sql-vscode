import * as assert from 'assert';
import { generateMockInsertSql } from '../database/mockDataGenerator';

suite('generateMockInsertSql', () => {
    const schema = [
        { columnName: 'Id', dataType: 'int', isNullable: false, isIdentity: true },
        { columnName: 'Name', dataType: 'nvarchar', isNullable: false, isIdentity: false },
        { columnName: 'CreatedAt', dataType: 'datetime2', isNullable: false, isIdentity: false, hasDefault: true },
        { columnName: 'IsActive', dataType: 'bit', isNullable: false, isIdentity: false }
    ];

    test('omits generated/default columns and creates requested number of rows', () => {
        const result = generateMockInsertSql(
            { provider: 'mssql' },
            'dbo.Users',
            schema,
            { rowCount: 3, includeNullableValues: false }
        );

        assert.deepStrictEqual(result.columns, ['Name', 'IsActive']);
        assert.strictEqual(result.rowCount, 3);
        assert.strictEqual(result.statements.length, 1);
        assert.match(result.sql, /INSERT INTO \[dbo\]\.\[Users\]/);
        assert.match(result.sql, /\('Mock Name 1', 1\)/);
        assert.match(result.sql, /\('Mock Name 3', 1\)/);
    });

    test('splits large generation into safe batches', () => {
        const result = generateMockInsertSql(
            { provider: 'mssql' },
            'dbo.Users',
            [{ columnName: 'Name', dataType: 'varchar', isNullable: false, isIdentity: false }],
            { rowCount: 1200, includeNullableValues: false }
        );
        assert.strictEqual(result.statements.length, 3);
        assert.strictEqual((result.sql.match(/INSERT INTO/g) ?? []).length, 3);
    });

    test('supports already quoted identifiers containing dots', () => {
        const result = generateMockInsertSql(
            { provider: 'mssql' },
            '[dbo].[Order.Detail]',
            [{ columnName: 'Name', dataType: 'varchar', isNullable: false, isIdentity: false }],
            { rowCount: 1 }
        );
        assert.match(result.sql, /INSERT INTO \\[dbo\\]\\.\\[Order\\.Detail\\]/);
    });

    test('quotes identifiers according to provider', () => {
        const columns = [
            { columnName: 'Display"Name', dataType: 'text', isNullable: false, isIdentity: false }
        ];
        const result = generateMockInsertSql(
            { provider: 'postgres' },
            'public.users',
            columns,
            { rowCount: 1 }
        );
        assert.match(result.sql, /"public"\."users"/);
        assert.match(result.sql, /"Display""Name"/);
    });

    test('rejects unsafe row counts and empty insertable schema', () => {
        assert.throws(
            () => generateMockInsertSql({ provider: 'sqlite' }, 'users', schema, { rowCount: 0 }),
            /1–10.000/
        );
        assert.throws(
            () => generateMockInsertSql({ provider: 'sqlite' }, 'users', schema, { rowCount: 1.5 }),
            /1–10.000/
        );
        assert.throws(
            () => generateMockInsertSql(
                { provider: 'mysql' },
                'users',
                [{ columnName: 'id', dataType: 'int', isNullable: false, isIdentity: true }],
                { rowCount: 1 }
            ),
            /không có cột phù hợp/
        );
    });
});
