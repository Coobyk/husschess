import type { Color, EngineLine, PositionEval, SearchOptions } from "../types";
import { sideToMove } from "./chessUtils";

interface EngineManifest {
    multi: string;
    single: string;
}

interface ActiveSearch {
    fen: string;
    side: Color;
    lines: Map<number, EngineLine>;
    depth: number;
    onUpdate?: (lines: EngineLine[]) => void;
    resolve: (result: PositionEval) => void;
    promise: Promise<PositionEval>;
    bestMove?: string;
    lastEmit: number;
}

interface Waiter {
    predicate: (line: string) => boolean;
    resolve: () => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
}

function parseInfoLine(line: string, side: Color, currentDepth: number): EngineLine | null {
    const tokens = line.split(/\s+/);
    if (tokens[0] !== "info" || tokens[1] === "string") return null;

    let depth = currentDepth;
    let seldepth: number | undefined;
    let multipv = 1;
    let scoreType: "cp" | "mate" | null = null;
    let score = 0;
    let lowerbound = false;
    let nodes: number | undefined;
    let nps: number | undefined;
    let time: number | undefined;
    let pv: string[] = [];

    for (let i = 1; i < tokens.length; i++) {
        const t = tokens[i];
        switch (t) {
            case "depth":
                depth = Number(tokens[++i]);
                break;
            case "seldepth":
                seldepth = Number(tokens[++i]);
                break;
            case "multipv":
                multipv = Number(tokens[++i]);
                break;
            case "nodes":
                nodes = Number(tokens[++i]);
                break;
            case "nps":
                nps = Number(tokens[++i]);
                break;
            case "time":
                time = Number(tokens[++i]);
                break;
            case "score": {
                const type = tokens[++i];
                if (type === "cp" || type === "mate") {
                    scoreType = type;
                    score = Number(tokens[++i]);
                    const next = tokens[i + 1];
                    if (next === "lowerbound" || next === "upperbound") {
                        lowerbound = next === "lowerbound";
                        i++;
                    }
                }
                break;
            }
            case "pv":
                pv = tokens.slice(i + 1);
                i = tokens.length;
                break;
            default:
                break;
        }
    }

    if (!scoreType || !pv.length || !Number.isFinite(depth) || depth <= 0) return null;
    const sign = side === "w" ? 1 : -1;
    return {
        multipv,
        depth,
        seldepth,
        scoreType,
        score,
        whiteType: scoreType,
        whiteScore: score * sign,
        pv,
        nodes,
        nps,
        time,
        lowerbound
    };
}

function sortLines(lines: Iterable<EngineLine>): EngineLine[] {
    return Array.from(lines).sort((a, b) => a.multipv - b.multipv);
}

export class StockfishEngine {
    private worker: Worker | null = null;
    private initPromise: Promise<void> | null = null;
    private waiters: Waiter[] = [];
    private active: ActiveSearch | null = null;
    private generation = 0;
    private currentSkill = 20;
    public isMulti = false;
    public threads = 1;
    public loaded = false;

    constructor(private name = "engine") {}

    private send(command: string) {
        this.worker?.postMessage(command);
    }

