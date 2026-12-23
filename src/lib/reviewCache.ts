import type { GameReport } from "../types";

const DB_NAME = "husschess";
const DB_VERSION = 1;
const STORE = "reviews";
const MAX_AGE_MS = 1000 * 60 * 60 * 24 * 30;
// Bump when the classification rules change so old reports are rebuilt.
const REPORT_VERSION = 3;

interface StoredReview {
    key: string;
    report: GameReport;
    savedAt: number;
}

function cacheKey(pgn: string, depth: number): string {
    return `${REPORT_VERSION}|${depth}|${pgn}`;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
    if (dbPromise) return dbPromise;
    if (typeof indexedDB === "undefined") {
        dbPromise = Promise.resolve(null);
        return dbPromise;
    }
    dbPromise = new Promise((resolve) => {
        let settled = false;
        const done = (db: IDBDatabase | null) => {
            if (settled) return;
            settled = true;
            resolve(db);
        };
        try {
            const request = indexedDB.open(DB_NAME, DB_VERSION);
            request.onupgradeneeded = () => {
                const db = request.result;
                if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "key" });
            };
            request.onsuccess = () => done(request.result);
            request.onerror = () => done(null);
            request.onblocked = () => done(null);
            setTimeout(() => done(null), 2000);
        } catch {
            done(null);
        }
    });
    return dbPromise;
}

/** A review computed in this browser at the same depth, if it is still fresh. */
export async function getCachedReview(pgn: string, depth: number): Promise<GameReport | null> {
    if (!pgn.trim()) return null;
    const db = await openDb();
    if (!db) return null;
    return new Promise((resolve) => {
        try {
            const tx = db.transaction(STORE, "readonly");
            const request = tx.objectStore(STORE).get(cacheKey(pgn, depth));
            request.onsuccess = () => {
                const entry = request.result as StoredReview | undefined;
                if (!entry || !entry.report || Date.now() - entry.savedAt > MAX_AGE_MS) {
                    resolve(null);
                    return;
                }
                resolve(entry.report);
            };
            request.onerror = () => resolve(null);
        } catch {
            resolve(null);
        }
    });
}

export async function putCachedReview(pgn: string, depth: number, report: GameReport): Promise<void> {
    if (!pgn.trim()) return;
    const db = await openDb();
    if (!db) return;
    try {
        const tx = db.transaction(STORE, "readwrite");
        const entry: StoredReview = { key: cacheKey(pgn, depth), report, savedAt: Date.now() };
        tx.objectStore(STORE).put(entry);
    } catch {
        // Caching is best-effort: never block the review on storage errors.
    }
}
