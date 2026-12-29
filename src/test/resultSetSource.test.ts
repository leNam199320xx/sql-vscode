import * as assert from 'assert';

import {
    extractEditableTableSource
} from '../database/resultSetSource';

suite('extractEditableTableSource', () => {
    test('giữ bảng nguồn với WHERE', () => {
        assert.strictEqual(
            extractEditableTableSource(
                `SELECT Id, Status
                 FROM dbo.Orders
                 WHERE Status = 'A' AND IsDeleted = 0`
            ),
            'dbo.Orders'
        );
    });

    test('hỗ trợ tên database, schema và bảng', () => {
        assert.strictEqual(
            extractEditableTableSource(
                `SELECT *
                 FROM [SalesDB].[dbo].[Orders]
                 WHERE Id > 10`
            ),
            '[SalesDB].[dbo].[Orders]'
        );
    });

    test('không nhận diện JOIN nằm trong subquery như JOIN ngoài cùng', () => {
        assert.strictEqual(
            extractEditableTableSource(
                `SELECT Id
                 FROM dbo.Orders
                 WHERE CustomerId IN (
                     SELECT CustomerId
                     FROM dbo.Customers
                     JOIN dbo.Segments ON Segments.Id = Customers.SegmentId
                 )`
            ),
            'dbo.Orders'
        );
    });

    test('vẫn từ chối JOIN ngoài cùng', () => {
        assert.strictEqual(
            extractEditableTableSource(
                `SELECT Orders.Id
                 FROM dbo.Orders
                 JOIN dbo.Customers ON Customers.Id = Orders.CustomerId`
            ),
            undefined
        );
    });
});