    private waitFor(predicate: (line: string) => boolean, timeoutMs = 20000): Promise<void> {
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.waiters = this.waiters.filter((w) => w.timer !== timer);
                reject(new Error(`Engine timed out waiting for response (${this.name})`));
            }, timeoutMs);
            this.waiters.push({ predicate, resolve, reject, timer });
        });
    }

    private handleLine(raw: string) {
        // Some builds bundle multiple lines into one message.
        for (const line of raw.split(/\r?\n/)) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            this.handleSingleLine(trimmed);
        }
    }

    private handleSingleLine(line: string) {
        // Resolve waiters first (uciok, readyok).
        if (this.waiters.length) {
            const remaining: Waiter[] = [];
            for (const waiter of this.waiters) {
                if (waiter.predicate(line)) {
                    clearTimeout(waiter.timer);
                    waiter.resolve();
                } else {
                    remaining.push(waiter);
                }
            }
            this.waiters = remaining;
        }

        const search = this.active;
        if (!search) return;

        if (line.startsWith("info ")) {
            const parsed = parseInfoLine(line, search.side, search.depth);
            if (!parsed || parsed.lowerbound) return;
            search.depth = Math.max(search.depth, parsed.depth);
            search.lines.set(parsed.multipv, parsed);
            const now = performance.now();
            if (search.onUpdate && now - search.lastEmit > 50) {
                search.lastEmit = now;
                search.onUpdate(sortLines(search.lines.values()));
            }
        } else if (line.startsWith("bestmove")) {
            const parts = line.split(/\s+/);
            const best = parts[1] && parts[1] !== "(none)" ? parts[1] : undefined;
            search.bestMove = best;
            const lines = sortLines(search.lines.values());
            if (!lines.length && best) {
                // Fallback (e.g. immediate bestmove with no info).
                lines.push({
                    multipv: 1,
                    depth: Math.max(1, search.depth),
                    scoreType: "cp",
                    score: 0,
                    whiteType: "cp",
                    whiteScore: 0,
                    pv: [best]
                });
            }
            const result: PositionEval = {
                fen: search.fen,
                lines,
                bestMove: best,
                depth: search.depth
            };
            if (search.onUpdate) search.onUpdate(lines);
            this.active = null;
            search.resolve(result);
        }
    }

    private async boot(path: string, threads: number): Promise<void> {
        this.loaded = false;
        const worker = new Worker(path);
        this.worker = worker;
        worker.onmessage = (event) => {
            const data = typeof event.data === "string" ? event.data : String(event.data ?? "");
            this.handleLine(data);
        };
        worker.onerror = (event) => {
            const err = new Error(event.message || `Failed to load ${path}`);
            for (const waiter of this.waiters) {
                clearTimeout(waiter.timer);
                waiter.reject(err);
            }
            this.waiters = [];
            if (this.active) {
                const a = this.active;
                this.active = null;
                a.resolve({ fen: a.fen, lines: sortLines(a.lines.values()), bestMove: a.bestMove, depth: a.depth });
            }
        };

        this.send("uci");
        await this.waitFor((l) => l === "uciok", 20000);

        if (threads > 1) {
            this.send(`setoption name Threads value ${threads}`);
        }
        this.send("setoption name Hash value 64");
        this.send("setoption name MultiPV value 1");
        this.send("setoption name Skill Level value 20");
        this.currentSkill = 20;
        this.send("isready");
        await this.waitFor((l) => l === "readyok", 20000);
        this.threads = threads;
        this.loaded = true;
    }

    async init(): Promise<void> {
        if (this.loaded) return;
        if (this.initPromise) return this.initPromise;
        this.initPromise = (async () => {
            const manifest: EngineManifest = await fetch("/engine/manifest.json", { cache: "force-cache" }).then((r) => {
                if (!r.ok) throw new Error("Engine manifest not found");
                return r.json();
            });

            const canMulti = typeof SharedArrayBuffer !== "undefined" && (self as unknown as { crossOriginIsolated?: boolean }).crossOriginIsolated === true;
            const threads = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));

            if (canMulti && threads > 1) {
                try {
                    await this.boot(manifest.multi, threads);
                    this.isMulti = true;
                    return;
                } catch (err) {
                    console.warn("Multi-threaded engine failed, falling back to single-threaded", err);
                    try {
                        this.worker?.terminate();
                    } catch {
                        // ignore
                    }
                    this.worker = null;
                    this.waiters = [];
                }
            }
            this.isMulti = false;
            await this.boot(manifest.single, 1);
        })();
        try {
            await this.initPromise;
        } catch (err) {
            this.initPromise = null;
            throw err;
        }
    }

    /** Stop the current search (resolves the active request with the best info so far). */
    stop() {
        if (this.active) this.send("stop");
    }

    /** Reset engine state for a new game (keeps the worker and hash table warm). */
    newGame() {
        if (this.active) {
            this.generation++;
            this.send("stop");
        }
        this.send("ucinewgame");
        this.send("isready");
    }

    async analyze(
        fen: string,
        options: SearchOptions = {},
        onUpdate?: (lines: EngineLine[]) => void
    ): Promise<PositionEval | null> {
        await this.init();
        const gen = ++this.generation;

        if (this.active) {
            this.send("stop");
            try {
                await this.active.promise;
            } catch {
                // ignore
            }
        }
        if (gen !== this.generation) {
            // A newer request arrived while we were stopping the old one.
            return null;
        }

        const multipv = Math.max(1, Math.min(5, options.multipv ?? 1));
        this.send(`setoption name MultiPV value ${multipv}`);
        if (options.skill !== undefined) {
            const skill = Math.max(0, Math.min(20, Math.round(options.skill)));
            if (skill !== this.currentSkill) {
                this.send(`setoption name Skill Level value ${skill}`);
                this.currentSkill = skill;
            }
        } else if (this.currentSkill !== 20) {
            this.send("setoption name Skill Level value 20");
            this.currentSkill = 20;
        }

        const side = sideToMove(fen);
        let resolveFn!: (result: PositionEval) => void;
        const promise = new Promise<PositionEval>((resolve) => {
            resolveFn = resolve;
        });

        const search: ActiveSearch = {
            fen,
            side,
            lines: new Map(),
            depth: 0,
            onUpdate,
            resolve: resolveFn,
            promise,
            lastEmit: 0
        };
        this.active = search;

        this.send(`position fen ${fen}`);
        const goParts = ["go"];
        if (options.depth) goParts.push("depth", String(options.depth));
        if (options.movetime) goParts.push("movetime", String(options.movetime));
        if (options.nodes) goParts.push("nodes", String(options.nodes));
        if (goParts.length === 1) goParts.push("movetime", "1000");
        this.send(goParts.join(" "));

        return promise;
    }

    /** Stop and return quickly, waiting for the bestmove so the next search is clean. */
    async abortAndWait() {
        if (!this.active) return;
        this.generation++;
        this.send("stop");
        try {
            await this.active.promise;
        } catch {
            // ignore
        }
    }

    destroy() {
        this.generation++;
        try {
            this.worker?.postMessage("quit");
        } catch {
            // ignore
        }
        try {
            this.worker?.terminate();
        } catch {
            // ignore
        }
        this.worker = null;
        this.loaded = false;
        this.initPromise = null;
        this.active = null;
        for (const waiter of this.waiters) {
            clearTimeout(waiter.timer);
            waiter.reject(new Error("Engine destroyed"));
        }
        this.waiters = [];
    }
}
