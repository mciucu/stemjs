import {cached} from "../decorators/Cached";

// Class for working with IndexedDB for large data storage
// Similar to StorageMap but using IndexedDB instead of localStorage/sessionStorage
// IndexedDB has much larger storage limits (typically 50MB+ to several GB)
// What fails answers null, false or no keys rather than throwing
export class IndexedDBMap {
    dbName: string;
    storeName: string;
    version: number;

    constructor(dbName: string, storeName: string = "default", version: number = 1) {
        this.dbName = dbName;
        this.storeName = storeName;
        this.version = version;
    }

    // The connection, opened at the first use and kept while it works
    @cached
    private get db(): Promise<IDBDatabase> {
        const opened = this.open();
        opened.catch(() => this.forget());
        return opened;
    }

    // The next use opens again
    private forget(): void {
        Reflect.deleteProperty(this, "db");
    }

    private async open(): Promise<IDBDatabase> {
        let db = await this.openVersion(this.version);
        // A store is only made as the version goes up, so a database made for another store goes up one
        while (!db.objectStoreNames.contains(this.storeName)) {
            const nextVersion = db.version + 1;
            db.close();
            db = await this.openVersion(nextVersion);
        }
        return db;
    }

    // At the version given, or at the database's own where that is already higher
    private async openVersion(version: number): Promise<IDBDatabase> {
        try {
            return await this.requestOpen(version);
        } catch (error) {
            if ((error as DOMException)?.name !== "VersionError") {
                throw error;
            }
            return this.requestOpen();
        }
    }

    private requestOpen(version?: number): Promise<IDBDatabase> {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(this.dbName, version);

            request.onerror = () => reject(request.error);
            request.onsuccess = () => {
                const db = request.result;
                // Another map or tab waits to raise the version until every connection is closed
                db.onversionchange = () => {
                    db.close();
                    this.forget();
                };
                db.onclose = () => this.forget();
                resolve(db);
            };

            request.onupgradeneeded = () => {
                if (!request.result.objectStoreNames.contains(this.storeName)) {
                    request.result.createObjectStore(this.storeName);
                }
            };
        });
    }

    private async request<Result>(mode: IDBTransactionMode, makeRequest: (store: IDBObjectStore) => IDBRequest<Result>): Promise<Result> {
        const db = await this.db;
        return new Promise((resolve, reject) => {
            const request = makeRequest(db.transaction(this.storeName, mode).objectStore(this.storeName));

            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    async get(key: string): Promise<any> {
        try {
            return await this.request("readonly", store => store.get(key));
        } catch (e) {
            return null;
        }
    }

    async set(key: string, value: unknown): Promise<boolean> {
        try {
            await this.request("readwrite", store => store.put(value, key));
            return true;
        } catch (e) {
            return false;
        }
    }

    async delete(key: string): Promise<boolean> {
        try {
            await this.request("readwrite", store => store.delete(key));
            return true;
        } catch (e) {
            return false;
        }
    }

    async has(key: string): Promise<boolean> {
        const value = await this.get(key);
        return value !== undefined && value !== null;
    }

    async keys(): Promise<string[]> {
        try {
            return await this.request("readonly", store => store.getAllKeys()) as string[];
        } catch (e) {
            return [];
        }
    }

    async clear(): Promise<boolean> {
        try {
            await this.request("readwrite", store => store.clear());
            return true;
        } catch (e) {
            return false;
        }
    }
}
