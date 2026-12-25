
import type { QueryResultSet } from '../../sqlService';

import type {
    QueryEditorSessionState
} from './types';

/**
 * Quản lý trạng thái của một phiên Query Editor.
 *
 * Trách nhiệm:
 * - Lưu câu SQL gần nhất đã thực thi thành công.
 * - Quản lý danh sách Result Sets hiện tại.
 * - Quản lý trang thực thi gần nhất.
 * - Theo dõi generation để chống race condition.
 *
 * Không thực hiện SQL, CRUD hoặc thao tác Webview.
 */
export class QueryEditorSession {
    private lastExecutedQuery?: string;

    private currentResultSets: QueryResultSet[] = [];

    private lastExecutedPage = 1;

    private queryGeneration = 0;

    /**
     * Bắt đầu một lần thực thi SQL mới.
     *
     * Tăng generation và xóa kết quả cũ ngay lập tức,
     * tránh Export nhầm dữ liệu của truy vấn trước.
     */
    beginExecution(page = 1): number {
        this.queryGeneration++;

        this.lastExecutedQuery = undefined;
        this.currentResultSets = [];
        this.lastExecutedPage = this.normalizePage(page);

        return this.queryGeneration;
    }

    /**
     * Kiểm tra generation có còn là phiên hiện tại không.
     */
    isCurrent(generation: number): boolean {
        return generation === this.queryGeneration;
    }

    /**
     * Hoàn tất một lần thực thi SQL.
     *
     * Nếu generation đã thay đổi, bỏ qua kết quả cũ.
     */
    completeExecution(
        generation: number,
        query: string,
        resultSets: QueryResultSet[],
        page = 1
    ): boolean {
        if (!this.isCurrent(generation)) {
            return false;
        }

        this.currentResultSets = Array.isArray(resultSets)
            ? resultSets
            : [];

        this.lastExecutedQuery = this.currentResultSets.length > 0
            ? query
            : undefined;

        this.lastExecutedPage = this.normalizePage(page);

        return true;
    }

    /**
     * Cập nhật Result Sets sau khi Save hoặc Refresh.
     *
     * Không thay đổi câu SQL và generation.
     */
    replaceResultSets(
        generation: number,
        resultSets: QueryResultSet[]
    ): boolean {
        if (!this.isCurrent(generation)) {
            return false;
        }

        this.currentResultSets = Array.isArray(resultSets)
            ? resultSets
            : [];

        return true;
    }

    /**
     * Cập nhật một Result Set cụ thể.
     */
    replaceResultSet(
        generation: number,
        index: number,
        resultSet: QueryResultSet
    ): boolean {
        if (!this.isCurrent(generation)) {
            return false;
        }

        if (
            !Number.isInteger(index) ||
            index < 0 ||
            index >= this.currentResultSets.length
        ) {
            return false;
        }

        const nextResultSets = this.currentResultSets.slice();

        nextResultSets[index] = resultSet;

        this.currentResultSets = nextResultSets;

        return true;
    }

    /**
     * Xóa trạng thái nếu generation vẫn còn hợp lệ.
     */
    clearIfCurrent(generation: number): boolean {
        if (!this.isCurrent(generation)) {
            return false;
        }

        this.lastExecutedQuery = undefined;
        this.currentResultSets = [];
        this.lastExecutedPage = 1;

        return true;
    }

    /**
     * Lấy câu SQL gần nhất đã thực thi thành công.
     */
    getLastExecutedQuery(): string | undefined {
        return this.lastExecutedQuery;
    }

    /**
     * Lấy danh sách Result Sets.
     *
     * Trả về bản sao mảng để tránh thay đổi trực tiếp
     * danh sách nội bộ của Session.
     */
    getResultSets(): QueryResultSet[] {
        return this.currentResultSets.slice();
    }

    /**
     * Lấy một Result Set theo index.
     */
    getResultSet(index: number): QueryResultSet | undefined {
        if (
            !Number.isInteger(index) ||
            index < 0 ||
            index >= this.currentResultSets.length
        ) {
            return undefined;
        }

        return this.currentResultSets[index];
    }

    /**
     * Lấy trang thực thi gần nhất.
     */
    getLastExecutedPage(): number {
        return this.lastExecutedPage;
    }

    /**
     * Lấy generation hiện tại.
     */
    getGeneration(): number {
        return this.queryGeneration;
    }

    /**
     * Lấy snapshot trạng thái Session.
     */
    getState(): QueryEditorSessionState {
        return {
            lastExecutedQuery: this.lastExecutedQuery,
            currentResultSets: this.currentResultSets.slice(),
            lastExecutedPage: this.lastExecutedPage,
            queryGeneration: this.queryGeneration
        };
    }

    private normalizePage(page: number): number {
        if (!Number.isFinite(page) || page < 1) {
            return 1;
        }

        return Math.floor(page);
    }
}
