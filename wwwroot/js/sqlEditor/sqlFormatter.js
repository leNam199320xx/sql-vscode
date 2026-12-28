/**
 * SQL Formatter (wrapper quanh thư viện sql-formatter).
 *
 * Phụ thuộc:
 * - js/vendor/sql-formatter.min.js (biến toàn cục `sqlFormatter`)
 *
 * Hàm public:
 * - formatSqlText(sql)
 *
 * Nếu SQL không parse được, trả về nguyên văn để không làm mất nội dung.
 */
const SQL_FORMAT_OPTIONS = {
    language: 'transactsql',
    keywordCase: 'upper'
};

function formatSqlText(sql) {
    const source = String(sql || '');

    if (typeof sqlFormatter === 'undefined') {
        console.error('Thư viện sql-formatter chưa được nạp.');
        return source;
    }

    try {
        return sqlFormatter.format(source, SQL_FORMAT_OPTIONS);
    } catch (error) {
        console.warn('Không thể format SQL:', error && error.message);
        return source;
    }
}
