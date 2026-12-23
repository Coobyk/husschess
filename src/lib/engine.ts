import type { EngineLine, PositionEval, SearchOptions } from "../types";

export interface EngineInfo {
    name: string;
    poolSize: number;
    threads: number;
    reviewThreads?: number;
}

const ENGINE_BASE = "/engine-api";

function parseError(payload: unknown, fallback: string): string {
    if (payload && typeof payload === "object" && "error" in payload && typeof (payload as { error?: unknown }).error === "string") {
        return (payload as { error: string }).error;
    }
    return fallback;
}

/**
 * Client for the Stockfish service running on the VPS (proxied same-origin by
 * the Cloudflare Worker at /engine-api). Live analysis streams Server-Sent
 * Events as depth increases; game review requests plain JSON.
 */
export class RemoteEngine {
    private initPromise: Promise<EngineInfo> | null = null;
    private abort: AbortController | null = null;
    private generation = 0;
    public status: EngineInfo | null = null;
    public isMulti = true;
    public loaded = false;

    constructor(private name = "engine") {}

    get threads(): number {
        return this.status?.threads ?? 1;
    }

    async init(): Promise<EngineInfo> {
        if (!this.initPromise) {
            this.initPromise = (async () => {
                let res: Response;
                try {
                    res = await fetch(`${ENGINE_BASE}/health`, { cache: "no-store" });
                } catch {
                    throw new Error("Could not reach the analysis server.");
                }
                let data: Record<string, unknown> = {};
                try {
                    data = (await res.json()) as Record<string, unknown>;
                } catch {
                    // handled below
                }
                if (!res.ok || !data.ok) {
                    throw new Error(parseError(data, "Analysis server is unavailable."));
                }
                const info: EngineInfo = {
                    name: typeof data.engine === "string" ? data.engine : "Stockfish",
                    poolSize: typeof data.poolSize === "number" ? data.poolSize : 1,
                    threads: typeof data.threadsPerEngine === "number" ? data.threadsPerEngine : 1,
                    reviewThreads:
                        typeof data.reviewThreadsPerEngine === "number" ? data.reviewThreadsPerEngine : undefined
                };
                this.status = info;
                this.loaded = true;
                return info;
            })();
            this.initPromise.catch(() => {
                this.initPromise = null;
            });
        }
        return this.initPromise;
    }

    stop() {
        this.generation++;
        this.abort?.abort();
        this.abort = null;
    }

    newGame() {
        // Stateless service; nothing to reset.
    }

    destroy() {
        this.stop();
        this.initPromise = null;
        this.loaded = false;
    }

