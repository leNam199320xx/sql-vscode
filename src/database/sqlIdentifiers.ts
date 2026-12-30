/**
 * Chuẩn hóa tên bảng SQL Server.
 *
 * Hỗ trợ:
 * - dbo.Users
 * - [dbo].[Users]
 * - [dbo].[Order.Detail]
 * - [sales].[Order.Detail]
 * - Ký tự ] được escape bằng ]]
 */
export function quoteTableName(tableName: string): string {
    const input = tableName?.trim();

    if (!input) {
        throw new Error('Tên bảng không được để trống.');
    }

    const parts: string[] = [];
    let current = '';
    let bracketed = false;
    let segmentWasBracketed = false;
    let closedBracket = false;

    for (let i = 0; i < input.length; i++) {
        const char = input[i];

        if (bracketed) {
            if (char === ']') {
                if (input[i + 1] === ']') {
                    current += ']';
                    i++;
                } else {
                    bracketed = false;
                    closedBracket = true;
                }
            } else {
                current += char;
            }
            continue;
        }

        if (char === '[') {
            if (current.trim() || segmentWasBracketed || closedBracket) {
                throw new Error(`Tên bảng không hợp lệ: "${tableName}".`);
            }

            bracketed = true;
            segmentWasBracketed = true;
            continue;
        }

        if (char === '.') {
            const part = current.trim();

            if (!part) {
                throw new Error(`Tên bảng không hợp lệ: "${tableName}".`);
            }

            parts.push(part);
            current = '';
            segmentWasBracketed = false;
            closedBracket = false;
            continue;
        }

        if (closedBracket && !/\\s/.test(char)) {
            throw new Error(`Tên bảng không hợp lệ: "${tableName}".`);
        }

        if (char === ']') {
            throw new Error(`Tên bảng không hợp lệ: "${tableName}".`);
        }

        current += char;
    }

    if (bracketed) {
        throw new Error(`Tên bảng chưa đóng dấu ]: "${tableName}".`);
    }

    const lastPart = current.trim();

    if (!lastPart) {
        throw new Error(`Tên bảng không hợp lệ: "${tableName}".`);
    }

    parts.push(lastPart);

    if (parts.length > 3) {
        throw new Error('Tên bảng không được vượt quá 3 phần.');
    }

    return parts
        .map(part => `[${part.replace(/]/g, ']]')}]`)
        .join('.');
}
