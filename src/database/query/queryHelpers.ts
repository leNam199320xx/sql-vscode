
/**
 * Các helper dùng chung cho Query Service.
 *
 * Chỉ chứa các hàm chuẩn hóa và nhận diện query.
 * Không thực thi SQL và không phụ thuộc connection pool.
 */

/**
 * Một batch SQL Server được tách bởi dòng `GO` (hoặc `GO n`).
 * `repeat` là số lần chạy batch, lấy từ `GO n`.
 */
export interface SqlBatch {
    sql: string;
    repeat: number;
}

/**
 * Điều khiển truy vấn đang chạy. `onRequest` được gọi với mỗi request
 * SQL để bên ngoài có thể gọi `cancel()` khi người dùng bấm Hủy.
 */
export interface QueryControl {
    onRequest?: (request: { cancel(): void }) => void;
}

const GO_LINE_PATTERN = /^\s*GO(?:\s+(\d+))?\s*$/i;

/**
 * Tách SQL thành các batch theo dòng `GO`.
 *
 * Chỉ nhận dạng `GO` đứng riêng trên một dòng. Batch rỗng bị bỏ qua.
 * Không kiểm tra `GO` nằm trong chuỗi hoặc comment nhiều dòng.
 */
export function splitGoBatches(rawQuery: string): SqlBatch[] {
    const batches: SqlBatch[] = [];
    let current: string[] = [];

    const flush = (repeat: number) => {
        const sql = current.join('\n').trim();
        if (sql.length > 0) {
            batches.push({ sql, repeat });
        }
        current = [];
    };

    for (const line of rawQuery.split(/\r?\n/)) {
        const match = GO_LINE_PATTERN.exec(line);

        if (match) {
            const repeat = match[1] ? Math.max(1, Number(match[1])) : 1;
            flush(repeat);
        } else {
            current.push(line);
        }
    }

    flush(1);

    return batches;
}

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
