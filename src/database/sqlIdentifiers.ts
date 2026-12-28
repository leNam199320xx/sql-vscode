/**
 * Chuẩn hóa tên bảng SQL Server.
 *
 * Mỗi phần của tên được bao bằng dấu ngoặc vuông, và ký tự `[` `]`
 * trong tên bị loại bỏ để tránh thoát khỏi định danh.
 *
 * Ví dụ:
 * dbo.Users -> [dbo].[Users]
 */
export function quoteTableName(tableName: string): string {
    return tableName
        .split('.')
        .map(part => `[${part.replace(/[\[\]]/g, '')}]`)
        .join('.');
}
