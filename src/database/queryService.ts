
/**
 * Public Query Service Facade.
 *
 * Giữ nguyên import path cũ để đảm bảo tương thích
 * với các module đang sử dụng Query Service.
 */

export {
    executeCustomSql
} from './query/queryExecution';

export {
    executeCustomSqlWithResultSets
} from './query/multiResultExecution';

export {
    streamFullTableData,
    streamFullCustomQueryData
} from './query/exportQueryService';
