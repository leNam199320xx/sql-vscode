export interface ITransaction {
    readonly isActive: boolean;
    commit(): Promise<void>;
    rollback(): Promise<void>;
}