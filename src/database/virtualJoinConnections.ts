import type { NamedSqlConfig } from './types';
import { loadConfigsFromFile } from './configService';
import { getConnectionKey, withDatabase } from './connectionPool';

/** Resolve a configured target connection. Legacy joins keep using the source connection. */
export async function resolveVirtualJoinTargetConfig(sourceConfig: NamedSqlConfig, targetConnection?: string, database?: string): Promise<NamedSqlConfig> {
    let targetConfig = sourceConfig;
    if (targetConnection) {
        const sourceKey = getConnectionKey(sourceConfig);
        if (targetConnection !== sourceKey && targetConnection !== sourceConfig.name) {
            const match = loadConfigsFromFile().find(config => getConnectionKey(config) === targetConnection || config.name === targetConnection);
            if (!match) throw new Error('Không tìm thấy Target Connection của Virtual Join. Hãy kiểm tra sql-table-reader.connections.');
            targetConfig = match;
        }
    }
    return withDatabase(targetConfig, database || targetConfig.database || '');
}
