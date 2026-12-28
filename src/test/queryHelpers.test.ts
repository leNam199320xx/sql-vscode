import * as assert from 'assert';
import { splitGoBatches } from '../database/query/queryHelpers';

suite('splitGoBatches', () => {
	test('SQL không có GO là một batch', () => {
		assert.deepStrictEqual(
			splitGoBatches('SELECT 1;\nSELECT 2'),
			[{ sql: 'SELECT 1;\nSELECT 2', repeat: 1 }]
		);
	});

	test('tách batch khi gặp dòng GO', () => {
		const batches = splitGoBatches('CREATE VIEW v AS SELECT 1\nGO\nSELECT * FROM v');
		assert.deepStrictEqual(batches, [
			{ sql: 'CREATE VIEW v AS SELECT 1', repeat: 1 },
			{ sql: 'SELECT * FROM v', repeat: 1 }
		]);
	});

	test('GO n lặp batch n lần', () => {
		const batches = splitGoBatches('INSERT INTO t VALUES (1)\nGO 3');
		assert.deepStrictEqual(batches, [
			{ sql: 'INSERT INTO t VALUES (1)', repeat: 3 }
		]);
	});

	test('không nhận GO nằm trong dòng có nội dung khác', () => {
		const batches = splitGoBatches('SELECT x FROM go_table\nWHERE GO = 1');
		assert.strictEqual(batches.length, 1);
	});

	test('bỏ batch rỗng và xử lý xuống dòng kiểu Windows', () => {
		const batches = splitGoBatches('GO\r\nSELECT 1\r\nGO\r\n\r\nGO');
		assert.deepStrictEqual(batches, [{ sql: 'SELECT 1', repeat: 1 }]);
	});
});
