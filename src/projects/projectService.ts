import * as vscode from 'vscode';
import * as fs from 'fs/promises';
import * as path from 'path';
import { deflateRawSync, inflateRawSync } from 'zlib';
import { randomUUID } from 'crypto';
import { GroupMember, getGroups, createGroup, addMember, removeMember, renameGroup } from '../database/tableGroups.js';
import type { NamedSqlConfig } from '../database/types.js';

export interface ProjectConnectionRef {
    id: string;
    connectionKey: string;
    name: string;
}

export interface ProjectTableResource {
    id: string;
    connectionKey: string;
    connectionName: string;
    table: string;
    objectType: 'table' | 'view' | 'procedure';
    metadata?: {
        status: 'ok' | 'missing-connection' | 'missing-object' | 'error';
        syncedAt: string;
        message?: string;
        columns?: Array<{ columnName: string; dataType: string; isNullable: boolean; isIdentity: boolean; isComputed?: boolean; hasDefault?: boolean; isRowVersion?: boolean; maxLength?: number | null }>;
        primaryKeys?: string[];
        foreignKeys?: Array<{ name: string; columns: string[]; referencedSchema?: string; referencedTable?: string; referencedColumns?: string[] }>;
        indexes?: Array<{ name: string; columns: string[]; isUnique: boolean; isPrimary?: boolean }>;
    };
}

export interface ProjectSqlResource {
    id: string;
    displayName: string;
    path: string;
    mode: 'copy' | 'link';
    connectionKey?: string;
    schema?: string;
}

export interface ProjectResourceDocumentation {
    description?: string;
    notes?: string;
    tags?: string[];
    updatedAt: string;
}

export interface ProjectDocumentation {
    overview?: string;
    resources: Record<string, ProjectResourceDocumentation>;
}

export interface ProjectManifest {
    version: 1;
    id: string;
    name: string;
    createdAt: string;
    updatedAt: string;
    connections: ProjectConnectionRef[];
    defaultConnectionKey?: string;
    defaultSchema?: string;
    tables: ProjectTableResource[];
    sqlFiles: ProjectSqlResource[];
    legacyGroups: string[];
    documentation?: ProjectDocumentation;
}

export interface RegisteredProject {
    id: string;
    name: string;
    manifestPath: string;
}

const MANIFEST_FILE = 'project.json';
const REGISTRY_KEY = 'sql-table-reader.projects.v1';
const ACTIVE_KEY = 'sql-table-reader.activeProject.v1';

let extensionContext: vscode.ExtensionContext | undefined;

export function initializeProjects(context: vscode.ExtensionContext): void {
    extensionContext = context;
}

function requireContext(): vscode.ExtensionContext {
    if (!extensionContext) {
        throw new Error('Project Management chưa được khởi tạo.');
    }
    return extensionContext;
}

export function getProjectManifestPath(folder: string): string {
    return path.join(folder, MANIFEST_FILE);
}

export async function readProjectManifest(folderOrManifest: string): Promise<ProjectManifest> {
    const manifestPath = folderOrManifest.toLowerCase().endsWith('.json')
        ? folderOrManifest
        : getProjectManifestPath(folderOrManifest);
    const parsed = JSON.parse(await fs.readFile(manifestPath, 'utf8')) as ProjectManifest;
    if (parsed.version !== 1 || !parsed.id || !parsed.name ||
        !Array.isArray(parsed.connections) || !Array.isArray(parsed.tables) ||
        !Array.isArray(parsed.sqlFiles) || !Array.isArray(parsed.legacyGroups)) {
        throw new Error('project.json không đúng định dạng hoặc không được hỗ trợ.');
    }
    parsed.documentation ??= { resources: {} };
    parsed.documentation.resources ??= {};
    return parsed;
}