    async analyze(
        fen: string,
        options: SearchOptions = {},
        onUpdate?: (lines: EngineLine[]) => void
    ): Promise<PositionEval | null> {
        await this.init();
        this.abort?.abort();
        const controller = new AbortController();
        this.abort = controller;
        const gen = ++this.generation;

        const params = new URLSearchParams({
            fen,
            depth: String(options.depth ?? 14),
            multipv: String(Math.max(1, Math.min(5, options.multipv ?? 1)))
        });
        if (options.movetime) params.set("movetime", String(options.movetime));
        if (onUpdate) params.set("stream", "1");

        try {
            const res = await fetch(`${ENGINE_BASE}/analyze?${params.toString()}`, {
                signal: controller.signal,
                cache: "no-store",
                headers: onUpdate ? { Accept: "text/event-stream" } : undefined
            });

            if (!res.ok) {
                let payload: unknown = null;
                try {
                    payload = await res.json();
                } catch {
                    // ignore non-JSON errors
                }
                throw new Error(parseError(payload, `Analysis failed (HTTP ${res.status}).`));
            }

            if (!onUpdate) {
                const result = (await res.json()) as PositionEval;
                return gen === this.generation ? result : null;
            }

            if (!res.body) throw new Error("Streaming response is not available.");
            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let buffer = "";
            let final: PositionEval | null = null;

            const handleBlock = (block: string) => {
                let event = "message";
                const dataLines: string[] = [];
                for (const rawLine of block.split(/\r?\n/)) {
                    if (rawLine.startsWith("event:")) event = rawLine.slice(6).trim();
                    else if (rawLine.startsWith("data:")) dataLines.push(rawLine.slice(5).trim());
                }
                if (!dataLines.length) return;
                let data: unknown;
                try {
                    data = JSON.parse(dataLines.join("\n"));
                } catch {
                    return;
                }
                if (event === "lines" && Array.isArray(data)) {
                    if (gen === this.generation) onUpdate(data as EngineLine[]);
                } else if (event === "final") {
                    final = data as PositionEval;
                } else if (event === "error") {
                    throw new Error(parseError(data, "Analysis failed."));
                }
            };

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });
                let sep;
                while ((sep = buffer.indexOf("\n\n")) >= 0) {
                    const block = buffer.slice(0, sep);
                    buffer = buffer.slice(sep + 2);
                    handleBlock(block);
                }
                if (gen !== this.generation) {
                    try {
                        await reader.cancel();
                    } catch {
                        // ignore
                    }
                    return null;
                }
            }
            if (buffer.trim()) handleBlock(buffer);
            return gen === this.generation ? final : null;
        } catch (err) {
            if ((err as Error).name === "AbortError" || controller.signal.aborted) return null;
            throw err;
        } finally {
            if (this.abort === controller) this.abort = null;
        }
    }
}

export interface BatchAnalysisOptions {
    depth: number;
    multipv?: number;
    signal?: AbortSignal;
    onResult?: (index: number, result: PositionEval | null) => void;
}

/**
 * Analyse many positions from one streamed request. The VPS fans the positions
 * out across its whole Stockfish pool and streams each result as it lands, so a
 * game review no longer pays an HTTP round trip per move.
 */
export async function analyzeBatch(fens: string[], options: BatchAnalysisOptions): Promise<void> {
    if (!fens.length) return;
    const params = new URLSearchParams({
        depth: String(options.depth),
        multipv: String(Math.max(1, Math.min(5, options.multipv ?? 2)))
    });
    for (const fen of fens) params.append("fen", fen);

    const res = await fetch(`${ENGINE_BASE}/analyze-batch?${params.toString()}`, {
        signal: options.signal,
        cache: "no-store",
        headers: { Accept: "text/event-stream" }
    });
    if (!res.ok) {
        let payload: unknown = null;
        try {
            payload = await res.json();
        } catch {
            // ignore non-JSON errors
        }
        throw new Error(parseError(payload, `Analysis failed (HTTP ${res.status}).`));
    }
    if (!res.body) throw new Error("Streaming response is not available.");

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let failure: Error | null = null;

    const handleBlock = (block: string) => {
        let event = "message";
        const dataLines: string[] = [];
        for (const rawLine of block.split(/\r?\n/)) {
            if (rawLine.startsWith("event:")) event = rawLine.slice(6).trim();
            else if (rawLine.startsWith("data:")) dataLines.push(rawLine.slice(5).trim());
        }
        if (!dataLines.length) return;
        let data: unknown;
        try {
            data = JSON.parse(dataLines.join("\n"));
        } catch {
            return;
        }
        if (event === "result" && data && typeof data === "object") {
            const payload = data as { index?: unknown; result?: unknown };
            if (typeof payload.index === "number") {
                options.onResult?.(payload.index, (payload.result as PositionEval | null) ?? null);
            }
        } else if (event === "error") {
            failure = new Error(parseError(data, "Analysis failed."));
        }
    };

    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let sep;
        while ((sep = buffer.indexOf("\n\n")) >= 0) {
            const block = buffer.slice(0, sep);
            buffer = buffer.slice(sep + 2);
            handleBlock(block);
        }
        if (failure) throw failure;
    }
    if (buffer.trim()) handleBlock(buffer);
    if (failure) throw failure;
}
