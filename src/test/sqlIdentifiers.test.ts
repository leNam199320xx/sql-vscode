import * as assert from 'assert';
import { quoteTableName } from '../database/sqlIdentifiers';

suite('quoteTableName', () => {
	test('bao từng phần của tên bằng dấu ngoặc vuông', () => {
		assert.strictEqual(quoteTableName('dbo.Users'), '[dbo].[Users]');
	});

	test('tên không có schema', () => {
		assert.strictEqual(quoteTableName('Users'), '[Users]');
	});

	test('loại bỏ dấu ngoặc vuông nằm trong tên', () => {
		assert.strictEqual(quoteTableName('dbo.Us]ers[x'), '[dbo].[Usersx]');
	});

	test('không để tên thoát khỏi định danh bằng chuỗi injection', () => {
		const result = quoteTableName('dbo.x]; DROP TABLE y; --');
		assert.strictEqual(result, '[dbo].[x; DROP TABLE y; --]');
	});

	test('giữ khoảng trắng và ký tự đặc biệt trong tên', () => {
		assert.strictEqual(quoteTableName('my schema.Order Items'), '[my schema].[Order Items]');
	});
});