async function writeManifest(manifestPath: string, manifest: ProjectManifest): Promise<void> {
    manifest.updatedAt = new Date().toISOString();
    await fs.mkdir(path.dirname(manifestPath), { recursive: true });
    const temporaryPath = `${manifestPath}.tmp`;
    await fs.writeFile(temporaryPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
    await fs.rename(temporaryPath, manifestPath);
}

function getRegistry(): RegisteredProject[] {
    return requireContext().globalState.get<RegisteredProject[]>(REGISTRY_KEY, []);
}

async function registerProject(manifestPath: string, manifest: ProjectManifest): Promise<void> {
    const registry = getRegistry().filter(item => item.id !== manifest.id);
    registry.unshift({ id: manifest.id, name: manifest.name, manifestPath });
    await requireContext().globalState.update(REGISTRY_KEY, registry.slice(0, 30));
    await requireContext().workspaceState.update(ACTIVE_KEY, manifestPath);
}

export function getRecentProjects(): RegisteredProject[] {
    return getRegistry();
}

export async function getActiveProjectPath(): Promise<string | undefined> {
    return requireContext().workspaceState.get<string>(ACTIVE_KEY);
}

export async function getActiveProject(): Promise<{ manifestPath: string; manifest: ProjectManifest } | undefined> {
    const manifestPath = await getActiveProjectPath();
    if (!manifestPath) return undefined;
    try {
        return { manifestPath, manifest: await readProjectManifest(manifestPath) };
    } catch {
        return undefined;
    }
}

export async function createProject(parentFolder: string, name: string): Promise<string> {
    const safeName = name.trim().replace(/[<>:"/\\|?*]/g, '-').replace(/[. ]+$/g, '');
    if (!safeName) throw new Error('Tên Project không hợp lệ.');
    const folder = path.join(parentFolder, safeName);
    try {
        await fs.access(folder);
        throw new Error(`Thư mục "${safeName}" đã tồn tại.`);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    await fs.mkdir(path.join(folder, 'resources', 'sql'), { recursive: true });
    await fs.mkdir(path.join(folder, 'etl'), { recursive: true });
    await fs.mkdir(path.join(folder, 'schedules'), { recursive: true });
    await fs.mkdir(path.join(folder, 'docs'), { recursive: true });
    const now = new Date().toISOString();
    const manifest: ProjectManifest = {
        version: 1,
        id: randomUUID(),
        name: safeName,
        createdAt: now,
        updatedAt: now,
        connections: [],
        tables: [],
        sqlFiles: [],
        legacyGroups: []
    };
    const manifestPath = getProjectManifestPath(folder);
    await writeManifest(manifestPath, manifest);
    await registerProject(manifestPath, manifest);
    return manifestPath;
}

export async function openProject(folder: string): Promise<string> {
    const manifestPath = getProjectManifestPath(folder);
    const manifest = await readProjectManifest(manifestPath);
    await registerProject(manifestPath, manifest);
    return manifestPath;
}

export async function activateRecentProject(manifestPath: string): Promise<void> {
    const manifest = await readProjectManifest(manifestPath);
    await registerProject(manifestPath, manifest);
}

export async function closeActiveProject(): Promise<void> {
    await requireContext().workspaceState.update(ACTIVE_KEY, undefined);
}

export async function setProjectDefaultConnection(config: NamedSqlConfig): Promise<void> {
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    const { getConnectionKey } = await import('../database/connectionPool.js');
    const connectionKey = getConnectionKey(config);
    if (!active.manifest.connections.some(item => item.connectionKey === connectionKey)) {
        active.manifest.connections.push({ id: randomUUID(), connectionKey, name: config.name || config.database || config.server || 'Database' });
    }
    active.manifest.defaultConnectionKey = connectionKey;
    await writeManifest(active.manifestPath, active.manifest);
}

/** Add an existing VS Code connection to this Project without copying credentials. */
export async function addProjectConnection(config: NamedSqlConfig): Promise<void> {
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    const { getConnectionKey } = await import('../database/connectionPool.js');
    const connectionKey = getConnectionKey(config);
    const existing = active.manifest.connections.find(item => item.connectionKey === connectionKey);
    if (existing) {
        existing.name = config.name || config.database || config.server || existing.name;
    } else {
        active.manifest.connections.push({
            id: randomUUID(),
            connectionKey,
            name: config.name || config.database || config.server || 'Database'
        });
    }
    await writeManifest(active.manifestPath, active.manifest);
}

/** Replace all Project references to one connection; never changes VS Code settings or credentials. */
export async function replaceProjectConnection(oldKey: string, config: NamedSqlConfig): Promise<void> {
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    const oldRef = active.manifest.connections.find(item => item.connectionKey === oldKey);
    if (!oldRef) throw new Error('Connection không tồn tại trong Project.');
    const { getConnectionKey } = await import('../database/connectionPool.js');
    const newKey = getConnectionKey(config);
    if (oldKey === newKey) {
        oldRef.name = config.name || config.database || config.server || oldRef.name;
        await writeManifest(active.manifestPath, active.manifest);
        return;
    }
    const newName = config.name || config.database || config.server || 'Database';
    for (const table of active.manifest.tables) {
        if (table.connectionKey === oldKey) {
            table.connectionKey = newKey;
            table.connectionName = newName;
            if (table.metadata) {
                table.metadata.status = 'error';
                table.metadata.syncedAt = new Date().toISOString();
                table.metadata.message = 'Connection đã được thay thế. Cần đồng bộ lại metadata.';
            }
        }
    }
    for (const script of active.manifest.sqlFiles) {
        if (script.connectionKey === oldKey) script.connectionKey = newKey;
    }
    if (active.manifest.defaultConnectionKey === oldKey) active.manifest.defaultConnectionKey = newKey;
    const replacement = active.manifest.connections.find(item => item.connectionKey === newKey);
    if (replacement) replacement.name = newName;
    else active.manifest.connections.push({ id: randomUUID(), connectionKey: newKey, name: newName });
    active.manifest.connections = active.manifest.connections.filter(item => item.connectionKey !== oldKey);
    await writeManifest(active.manifestPath, active.manifest);
}

/** Remove a connection only when no resource or default setting still references it. */
export async function removeProjectConnection(connectionKey: string): Promise<void> {
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    if (active.manifest.defaultConnectionKey === connectionKey ||
        active.manifest.tables.some(item => item.connectionKey === connectionKey) ||
        active.manifest.sqlFiles.some(item => item.connectionKey === connectionKey)) {
        throw new Error('Connection đang được Table, SQL Script hoặc cấu hình mặc định sử dụng. Hãy thay thế các tham chiếu trước.');
    }
    const before = active.manifest.connections.length;
    active.manifest.connections = active.manifest.connections.filter(item => item.connectionKey !== connectionKey);
    if (active.manifest.connections.length === before) throw new Error('Connection không tồn tại trong Project.');
    await writeManifest(active.manifestPath, active.manifest);
}

export async function setProjectDefaultSchema(schema: string): Promise<void> {
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    const value = schema.trim();
    if (!value || /[\[\]`;\r\n]/.test(value)) throw new Error('Schema không hợp lệ.');
    active.manifest.defaultSchema = value;
    await writeManifest(active.manifestPath, active.manifest);
}

export async function setProjectSqlExecutionOptions(resourceId: string, config: NamedSqlConfig, schema: string): Promise<void> {
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    const resource = active.manifest.sqlFiles.find(item => item.id === resourceId);
    if (!resource) throw new Error('Không tìm thấy SQL Script.');
    const { getConnectionKey } = await import('../database/connectionPool.js');
    const connectionKey = getConnectionKey(config);
    if (!active.manifest.connections.some(item => item.connectionKey === connectionKey)) {
        active.manifest.connections.push({ id: randomUUID(), connectionKey, name: config.name || config.database || config.server || 'Database' });
    }
    const value = schema.trim();
    if (value && /[\[\]`;\r\n]/.test(value)) throw new Error('Schema không hợp lệ.');
    resource.connectionKey = connectionKey;
    resource.schema = value || undefined;
    await writeManifest(active.manifestPath, active.manifest);
}
export async function addTableResource(
    treeItem: { dbConfig?: any; tableName?: string; itemType?: string }
): Promise<void> {
    if (!treeItem.dbConfig || !treeItem.tableName) {
        throw new Error('Không xác định được Table hoặc Database Connection.');
    }
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    const { dbConfig, tableName } = treeItem;
    const { getConnectionKey } = await import('../database/connectionPool.js');
    const connectionKey = getConnectionKey(dbConfig);
    const objectType = treeItem.itemType === 'view' ? 'view'
        : treeItem.itemType === 'procedure' ? 'procedure' : 'table';
    const exists = active.manifest.tables.some(item =>
        item.connectionKey === connectionKey && item.table === tableName && item.objectType === objectType
    );
    if (exists) return;
    if (!active.manifest.connections.some(item => item.connectionKey === connectionKey)) {
        active.manifest.connections.push({
            id: randomUUID(),
            connectionKey,
            name: dbConfig.name || dbConfig.database || dbConfig.server || 'Database'
        });
    }
    active.manifest.tables.push({
        id: randomUUID(),
        connectionKey,
        connectionName: dbConfig.name || dbConfig.database || dbConfig.server || 'Database',
        table: tableName,
        objectType
    });
    await writeManifest(active.manifestPath, active.manifest);
}

export async function addSqlFileResource(filePath: string, copyIntoProject: boolean): Promise<void> {
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    const absolutePath = path.resolve(filePath);
    const existing = active.manifest.sqlFiles.some(item =>
        item.mode === 'link' ? path.resolve(item.path) === absolutePath
            : path.resolve(path.join(path.dirname(active.manifestPath), item.path)) === absolutePath
    );
    if (existing) return;

    let storedPath = absolutePath;
    let mode: 'copy' | 'link' = 'link';
    if (copyIntoProject) {
        const sqlFolder = path.join(path.dirname(active.manifestPath), 'resources', 'sql');
        await fs.mkdir(sqlFolder, { recursive: true });
        const baseName = path.basename(filePath);
        const parsed = path.parse(baseName);
        let target = path.join(sqlFolder, baseName);
        let index = 1;
        while (true) {
            try { await fs.access(target); target = path.join(sqlFolder, `${parsed.name}-${index++}${parsed.ext}`); }
            catch (error) {
                if ((error as NodeJS.ErrnoException).code === 'ENOENT') break;
                throw error;
            }
        }
        await fs.copyFile(absolutePath, target);
        storedPath = path.relative(path.dirname(active.manifestPath), target).split(path.sep).join('/');
        mode = 'copy';
    }
    active.manifest.sqlFiles.push({
        id: randomUUID(),
        displayName: path.basename(filePath),
        path: storedPath,
        mode
    });
    await writeManifest(active.manifestPath, active.manifest);
}

export async function createProjectSqlFile(fileName: string, parentRelativePath = 'resources/sql'): Promise<ProjectSqlResource> {
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    const safeName = path.basename(fileName.trim()).replace(/[<>:"/\\|?*]/g, '-');
    if (!safeName || safeName === '.' || safeName === '..') throw new Error('Tên SQL Script không hợp lệ.');
    const finalName = /\.sql$/i.test(safeName) ? safeName : `${safeName}.sql`;
    const projectRoot = path.dirname(active.manifestPath);
    const sqlRoot = path.resolve(projectRoot, 'resources', 'sql');
    const targetFolder = path.resolve(projectRoot, parentRelativePath);
    if (targetFolder !== sqlRoot && !targetFolder.startsWith(sqlRoot + path.sep)) throw new Error('Thư mục đích không thuộc vùng SQL của Project.');
    await fs.mkdir(targetFolder, { recursive: true });
    const target = path.join(targetFolder, finalName);
    try {
        await fs.access(target);
        throw new Error(`SQL Script "${finalName}" đã tồn tại.`);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    await fs.writeFile(target, '-- SQL Script\n\n', { encoding: 'utf8', flag: 'wx' });
    const resource: ProjectSqlResource = {
        id: randomUUID(),
        displayName: finalName,
        path: path.relative(projectRoot, target).split(path.sep).join('/'),
        mode: 'copy'
    };
    active.manifest.sqlFiles.push(resource);
    await writeManifest(active.manifestPath, active.manifest);
    return resource;
}

export async function createProjectSqlFolder(folderName: string, parentRelativePath = 'resources/sql'): Promise<string> {
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    const safeName = path.basename(folderName.trim()).replace(/[<>:"/\\|?*]/g, '-').replace(/[. ]+$/g, '');
    if (!safeName || safeName === '.' || safeName === '..') throw new Error('Tên thư mục không hợp lệ.');
    const projectRoot = path.resolve(path.dirname(active.manifestPath));
    const parent = path.resolve(projectRoot, parentRelativePath);
    const sqlRoot = path.resolve(projectRoot, 'resources', 'sql');
    if (parent !== sqlRoot && !parent.startsWith(sqlRoot + path.sep)) throw new Error('Thư mục cha không thuộc vùng SQL của Project.');
    const target = path.join(parent, safeName);
    await fs.mkdir(target, { recursive: false });
    return path.relative(projectRoot, target).split(path.sep).join('/');
}


async function syncBusinessGroupSqlPaths(oldPath: string, newPath?: string): Promise<void> {
    const oldNormalized = path.resolve(oldPath);
    const groups = getGroups();
    for (const [groupName, members] of Object.entries(groups)) {
        for (const member of members) {
            if (member.objectType !== 'sqlFile' || path.resolve(member.table) !== oldNormalized) continue;
            await removeMember(groupName, member);
            if (newPath) await addMember(groupName, { ...member, table: path.resolve(newPath) });
        }
    }
}

async function syncBusinessGroupSqlFolderPaths(oldPrefix: string, newPrefix?: string): Promise<void> {
    const oldRoot = path.resolve(oldPrefix);
    const groups = getGroups();
    for (const [groupName, members] of Object.entries(groups)) {
        for (const member of members) {
            if (member.objectType !== 'sqlFile') continue;
            const memberPath = path.resolve(member.table);
            if (memberPath !== oldRoot && !memberPath.startsWith(oldRoot + path.sep)) continue;
            await removeMember(groupName, member);
            if (newPrefix) {
                const suffix = path.relative(oldRoot, memberPath);
                await addMember(groupName, { ...member, table: path.join(newPrefix, suffix) });
            }
        }
    }
}

export async function renameProjectSqlResource(resourceId: string, newName: string): Promise<void> {
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    const resource = active.manifest.sqlFiles.find(item => item.id === resourceId);
    if (!resource) throw new Error('Không tìm thấy SQL Script.');
    if (resource.mode !== 'copy') throw new Error('Không thể đổi tên file đang được liên kết bên ngoài Project.');
    const safeName = path.basename(newName.trim()).replace(/[<>:"/\\|?*]/g, '-');
    if (!safeName || safeName === '.' || safeName === '..') throw new Error('Tên file không hợp lệ.');
    const projectRoot = path.resolve(path.dirname(active.manifestPath));
    const oldPath = path.resolve(projectRoot, resource.path);
    const newPath = path.join(path.dirname(oldPath), safeName);
    if (!oldPath.startsWith(path.resolve(projectRoot, 'resources', 'sql') + path.sep)) throw new Error('Chỉ được đổi tên file nằm trong resources/sql.');
    if (oldPath === newPath) return;
    await fs.access(oldPath);
    try { await fs.access(newPath); throw new Error('Tên file đã tồn tại.'); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    await fs.rename(oldPath, newPath);
    await syncBusinessGroupSqlPaths(oldPath, newPath);
    resource.path = path.relative(projectRoot, newPath).split(path.sep).join('/');
    resource.displayName = path.basename(newPath);
    await writeManifest(active.manifestPath, active.manifest);
}

export async function moveProjectSqlResource(resourceId: string, destinationRelativePath: string): Promise<void> {
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    const resource = active.manifest.sqlFiles.find(item => item.id === resourceId);
    if (!resource) throw new Error('Không tìm thấy SQL Script.');
    if (resource.mode !== 'copy') throw new Error('Chỉ có thể di chuyển file copy thuộc Project.');
    const projectRoot = path.resolve(path.dirname(active.manifestPath));
    const sqlRoot = path.resolve(projectRoot, 'resources', 'sql');
    const source = path.resolve(projectRoot, resource.path);
    const destination = path.resolve(projectRoot, destinationRelativePath);
    if (!source.startsWith(sqlRoot + path.sep) || (destination !== sqlRoot && !destination.startsWith(sqlRoot + path.sep))) throw new Error('Đường dẫn phải nằm trong resources/sql.');
    const target = path.join(destination, path.basename(source));
    if (target === source) return;
    await fs.mkdir(destination, { recursive: true });
    try { await fs.access(target); throw new Error('File đích đã tồn tại.'); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    await fs.rename(source, target);
    await syncBusinessGroupSqlPaths(source, target);
    resource.path = path.relative(projectRoot, target).split(path.sep).join('/');
    await writeManifest(active.manifestPath, active.manifest);
}

export async function renameProjectSqlFolder(folderRelativePath: string, newName: string): Promise<void> {
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    const projectRoot = path.resolve(path.dirname(active.manifestPath));
    const sqlRoot = path.resolve(projectRoot, 'resources', 'sql');
    const source = path.resolve(projectRoot, folderRelativePath);
    const safeName = path.basename(newName.trim()).replace(/[<>:"/\\|?*]/g, '-').replace(/[. ]+$/g, '');
    if (!safeName || safeName === '.' || safeName === '..') throw new Error('Tên thư mục không hợp lệ.');
    if (source === sqlRoot || !source.startsWith(sqlRoot + path.sep)) throw new Error('Không thể đổi tên thư mục SQL gốc.');
    const target = path.join(path.dirname(source), safeName);
    try { await fs.access(target); throw new Error('Tên thư mục đã tồn tại.'); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    await fs.rename(source, target);
    await syncBusinessGroupSqlFolderPaths(source, target);
    const oldPrefix = path.relative(projectRoot, source).split(path.sep).join('/') + '/';
    const newPrefix = path.relative(projectRoot, target).split(path.sep).join('/') + '/';
    for (const resource of active.manifest.sqlFiles) if (resource.mode === 'copy' && resource.path.startsWith(oldPrefix)) resource.path = newPrefix + resource.path.slice(oldPrefix.length);
    await writeManifest(active.manifestPath, active.manifest);
}

export async function moveProjectSqlFolder(folderRelativePath: string, destinationRelativePath: string): Promise<void> {
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    const projectRoot = path.resolve(path.dirname(active.manifestPath));
    const sqlRoot = path.resolve(projectRoot, 'resources', 'sql');
    const source = path.resolve(projectRoot, folderRelativePath);
    const destination = path.resolve(projectRoot, destinationRelativePath);
    if (source === sqlRoot || !source.startsWith(sqlRoot + path.sep) || (destination !== sqlRoot && !destination.startsWith(sqlRoot + path.sep))) throw new Error('Đường dẫn phải nằm trong resources/sql.');
    if (destination === source || destination.startsWith(source + path.sep)) throw new Error('Không thể di chuyển thư mục vào chính nó hoặc thư mục con.');
    const target = path.join(destination, path.basename(source));
    try { await fs.access(target); throw new Error('Thư mục đích đã tồn tại.'); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    await fs.mkdir(destination, { recursive: true });
    await fs.rename(source, target);
    await syncBusinessGroupSqlFolderPaths(source, target);
    const oldPrefix = path.relative(projectRoot, source).split(path.sep).join('/') + '/';
    const newPrefix = path.relative(projectRoot, target).split(path.sep).join('/') + '/';
    for (const resource of active.manifest.sqlFiles) if (resource.mode === 'copy' && resource.path.startsWith(oldPrefix)) resource.path = newPrefix + resource.path.slice(oldPrefix.length);
    await writeManifest(active.manifestPath, active.manifest);
}

export async function removeProjectSqlFolder(folderRelativePath: string): Promise<number> {
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    const projectRoot = path.resolve(path.dirname(active.manifestPath));
    const sqlRoot = path.resolve(projectRoot, 'resources', 'sql');
    const target = path.resolve(projectRoot, folderRelativePath);
    if (target === sqlRoot || !target.startsWith(sqlRoot + path.sep)) throw new Error('Không thể xóa thư mục SQL gốc hoặc thư mục ngoài Project.');
    const relativePrefix = path.relative(projectRoot, target).split(path.sep).join('/') + '/';
    const removed = active.manifest.sqlFiles.filter(item => item.mode === 'copy' && item.path.startsWith(relativePrefix));
    await fs.rm(target, { recursive: true, force: false });
    await syncBusinessGroupSqlFolderPaths(target);
    active.manifest.sqlFiles = active.manifest.sqlFiles.filter(item => !removed.some(entry => entry.id === item.id));
    await writeManifest(active.manifestPath, active.manifest);
    return removed.length;
}

export async function addLegacyGroupToProject(groupName: string): Promise<void> {
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    if (!Object.hasOwn(getGroups(), groupName)) throw new Error('Nhóm nghiệp vụ không còn tồn tại.');
    if (!active.manifest.legacyGroups.includes(groupName)) {
        active.manifest.legacyGroups.push(groupName);
        await writeManifest(active.manifestPath, active.manifest);
    }
}

export function resolveSqlResourcePath(manifestPath: string, resource: ProjectSqlResource): string {
    return resource.mode === 'copy'
        ? path.resolve(path.dirname(manifestPath), resource.path)
        : resource.path;
}


/** Create a group through the existing global Business Groups store and link it to this Project. */
export async function createProjectBusinessGroup(groupName: string): Promise<void> {
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    const name = groupName.trim();
    if (!name) throw new Error('Tên nhóm không được để trống.');
    const groups = getGroups();
    if (!Object.hasOwn(groups, name)) {
        const created = await createGroup(name);
        if (!created) throw new Error('Không thể tạo nhóm nghiệp vụ.');
    }
    if (!active.manifest.legacyGroups.includes(name)) {
        active.manifest.legacyGroups.push(name);
        await writeManifest(active.manifestPath, active.manifest);
    }
}

/** Add a Project Table or SQL Script to a shared legacy Business Group. */
export async function addProjectResourceToBusinessGroup(
    groupName: string,
    resourceType: 'table' | 'sqlFile',
    resourceId: string
): Promise<boolean> {
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    if (!Object.hasOwn(getGroups(), groupName)) throw new Error('Nhóm nghiệp vụ không còn tồn tại.');
    let member: GroupMember;
    if (resourceType === 'table') {
        const resource = active.manifest.tables.find(item => item.id === resourceId);
        if (!resource) throw new Error('Không tìm thấy Table trong Project.');
        member = {
            connectionKey: resource.connectionKey,
            connectionName: resource.connectionName,
            table: resource.table,
            objectType: resource.objectType
        };
    } else {
        const resource = active.manifest.sqlFiles.find(item => item.id === resourceId);
        if (!resource) throw new Error('Không tìm thấy SQL Script trong Project.');
        member = {
            connectionKey: '__sql_files__',
            connectionName: 'Project SQL Scripts',
            table: resolveSqlResourcePath(active.manifestPath, resource),
            objectType: 'sqlFile'
        };
    }
    const added = await addMember(groupName, member);
    if (!active.manifest.legacyGroups.includes(groupName)) {
        active.manifest.legacyGroups.push(groupName);
        await writeManifest(active.manifestPath, active.manifest);
    }
    return added;
}

/** Update the Project-level business overview. */
export async function setProjectDocumentationOverview(overview: string): Promise<void> {
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    active.manifest.documentation ??= { resources: {} };
    active.manifest.documentation.overview = overview.trim() || undefined;
    await writeManifest(active.manifestPath, active.manifest);
}

/** Store business documentation against a stable Project resource ID. */
export async function setProjectResourceDocumentation(
    resourceId: string,
    documentation: { description?: string; notes?: string; tags?: string[] }
): Promise<void> {
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    const exists = active.manifest.tables.some(item => item.id === resourceId)
        || active.manifest.sqlFiles.some(item => item.id === resourceId);
    if (!exists) throw new Error('Không tìm thấy Resource trong Project.');
    active.manifest.documentation ??= { resources: {} };
    const description = documentation.description?.trim();
    const notes = documentation.notes?.trim();
    const tags = [...new Set((documentation.tags ?? []).map(tag => tag.trim()).filter(Boolean))];
    if (!description && !notes && !tags.length) {
        delete active.manifest.documentation.resources[resourceId];
    } else {
        active.manifest.documentation.resources[resourceId] = {
            description: description || undefined,
            notes: notes || undefined,
            tags,
            updatedAt: new Date().toISOString()
        };
    }
    await writeManifest(active.manifestPath, active.manifest);
}

/** Read documentation by stable resource ID. */
export async function getProjectResourceDocumentation(resourceId: string): Promise<ProjectResourceDocumentation | undefined> {
    const active = await getActiveProject();
    return active?.manifest.documentation?.resources?.[resourceId];
}

export function getLegacyGroupMembers(groupName: string): GroupMember[] {
    return getGroups()[groupName] ?? [];
}

/** Rename a shared Business Group and update Project links that reference its old name. */
export async function renameProjectBusinessGroup(oldName: string, newName: string): Promise<void> {
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    const name = newName.trim();
    if (!name) throw new Error('Tên nhóm không được để trống.');
    if (oldName === name) return;
    if (!await renameGroup(oldName, name)) {
        throw new Error('Không thể đổi tên nhóm. Tên mới có thể đã tồn tại.');
    }
    for (const project of getRecentProjects()) {
        try {
            const manifest = await readProjectManifest(project.manifestPath);
            if (!manifest.legacyGroups.includes(oldName)) continue;
            manifest.legacyGroups = manifest.legacyGroups.map(item => item === oldName ? name : item);
            await writeManifest(project.manifestPath, manifest);
        } catch {
            // Ignore unavailable recent Projects; their stale links can be repaired when opened.
        }
    }
}

/** Move a member between shared groups without losing it if the target already contains it. */
export async function moveProjectBusinessGroupMember(
    sourceGroup: string,
    targetGroup: string,
    member: GroupMember
): Promise<void> {
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    const groups = getGroups();
    if (!Object.hasOwn(groups, sourceGroup)) throw new Error('Nhóm nguồn không còn tồn tại.');
    if (!Object.hasOwn(groups, targetGroup)) throw new Error('Nhóm đích không còn tồn tại.');
    if (sourceGroup === targetGroup) return;
    await addMember(targetGroup, member);
    await removeMember(sourceGroup, member);
    if (!active.manifest.legacyGroups.includes(targetGroup)) {
        active.manifest.legacyGroups.push(targetGroup);
        await writeManifest(active.manifestPath, active.manifest);
    }
}


/** Remove a resource reference. Source database objects and linked files are never deleted. */
export async function removeTableResource(resourceId: string): Promise<void> {
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    const before = active.manifest.tables.length;
    active.manifest.tables = active.manifest.tables.filter(item => item.id !== resourceId);
    if (active.manifest.tables.length === before) throw new Error('Không tìm thấy Table trong Project.');
    const usedConnectionKeys = new Set([
        ...active.manifest.tables.map(item => item.connectionKey),
        ...active.manifest.sqlFiles.map(item => item.connectionKey).filter((key): key is string => Boolean(key)),
        ...(active.manifest.defaultConnectionKey ? [active.manifest.defaultConnectionKey] : [])
    ]);
    active.manifest.connections = active.manifest.connections.filter(item => usedConnectionKeys.has(item.connectionKey));
    await writeManifest(active.manifestPath, active.manifest);
}

export async function removeSqlFileResource(resourceId: string, deleteProjectCopy = false): Promise<void> {
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    const resource = active.manifest.sqlFiles.find(item => item.id === resourceId);
    if (!resource) throw new Error('Không tìm thấy SQL Script trong Project.');
    if (deleteProjectCopy && resource.mode === 'copy') {
        const projectRoot = path.resolve(path.dirname(active.manifestPath));
        const target = path.resolve(projectRoot, resource.path);
        if (target !== projectRoot && target.startsWith(projectRoot + path.sep)) {
            await fs.rm(target, { force: true });
        }
    }
    active.manifest.sqlFiles = active.manifest.sqlFiles.filter(item => item.id !== resourceId);
    await writeManifest(active.manifestPath, active.manifest);
}


/**
 * Đối chiếu một resource với cấu hình kết nối hiện tại và đồng bộ metadata chỉ đọc.
 * Không thực thi DDL/DML trên database.
 */
export async function syncProjectTableResource(resourceId: string): Promise<ProjectTableResource> {
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    const resource = active.manifest.tables.find(item => item.id === resourceId);
    if (!resource) throw new Error('Không tìm thấy tài nguyên trong Project.');

    const [{ loadConfigsFromFile }, { getConnectionKey }, sqlService] = await Promise.all([
        import('../database/configService.js'),
        import('../database/connectionPool.js'),
        import('../sqlService.js')
    ]);
    const cfg = (loadConfigsFromFile() as NamedSqlConfig[]).find(
        item => getConnectionKey(item) === resource.connectionKey
    );

    const syncedAt = new Date().toISOString();
    if (!cfg) {
        resource.metadata = {
            status: 'missing-connection',
            syncedAt,
            message: 'Không tìm thấy cấu hình kết nối tương ứng trong VS Code Settings.'
        };
        await writeManifest(active.manifestPath, active.manifest);
        return resource;
    }

    try {
        if (resource.objectType === 'table') {
            const objects = await sqlService.fetchTableList(cfg);
            const exists = objects.some(name => normalizeProjectObjectName(name) === normalizeProjectObjectName(resource.table));
            if (!exists) {
                resource.metadata = { status: 'missing-object', syncedAt, message: 'Table không còn tồn tại hoặc không có quyền xem.' };
            } else {
                const [columns, primaryKeys, foreignKeys, indexes] = await Promise.all([
                    sqlService.fetchTableSchema(cfg, resource.table),
                    sqlService.fetchPrimaryKeys(cfg, resource.table),
                    sqlService.fetchForeignKeys(cfg, resource.table),
                    sqlService.fetchIndexObjects(cfg, resource.table)
                ]);
                resource.metadata = {
                    status: 'ok',
                    syncedAt,
                    columns,
                    primaryKeys,
                    foreignKeys: foreignKeys as any,
                    indexes
                };
            }
        } else if (resource.objectType === 'view') {
            const objects = await sqlService.fetchViewList(cfg);
            const exists = objects.some(name => normalizeProjectObjectName(name) === normalizeProjectObjectName(resource.table));
            resource.metadata = exists
                ? { status: 'ok', syncedAt, message: 'View tồn tại. Metadata cột chi tiết chưa được lưu trong phiên bản này.' }
                : { status: 'missing-object', syncedAt, message: 'View không còn tồn tại hoặc không có quyền xem.' };
        } else {
            const objects = await sqlService.fetchStoredProcedureList(cfg);
            const exists = objects.some(name => normalizeProjectObjectName(name) === normalizeProjectObjectName(resource.table));
            resource.metadata = exists
                ? { status: 'ok', syncedAt, message: 'Stored Procedure tồn tại.' }
                : { status: 'missing-object', syncedAt, message: 'Stored Procedure không còn tồn tại hoặc không có quyền xem.' };
        }
    } catch (error) {
        resource.metadata = {
            status: 'error',
            syncedAt,
            message: error instanceof Error ? error.message : String(error)
        };
    }

    await writeManifest(active.manifestPath, active.manifest);
    return resource;
}

function normalizeProjectObjectName(value: string): string {
    return value.replace(/[\[\]`\"]/g, '').replace(/\s*\.\s*/g, '.').trim().toLowerCase();
}

export async function syncAllProjectTableResources(): Promise<{ total: number; ok: number; missing: number; errors: number }> {
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    let ok = 0;
    let missing = 0;
    let errors = 0;
    for (const resource of active.manifest.tables) {
        await syncProjectTableResource(resource.id);
        const status = (await getActiveProject())?.manifest.tables.find(item => item.id === resource.id)?.metadata?.status;
        if (status === 'ok') ok++;
        else if (status === 'missing-connection' || status === 'missing-object') missing++;
        else errors++;
    }
    return { total: active.manifest.tables.length, ok, missing, errors };
}

export interface ProjectPortabilityIssue { kind: 'missing-connection' | 'missing-sql-file' | 'missing-object' | 'unverified'; resource: string; message: string; }

function projectCrc32(data: Buffer): number {
    let crc = 0xffffffff;
    for (const byte of data) { crc ^= byte; for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1)); }
    return (crc ^ 0xffffffff) >>> 0;
}
function projectZip(entries: Array<{name:string;data:Buffer}>): Buffer {
    const locals: Buffer[]=[]; const centrals: Buffer[]=[]; let offset=0;
    const now=new Date(); const date=((Math.max(1980,now.getFullYear())-1980)<<9)|((now.getMonth()+1)<<5)|now.getDate();
    const time=(now.getHours()<<11)|(now.getMinutes()<<5)|Math.floor(now.getSeconds()/2);
    for(const entry of entries){
        const name=Buffer.from(entry.name.replace(/\\/g,'/'),'utf8'); const compressed=deflateRawSync(entry.data); const crc=projectCrc32(entry.data);
        const local=Buffer.alloc(30); local.writeUInt32LE(0x04034b50,0); local.writeUInt16LE(20,4); local.writeUInt16LE(0x0800,6); local.writeUInt16LE(8,8); local.writeUInt16LE(time,10); local.writeUInt16LE(date,12); local.writeUInt32LE(crc,14); local.writeUInt32LE(compressed.length,18); local.writeUInt32LE(entry.data.length,22); local.writeUInt16LE(name.length,26);
        locals.push(local,name,compressed);
        const central=Buffer.alloc(46); central.writeUInt32LE(0x02014b50,0); central.writeUInt16LE(20,4); central.writeUInt16LE(20,6); central.writeUInt16LE(0x0800,8); central.writeUInt16LE(8,10); central.writeUInt16LE(time,12); central.writeUInt16LE(date,14); central.writeUInt32LE(crc,16); central.writeUInt32LE(compressed.length,20); central.writeUInt32LE(entry.data.length,24); central.writeUInt16LE(name.length,28); central.writeUInt32LE(offset,42);
        centrals.push(central,name); offset+=local.length+name.length+compressed.length;
    }
    const directory=Buffer.concat(centrals); const end=Buffer.alloc(22); end.writeUInt32LE(0x06054b50,0); end.writeUInt16LE(entries.length,8); end.writeUInt16LE(entries.length,10); end.writeUInt32LE(directory.length,12); end.writeUInt32LE(offset,16);
    return Buffer.concat([...locals,directory,end]);
}
function readProjectZip(data:Buffer):Array<{name:string;data:Buffer}>{
    const end=data.lastIndexOf(Buffer.from([0x50,0x4b,0x05,0x06])); if(end<0||end+22>data.length) throw new Error('File ZIP không hợp lệ.');
    const count=data.readUInt16LE(end+10); const size=data.readUInt32LE(end+12); let cursor=data.readUInt32LE(end+16); if(count>5000||cursor+size>data.length) throw new Error('ZIP vượt giới hạn hoặc bị hỏng.');
    const output:Array<{name:string;data:Buffer}>=[]; let total=0;
    for(let i=0;i<count;i++){
        if(data.readUInt32LE(cursor)!==0x02014b50) throw new Error('ZIP central directory không hợp lệ.');
        const method=data.readUInt16LE(cursor+10), crc=data.readUInt32LE(cursor+16), compressedSize=data.readUInt32LE(cursor+20), rawSize=data.readUInt32LE(cursor+24);
        const nl=data.readUInt16LE(cursor+28), el=data.readUInt16LE(cursor+30), cl=data.readUInt16LE(cursor+32), localOffset=data.readUInt32LE(cursor+42);
        const name=data.subarray(cursor+46,cursor+46+nl).toString('utf8'); cursor+=46+nl+el+cl;
        if(!name||name.startsWith('/')||/^[a-zA-Z]:/.test(name)||name.split(/[\\/]/).includes('..')) throw new Error('ZIP chứa đường dẫn không an toàn.');
        if(name.endsWith('/')) continue; if(rawSize>100*1024*1024||(total+=rawSize)>500*1024*1024) throw new Error('ZIP vượt giới hạn giải nén 500 MB.');
        if(data.readUInt32LE(localOffset)!==0x04034b50) throw new Error('ZIP local header không hợp lệ.');
        const start=localOffset+30+data.readUInt16LE(localOffset+26)+data.readUInt16LE(localOffset+28); const packed=data.subarray(start,start+compressedSize);
        const content=method===0?Buffer.from(packed):method===8?inflateRawSync(packed,{maxOutputLength:100*1024*1024}):(()=>{throw new Error('ZIP compression không được hỗ trợ.');})();
        if(content.length!==rawSize||projectCrc32(content)!==crc) throw new Error('ZIP checksum không hợp lệ: '+name);
        output.push({name,data:content});
    } return output;
}
export async function exportActiveProjectZip(destination:string):Promise<{fileCount:number;omittedLinks:number}>{
    const active=await getActiveProject(); if(!active) throw new Error('Hãy mở một Project trước.');
    const root=path.resolve(path.dirname(active.manifestPath)); const entries:Array<{name:string;data:Buffer}>=[];
    entries.push({name:'project.json',data:Buffer.from(JSON.stringify(active.manifest,null,2)+'\n','utf8')});
    const seen=new Set<string>(['project.json']); let omittedLinks=0;
    const walk=async(folder:string):Promise<void>=>{
        for(const item of await fs.readdir(folder,{withFileTypes:true})){
            const full=path.join(folder,item.name); if(item.isSymbolicLink()) continue;
            if(item.isDirectory()) await walk(full);
            else if(item.isFile()){
                const rel=path.relative(root,full).split(path.sep).join('/'); if(seen.has(rel)) continue; seen.add(rel);
                entries.push({name:rel,data:await fs.readFile(full)});
            }
        }
    };
    await walk(root);
    for(const resource of active.manifest.sqlFiles){
        if(resource.mode==='link'){omittedLinks++;continue;}
        const full=path.resolve(root,resource.path);
        if(full!==root&&!full.startsWith(root+path.sep)) throw new Error('SQL resource nằm ngoài Project: '+resource.displayName);
        if(!seen.has(resource.path)){seen.add(resource.path);entries.push({name:resource.path,data:await fs.readFile(full)});}
    }
    await fs.mkdir(path.dirname(destination),{recursive:true}); await fs.writeFile(destination,projectZip(entries));
    return {fileCount:entries.length,omittedLinks};
}
export async function importProjectZip(zipPath:string,destinationFolder:string):Promise<string>{
    const entries=readProjectZip(await fs.readFile(zipPath)); const manifestEntry=entries.find(e=>e.name==='project.json');
    if(!manifestEntry) throw new Error('ZIP không chứa project.json.');
    const manifest=JSON.parse(manifestEntry.data.toString('utf8')) as ProjectManifest;
    if(manifest.version!==1||!manifest.id||!manifest.name||!Array.isArray(manifest.connections)||!Array.isArray(manifest.tables)||!Array.isArray(manifest.sqlFiles)||!Array.isArray(manifest.legacyGroups)) throw new Error('project.json không đúng định dạng.');
    const root=path.resolve(destinationFolder);
    try{await fs.access(root);throw new Error('Thư mục đích đã tồn tại.');}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
    for(const resource of manifest.sqlFiles) if(resource.mode==='copy'&&(path.isAbsolute(resource.path)||resource.path.replace(/\\/g,'/').split('/').includes('..'))) throw new Error('SQL resource path không an toàn.');
    await fs.mkdir(root,{recursive:true});
    try{
        for(const entry of entries){const target=path.resolve(root,entry.name);if(target!==root&&!target.startsWith(root+path.sep))throw new Error('ZIP path vượt khỏi Project.');await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,entry.data,{flag:'wx'});}
        manifest.id=randomUUID();manifest.name=path.basename(root);manifest.updatedAt=new Date().toISOString();
        await fs.writeFile(getProjectManifestPath(root),JSON.stringify(manifest,null,2)+'\n','utf8');await registerProject(getProjectManifestPath(root),manifest);
    }catch(error){await fs.rm(root,{recursive:true,force:true});throw error;}
    return getProjectManifestPath(root);
}
export async function validateActiveProjectPortability(): Promise<ProjectPortabilityIssue[]> {
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    const issues: ProjectPortabilityIssue[] = [];
    const configs = (await import('../database/configService.js')).loadConfigsFromFile() as NamedSqlConfig[];
    const { getConnectionKey } = await import('../database/connectionPool.js');
    const keys = new Set(configs.map(config => getConnectionKey(config)));

    for (const ref of active.manifest.connections) {
        if (!keys.has(ref.connectionKey)) issues.push({
            kind: 'missing-connection', resource: ref.name,
            message: 'Không tìm thấy Connection trong VS Code Settings.'
        });
    }
    for (const script of active.manifest.sqlFiles) {
        try { await fs.access(resolveSqlResourcePath(active.manifestPath, script)); }
        catch {
            issues.push({
                kind: 'missing-sql-file', resource: script.displayName,
                message: 'Không tìm thấy SQL file: ' + script.path
            });
        }
    }
    for (const table of active.manifest.tables) {
        if (!keys.has(table.connectionKey)) continue;
        const updated = await syncProjectTableResource(table.id);
        if (updated.metadata?.status === 'missing-object') {
            issues.push({
                kind: 'missing-object', resource: table.table,
                message: updated.metadata.message || 'Database object không tồn tại.'
            });
        } else if (updated.metadata?.status !== 'ok') {
            issues.push({
                kind: 'unverified', resource: table.table,
                message: updated.metadata?.message || 'Không thể xác minh; hãy kiểm tra quyền và kết nối.'
            });
        }
    }
    return issues;
}
