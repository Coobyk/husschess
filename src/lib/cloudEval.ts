import type { EngineLine, PositionEval } from "../types";

interface CloudPv {
    moves?: string;
    cp?: number;
    mate?: number;
}

interface CloudResponse {
    fen?: string;
    knodes?: number;
    depth?: number;
    pvs?: CloudPv[];
    error?: string;
}

export type CloudEvalStatus = "ok" | "miss" | "rate-limited" | "error";

export interface CloudEvalResult {
    status: CloudEvalStatus;
    eval: PositionEval | null;
}

const CLOUD_API = "https://lichess.org/api/cloud-eval";
const MAX_CONCURRENT = 4;
const MIN_START_INTERVAL_MS = 25;
const RATE_LIMIT_COOLDOWN_MS = 4000;
const CLOUD_TIMEOUT_MS = 2000;

const cache = new Map<string, PositionEval | null>();

interface Task {
    high: boolean;
    signal?: AbortSignal;
    onAbort?: () => void;
    execute: () => void;
    cancel: (status: CloudEvalStatus) => void;
}

// High-priority live-position lookups jump ahead of review prefetching.
const highQueue: Task[] = [];
const normalQueue: Task[] = [];
let active = 0;
let lastStart = 0;
let rateLimitUntil = 0;
let pumpTimer: ReturnType<typeof setTimeout> | null = null;

function cacheKey(fen: string, multipv: number): string {
    return `${fen}|${multipv}`;
}

/** Synchronous lookup of an already-fetched cloud evaluation (null = known miss, undefined = unknown). */
export function peekCloudEval(fen: string, multipv: number): PositionEval | null | undefined {
    return cache.get(cacheKey(fen, multipv));
}

function mapCloudResponse(json: CloudResponse, fen: string, multipv: number): PositionEval | null {
    const pvs = Array.isArray(json.pvs) ? json.pvs.slice(0, multipv) : [];
    if (!pvs.length) return null;
    const depth = Number.isFinite(json.depth) ? Number(json.depth) : 0;
    const nodes = typeof json.knodes === "number" ? json.knodes * 1000 : undefined;
    const lines: EngineLine[] = [];
    pvs.forEach((pv, index) => {
        const moves = (pv.moves || "").trim().split(/\s+/).filter(Boolean);
        if (!moves.length) return;
        const isMate = typeof pv.mate === "number";
        const whiteType: "cp" | "mate" = isMate ? "mate" : "cp";
        const whiteScore = isMate ? (pv.mate as number) : pv.cp ?? 0;
        lines.push({
            multipv: index + 1,
            depth,
            scoreType: whiteType,
            score: whiteScore,
            whiteType,
            whiteScore,
            pv: moves,
            nodes,
            source: "cloud"
        });
    });
    if (!lines.length) return null;
    return {
        fen,
        lines,
        bestMove: lines[0].pv[0],
        depth
    };
}

async function fetchCloudNow(fen: string, multipv: number, signal?: AbortSignal): Promise<CloudEvalResult> {
    if (signal?.aborted) return { status: "error", eval: null };
    if (Date.now() < rateLimitUntil) return { status: "rate-limited", eval: null };
    const url = `${CLOUD_API}?fen=${encodeURIComponent(fen)}&multiPv=${multipv}`;
    // A slow cloud lookup is not worth blocking live analysis or review; fall back to VPS.
    const localAbort = new AbortController();
    const timer = setTimeout(() => localAbort.abort(), CLOUD_TIMEOUT_MS);
    const onAbort = () => localAbort.abort();
    signal?.addEventListener("abort", onAbort, { once: true });

    try {
        const res = await fetch(url, { signal: localAbort.signal });
        clearTimeout(timer);
        if (res.status === 429) {
            // Lichess allows around 30 distinct cloud lookups per burst; back off instead
            // of retrying in a tight loop and let callers fall back to the VPS engine.
            rateLimitUntil = Date.now() + RATE_LIMIT_COOLDOWN_MS;
            return { status: "rate-limited", eval: null };
        }
        if (res.status === 404) {
            cache.set(cacheKey(fen, multipv), null);
            return { status: "miss", eval: null };
        }
        if (!res.ok) return { status: "error", eval: null };
        const json = (await res.json()) as CloudResponse;
        if (json.error) {
            cache.set(cacheKey(fen, multipv), null);
            return { status: "miss", eval: null };
        }
        const mapped = mapCloudResponse(json, fen, multipv);
        cache.set(cacheKey(fen, multipv), mapped);
        return mapped ? { status: "ok", eval: mapped } : { status: "miss", eval: null };
    } catch {
        clearTimeout(timer);
        return { status: "error", eval: null };
    } finally {
        signal?.removeEventListener("abort", onAbort);
    }
}

function pump() {
    if (pumpTimer) {
        clearTimeout(pumpTimer);
        pumpTimer = null;
    }
    if (Date.now() < rateLimitUntil) {
        // Fail queued lookups immediately while rate-limited so reviews fall back to the VPS.
        for (const task of [...highQueue, ...normalQueue]) {
            if (task.signal && task.onAbort) task.signal.removeEventListener("abort", task.onAbort);
            task.cancel("rate-limited");
        }
        highQueue.length = 0;
        normalQueue.length = 0;
        return;
    }
    while (active < MAX_CONCURRENT) {
        const task = highQueue[0] ?? normalQueue[0];
        if (!task) return;
        const wait = lastStart + MIN_START_INTERVAL_MS - Date.now();
        if (wait > 0) {
            pumpTimer = setTimeout(pump, Math.max(1, wait));
            return;
        }
        (task.high ? highQueue : normalQueue).shift();
        if (task.signal && task.onAbort) task.signal.removeEventListener("abort", task.onAbort);
        if (task.signal?.aborted) {
            task.cancel("error");
            continue;
        }
        active++;
        lastStart = Date.now();
        task.execute();
    }
}

/**
 * Look up a cached evaluation from the public Lichess cloud-eval database.
 * Requests run with small bounded concurrency, a request timeout, and a fail-fast 429 cooldown; results are memoized.
 * Never throws: callers fall back to the VPS Stockfish engine on miss/error.
 */
export function fetchCloudEval(
    fen: string,
    multipv: number,
    signal?: AbortSignal,
    priority = false
): Promise<CloudEvalResult> {
    const key = cacheKey(fen, multipv);
    if (cache.has(key)) {
        const cached = cache.get(key) ?? null;
        return Promise.resolve(cached ? { status: "ok", eval: cached } : { status: "miss", eval: null });
    }
    return new Promise((resolve) => {
        let settled = false;
        const finish = (result: CloudEvalResult) => {
            if (settled) return;
            settled = true;
            resolve(result);
        };
        const task: Task = {
            high: priority,
            signal,
            execute: () => {
                fetchCloudNow(fen, multipv, signal)
                    .then(finish)
                    .catch(() => finish({ status: "error", eval: null }))
                    .finally(() => {
                        active--;
                        pump();
                    });
            },
            cancel: (status) => finish({ status, eval: null })
        };
        if (signal) {
            task.onAbort = () => {
                const queue = priority ? highQueue : normalQueue;
                const idx = queue.indexOf(task);
                if (idx >= 0) {
                    queue.splice(idx, 1);
                    if (task.onAbort) signal.removeEventListener("abort", task.onAbort);
                    finish({ status: "error", eval: null });
                }
            };
            if (signal.aborted) {
                finish({ status: "error", eval: null });
                return;
            }
            signal.addEventListener("abort", task.onAbort, { once: true });
        }
        (priority ? highQueue : normalQueue).push(task);
        pump();
    });
}
