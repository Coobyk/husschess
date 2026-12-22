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
const MIN_INTERVAL_MS = 200;
const RATE_LIMIT_COOLDOWN_MS = 10000;

const cache = new Map<string, PositionEval | null>();
let queue: Promise<unknown> = Promise.resolve();
let nextSlot = 0;
let cooldownUntil = 0;

function delay(ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) {
            reject(new DOMException("Aborted", "AbortError"));
            return;
        }
        const timer = setTimeout(() => {
            signal?.removeEventListener("abort", onAbort);
            resolve();
        }, ms);
        const onAbort = () => {
            clearTimeout(timer);
            reject(new DOMException("Aborted", "AbortError"));
        };
        signal?.addEventListener("abort", onAbort, { once: true });
    });
}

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
    if (Date.now() < cooldownUntil) return { status: "rate-limited", eval: null };
    try {
        const wait = Math.max(0, nextSlot - Date.now());
        if (wait > 0) await delay(wait, signal);
    } catch {
        return { status: "error", eval: null };
    }
    if (signal?.aborted) return { status: "error", eval: null };
    if (Date.now() < cooldownUntil) return { status: "rate-limited", eval: null };
    nextSlot = Date.now() + MIN_INTERVAL_MS;

    try {
        const url = `${CLOUD_API}?fen=${encodeURIComponent(fen)}&multiPv=${multipv}`;
        const res = await fetch(url, { signal });
        if (res.status === 429) {
            cooldownUntil = Date.now() + RATE_LIMIT_COOLDOWN_MS;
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
        return { status: "error", eval: null };
    }
}

/**
 * Look up a cached evaluation from the public Lichess cloud-eval database.
 * Requests are throttled to respect the API rate limit and results are memoized.
 * Never throws: callers fall back to the VPS Stockfish engine on miss/error.
 */
export function fetchCloudEval(fen: string, multipv: number, signal?: AbortSignal): Promise<CloudEvalResult> {
    const key = cacheKey(fen, multipv);
    if (cache.has(key)) {
        const cached = cache.get(key) ?? null;
        return Promise.resolve(cached ? { status: "ok", eval: cached } : { status: "miss", eval: null });
    }
    const run = queue.then(() => fetchCloudNow(fen, multipv, signal));
    // Keep queue alive even if a task fails or is aborted.
    queue = run.then(
        () => undefined,
        () => undefined
    );
    return run;
}
