
/**
 * Khóa bất đồng bộ để tuần tự hóa các thao tác
 * trên cùng một provider/connection.
 */
export class AsyncMutex {
    private tail: Promise<void> = Promise.resolve();

    async runExclusive<T>(
        operation: () => Promise<T>
    ): Promise<T> {
        const previous = this.tail;

        let release!: () => void;

        this.tail = new Promise<void>(resolve => {
            release = resolve;
        });

        await previous;

        try {
            return await operation();
        } finally {
            release();
        }
    }
}

/**
 * Quản lý mutex theo connection key.
 */
export class KeyedAsyncMutex {
    private readonly locks = new Map<string, AsyncMutex>();

    async runExclusive<T>(
        key: string,
        operation: () => Promise<T>
    ): Promise<T> {
        let mutex = this.locks.get(key);

        if (!mutex) {
            mutex = new AsyncMutex();
            this.locks.set(key, mutex);
        }

        return mutex.runExclusive(operation);
    }
}
