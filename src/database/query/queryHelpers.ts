
/**
 * Các helper dùng chung cho Query Service.
 *
 * Chỉ chứa các hàm chuẩn hóa và nhận diện query.
 * Không thực thi SQL và không phụ thuộc connection pool.
 */

/**
 * Chuẩn hóa câu SQL hiện tại.
 *
 * Giữ nguyên cách xử lý GO của phiên bản cũ.
 */
export function normalizeQuery(rawQuery: string): string {
    return rawQuery
        .replace(/^\s*GO\s*$/gim, ';')
        .trim()
        .replace(/;+$/, '');
}

/**
 * Lấy tên cột từ metadata của một SQL recordset.
 *
 * Hỗ trợ cả recordset có dữ liệu và recordset rỗng.
 */
export function getRecordsetColumns(recordset: any): string[] {
    const metadata = recordset?.columns;

    if (metadata && typeof metadata === 'object') {
        return Object.entries(metadata)
            .sort((a, b) => {
                const indexA = (a[1] as any)?.index ?? 0;
                const indexB = (b[1] as any)?.index ?? 0;

                return indexA - indexB;
            })
            .map(([name]) => name);
    }

    if (Array.isArray(recordset) && recordset.length > 0) {
        return Object.keys(recordset[0]);
    }

    return [];
}

/**
 * Kiểm tra câu query có thuộc trường hợp tự động phân trang
 * hiện tại hay không.
 */
export function shouldAutoPaginate(cleanedQuery: string): boolean {
    const noCommentSql = cleanedQuery
        .replace(/\/\*[\s\S]*?\*\//g, ' ')
        .replace(/--[^\r\n]*/g, ' ')
        .trim();

    const isSingleSelect =
        /^SELECT\b/i.test(noCommentSql) &&
        !noCommentSql.includes(';');

    const hasTopOrOffset =
        /\b(TOP|OFFSET)\b/i.test(noCommentSql);

    return isSingleSelect && !hasTopOrOffset;
}
