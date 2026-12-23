// Small Stockfish HTTP/SSE service for Husschess.
// Runs on the VPS, exposed privately to the Cloudflare Worker via Tailscale Funnel.
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { availableParallelism } from "node:os";
import { Chess } from "chess.js";

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || "127.0.0.1";
const ENGINE_PATH =
    process.env.STOCKFISH_PATH ||
    [
        "/home/servitrum/.local/share/husschess/stockfish",
        "/usr/games/stockfish",
        "/usr/bin/stockfish"
    ].find((p) => existsSync(p));

const CPU_THREADS = Math.max(1, availableParallelism());
const POOL_SIZE = Math.max(1, Math.min(CPU_THREADS, Number(process.env.POOL_SIZE || 3)));
const DEFAULT_THREADS = Math.max(1, Math.min(5, CPU_THREADS - 1));
const THREADS_PER_ENGINE = Math.max(1, Math.min(CPU_THREADS, Number(process.env.THREADS || DEFAULT_THREADS)));
// Batch review spreads the machine across the whole pool, so each engine gets a
// slice of the cores instead of all of them.
const BATCH_THREADS = Math.max(1, Math.min(THREADS_PER_ENGINE, Math.round(CPU_THREADS / POOL_SIZE)));
const MAX_QUEUE = 24;
const MAX_BATCH = 96;
const SEARCH_TIMEOUT_MS = Math.max(2000, Number(process.env.SEARCH_TIMEOUT_MS || 30000));
const REQUEST_LOG = process.env.REQUEST_LOG !== "0";

function log(...args) {
    if (REQUEST_LOG) console.log(new Date().toISOString(), ...args);
}

// Evaluations are kept in memory and appended to a file so a restart does not
// throw away the whole book of positions a user (or the site) has already read.
const CACHE_MAX = Math.max(100, Number(process.env.CACHE_MAX || 20000));
const CACHE_FILE =
    process.env.CACHE_FILE ??
    ["/home/servitrum/.local/share/husschess", "/tmp"].map((dir) => `${dir}/engine-cache.jsonl`).find((file) => {
        try {
            return existsSync(file) || existsSync(file.slice(0, file.lastIndexOf("/")));
        } catch {
            return false;
        }
    });
const cache = new Map();

function cacheKey(fen, depth, multipv) {
    return `${fen}|${depth}|${multipv}`;
}

function cacheGet(fen, depth, multipv) {
    const key = cacheKey(fen, depth, multipv);
    const hit = cache.get(key);
    if (!hit) return null;
    if (!Array.isArray(hit.lines) || hit.lines.length < multipv || (hit.depth ?? 0) < depth) return null;
    // Refresh recency so the oldest untouched positions are the ones dropped first.
    cache.delete(key);
    cache.set(key, hit);
    return hit;
}

function cacheSet(fen, depth, multipv, result) {
    if (!result || !Array.isArray(result.lines) || !result.lines.length) return;
    const key = cacheKey(fen, depth, multipv);
    cache.delete(key);
    cache.set(key, result);
    while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
    if (!CACHE_FILE) return;
    try {
        appendFileSync(CACHE_FILE, `${JSON.stringify({ k: key, r: result })}\n`);
    } catch {
        // A full or read-only disk must never break analysis.
    }
}

function loadCache() {
    if (!CACHE_FILE || !existsSync(CACHE_FILE)) return;
    try {
        const lines = readFileSync(CACHE_FILE, "utf8").split("\n");
        for (const line of lines) {
            if (!line) continue;
            try {
                const entry = JSON.parse(line);
                if (typeof entry?.k === "string" && entry.r && Array.isArray(entry.r.lines)) {
                    cache.delete(entry.k);
                    cache.set(entry.k, entry.r);
                }
            } catch {
                // skip a torn line
            }
        }
        while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
    } catch {
        // start with an empty cache if the file cannot be read
    }
}

function compactCacheFile() {
    if (!CACHE_FILE) return;
    try {
        if (existsSync(CACHE_FILE) && readFileSync(CACHE_FILE, "utf8").length > 32 * 1024 * 1024) {
            writeFileSync(CACHE_FILE, [...cache.entries()].map(([k, r]) => JSON.stringify({ k, r })).join("\n") + "\n");
        }
    } catch {
        // ignore
    }
}

loadCache();
compactCacheFile();

if (!ENGINE_PATH) {
    console.error("No Stockfish binary found. Set STOCKFISH_PATH.");
    process.exit(1);
}

function sortLines(lines) {
    const arr = lines instanceof Map ? Array.from(lines.values()) : Array.from(lines);
    return arr.sort((a, b) => a.multipv - b.multipv);
}

function parseInfo(line, side) {
    const tokens = line.split(/\s+/);
    if (tokens[0] !== "info" || tokens[1] === "string") return null;

    let depth = 0;
    let multipv = 1;
    let scoreType = null;
    let score = 0;
    let lowerbound = false;
    let nodes;
    let nps;
    let time;
    let seldepth;
    let pv = [];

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
                    const bound = tokens[i + 1];
                    if (bound === "lowerbound" || bound === "upperbound") {
                        lowerbound = bound === "lowerbound";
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

    if (!scoreType || !pv.length || !Number.isFinite(depth) || depth <= 0 || !Number.isFinite(score)) return null;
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

class Engine {
    constructor(id) {
        this.id = id;
        this.proc = null;
        this.booted = false;
        this.name = "Stockfish";
        this.active = null;
        this.waiters = [];
        this.buffer = "";
        this.searchTimer = null;
        this.threads = THREADS_PER_ENGINE;
    }

    start() {
        if (this.proc) return Promise.resolve();
        this.proc = spawn(ENGINE_PATH, [], { stdio: ["pipe", "pipe", "pipe"] });
        this.proc.stdout.setEncoding("utf8");
        this.proc.stderr.setEncoding("utf8");
        this.proc.stdout.on("data", (chunk) => this.onData(chunk));
        this.proc.stderr.on("data", () => {});
        this.proc.on("exit", () => {
            this.proc = null;
            this.booted = false;
            this.failAll(new Error("Stockfish process exited"));
        });

        return (async () => {
            const uciDone = this.waitFor((line) => line === "uciok", 15000);
            this.send("uci");
            await uciDone;
            this.send(`setoption name Threads value ${THREADS_PER_ENGINE}`);
            this.send("setoption name Hash value 64");
            this.send("setoption name MultiPV value 1");
            this.send("setoption name Skill Level value 20");
            const readyDone = this.waitFor((line) => line === "readyok", 15000);
            this.send("isready");
            await readyDone;
            this.booted = true;
        })();
    }

    send(command) {
        if (!this.proc || !this.proc.stdin.writable) return;
        this.proc.stdin.write(command + "\n");
    }

    waitFor(predicate, timeoutMs) {
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.waiters = this.waiters.filter((w) => w.timer !== timer);
                reject(new Error("Engine timed out waiting for response"));
            }, timeoutMs);
            this.waiters.push({ predicate, resolve, reject, timer });
        });
    }

    onData(chunk) {
        this.buffer += chunk;
        let idx;
        while ((idx = this.buffer.indexOf("\n")) >= 0) {
            const line = this.buffer.slice(0, idx).trim();
            this.buffer = this.buffer.slice(idx + 1);
            if (line) this.onLine(line);
        }
    }

    onLine(line) {
        if (line.startsWith("id name ")) {
            this.name = line.slice(8).trim() || this.name;
        }
        if (this.waiters.length) {
            const remaining = [];
            for (const waiter of this.waiters) {
                if (waiter.predicate(line)) {
                    clearTimeout(waiter.timer);
                    waiter.resolve(line);
                } else {
                    remaining.push(waiter);
                }
            }
            this.waiters = remaining;
        }

        const active = this.active;
        if (!active) return;

        if (line.startsWith("info ")) {
            const parsed = parseInfo(line, active.side);
            if (!parsed || parsed.lowerbound) return;
            active.lines.set(parsed.multipv, parsed);
            active.maxDepth = Math.max(active.maxDepth, parsed.depth);
            const now = Date.now();
            if (active.onLines && now - active.lastEmit >= 60) {
                active.lastEmit = now;
                active.onLines(sortLines(active.lines));
            }
        } else if (line.startsWith("bestmove")) {
            if (this.searchTimer) {
                clearTimeout(this.searchTimer);
                this.searchTimer = null;
            }
            const parts = line.split(/\s+/);
            const best = parts[1] && parts[1] !== "(none)" ? parts[1] : undefined;
            const result = {
                fen: active.fen,
                lines: sortLines(active.lines),
                bestMove: best,
                depth: active.maxDepth
            };
            if (!result.lines.length && best) {
                result.lines.push({
                    multipv: 1,
                    depth: Math.max(1, active.maxDepth),
                    scoreType: "cp",
                    score: 0,
                    whiteType: "cp",
                    whiteScore: 0,
                    pv: [best]
                });
            }
            if (active.onLines && !active.cancelled) active.onLines(result.lines);
            this.active = null;
            active.resolve(result);
        }
    }

    async analyze({ fen, side, depth, multipv, movetime, threads, onLines, signal }) {
        await this.start();
        if (signal?.aborted) throw new Error("Aborted");
        if (this.active) throw new Error("Engine busy");
        const wantedThreads = Math.max(1, Math.min(CPU_THREADS, threads || THREADS_PER_ENGINE));
        if (wantedThreads !== this.threads) {
            this.threads = wantedThreads;
            this.send(`setoption name Threads value ${wantedThreads}`);
            const synced = this.waitFor((line) => line === "readyok", 5000);
            this.send("isready");
            await synced;
            if (signal?.aborted) throw new Error("Aborted");
        }
        this.send(`setoption name MultiPV value ${multipv}`);
        this.send(`position fen ${fen}`);

        return new Promise((resolve, reject) => {
            const active = {
                fen,
                side,
                lines: new Map(),
                maxDepth: 0,
                onLines,
                lastEmit: 0,
                cancelled: false,
                resolve,
                reject
            };
            this.active = active;
            let go = `go depth ${depth}`;
            if (movetime) go += ` movetime ${movetime}`;
            const limit = movetime ? Math.min(SEARCH_TIMEOUT_MS, movetime + 2500) : SEARCH_TIMEOUT_MS;
            if (this.searchTimer) clearTimeout(this.searchTimer);
            this.searchTimer = setTimeout(() => {
                this.searchTimer = null;
                if (this.active === active) {
                    log(`[engine ${this.id}] search watchdog hit after ${limit}ms (depth ${depth}) -> stop`);
                    this.send("stop");
                }
            }, limit);
            this.send(go);
        });
    }

    cancel() {
        if (!this.active) return;
        this.active.cancelled = true;
        this.send("stop");
    }

    failAll(err) {
        if (this.searchTimer) {
            clearTimeout(this.searchTimer);
            this.searchTimer = null;
        }
        for (const waiter of this.waiters) {
            clearTimeout(waiter.timer);
            waiter.reject(err);
        }
        this.waiters = [];
        if (this.active) {
            const active = this.active;
            this.active = null;
            active.reject(err);
        }
    }

    stop() {
        try {
            this.send("quit");
        } catch {
            // ignore
        }
        try {
            this.proc?.kill();
        } catch {
            // ignore
        }
    }
}

class Pool {
    constructor(size) {
        this.engines = Array.from({ length: size }, (_, i) => new Engine(i));
        this.idle = [...this.engines];
        this.waiting = [];
        this.inFlight = 0;
        this.initializing = Promise.all(this.engines.map((e) => e.start()));
    }

    get pending() {
        return this.waiting.length;
    }

    acquire(signal) {
        if (this.idle.length) return Promise.resolve(this.idle.pop());
        return new Promise((resolve, reject) => {
            const entry = { resolve, reject, signal, onAbort: null };
            if (signal) {
                entry.onAbort = () => {
                    const idx = this.waiting.indexOf(entry);
                    if (idx >= 0) this.waiting.splice(idx, 1);
                    reject(new Error("Aborted"));
                };
                if (signal.aborted) return entry.onAbort();
                signal.addEventListener("abort", entry.onAbort, { once: true });
            }
            this.waiting.push(entry);
        });
    }

    release(engine) {
        const next = this.waiting.shift();
        if (next) {
            if (next.signal && next.onAbort) next.signal.removeEventListener("abort", next.onAbort);
            next.resolve(engine);
        } else {
            this.idle.push(engine);
        }
    }

    async run(opts, signal) {
        const engine = await this.acquire(signal);
        if (signal && signal.aborted) {
            this.release(engine);
            throw new Error("Aborted");
        }
        this.inFlight++;
        const onAbort = () => engine.cancel();
        if (signal) signal.addEventListener("abort", onAbort, { once: true });
        try {
            const result = await engine.analyze({ ...opts, signal });
            if (signal && signal.aborted) throw new Error("Aborted");
            return result;
        } finally {
            this.inFlight--;
            if (signal) signal.removeEventListener("abort", onAbort);
            this.release(engine);
        }
    }

    async info() {
        await this.initializing;
        return {
            ok: true,
            engine: this.engines[0]?.name || "Stockfish",
            poolSize: this.engines.length,
            threadsPerEngine: THREADS_PER_ENGINE,
            reviewThreadsPerEngine: BATCH_THREADS,
            busy: this.inFlight,
            queued: this.waiting.length
        };
    }
}

const pool = new Pool(POOL_SIZE);

function clamp(value, min, max, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.round(n)));
}

function parseRequest(url) {
    const fen = (url.searchParams.get("fen") || "").trim();
    if (!fen || fen.length > 120) return { error: "Missing or invalid fen" };
    let chess;
    try {
        chess = new Chess(fen);
    } catch {
        return { error: "Invalid fen" };
    }
    const side = chess.turn();
    const depth = clamp(url.searchParams.get("depth"), 4, 22, 14);
    const multipv = clamp(url.searchParams.get("multipv"), 1, 5, 1);
    const movetimeRaw = url.searchParams.get("movetime");
    const movetime = movetimeRaw ? clamp(movetimeRaw, 100, 5000, undefined) : undefined;
    const stream = url.searchParams.get("stream") === "1" || (url.searchParams.get("stream") !== "0" && (url.searchParams.get("accept") || "").includes("text/event-stream"));
    const normalizedFen = chess.fen();
    return { fen: normalizedFen, side, depth, multipv, movetime, stream };
}

const CORS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Accept"
};

function sendJson(res, status, body) {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", ...CORS });
    res.end(JSON.stringify(body));
}

function parseBatchRequest(url) {
    const rawFens = url.searchParams.getAll("fen").map((fen) => fen.trim());
    if (!rawFens.length) return { error: "Missing fen" };
    if (rawFens.length > MAX_BATCH) return { error: `Too many positions (max ${MAX_BATCH})` };
    const depth = clamp(url.searchParams.get("depth"), 4, 22, 12);
    const multipv = clamp(url.searchParams.get("multipv"), 1, 5, 2);
    const items = [];
    for (const raw of rawFens) {
        if (!raw || raw.length > 120) {
            items.push({ error: "Invalid fen" });
            continue;
        }
        try {
            const chess = new Chess(raw);
            items.push({ fen: chess.fen(), side: chess.turn() });
        } catch {
            items.push({ error: "Invalid fen" });
        }
    }
    return { items, depth, multipv };
}

const server = createServer(async (req, res) => {
    if (req.method === "OPTIONS") {
        res.writeHead(204, CORS);
        res.end();
        return;
    }
    if (req.method !== "GET") {
        sendJson(res, 405, { error: "Method not allowed" });
        return;
    }

    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);

    if (url.pathname === "/health" || url.pathname === "/") {
        try {
            const info = await pool.info();
            sendJson(res, 200, { ...info, cacheEntries: cache.size });
        } catch (err) {
            sendJson(res, 500, { ok: false, error: err.message });
        }
        return;
    }

    if (url.pathname === "/analyze-batch") {
        const batch = parseBatchRequest(url);
        if (batch.error) {
            sendJson(res, 400, { error: batch.error });
            return;
        }
        res.writeHead(200, {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive",
            "X-Accel-Buffering": "no",
            ...CORS
        });
        res.write(`: husschess batch\n\n`);

        const controller = new AbortController();
        let finished = false;
        let closed = false;
        const startedAt = Date.now();
        res.on("close", () => {
            if (!finished) {
                closed = true;
                log(`[batch] client closed early after ${Date.now() - startedAt}ms (${batch.items.length} positions) -> abort`);
                controller.abort();
            }
        });

        const emit = (event, payload) => {
            if (closed || finished || res.writableEnded) return;
            res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
        };

        log(`[batch] start ${batch.depth}/${batch.multipv} positions=${batch.items.length} pool=${POOL_SIZE}×${BATCH_THREADS}`);
        await pool.initializing;

        let hits = 0;
        try {
            await Promise.all(
                batch.items.map(async (item, index) => {
                    if (item.error) {
                        emit("result", { index, result: null, error: item.error });
                        return;
                    }
                    const cached = cacheGet(item.fen, batch.depth, batch.multipv);
                    if (cached) {
                        hits++;
                        emit("result", { index, result: cached, cached: true });
                        return;
                    }
                    try {
                        const result = await pool.run(
                            {
                                fen: item.fen,
                                side: item.side,
                                depth: batch.depth,
                                multipv: batch.multipv,
                                threads: BATCH_THREADS
                            },
                            controller.signal
                        );
                        cacheSet(item.fen, batch.depth, batch.multipv, result);
                        emit("result", { index, result });
                    } catch (err) {
                        emit("result", { index, result: null, error: err.message || "Analysis failed" });
                    }
                })
            );
            if (!closed) {
                log(`[batch] done in ${Date.now() - startedAt}ms (${batch.items.length} positions, ${hits} cached)`);
                emit("done", { elapsedMs: Date.now() - startedAt, cached: hits });
            }
        } finally {
            finished = true;
            if (!res.writableEnded) res.end();
        }
        return;
    }

    if (url.pathname !== "/analyze") {
        sendJson(res, 404, { error: "Not found" });
        return;
    }

    const parsed = parseRequest(url);
    if (parsed.error) {
        sendJson(res, 400, { error: parsed.error });
        return;
    }
    if (pool.pending >= MAX_QUEUE) {
        sendJson(res, 429, { error: "Analysis queue is full, try again shortly." });
        return;
    }

    const controller = new AbortController();
    let finished = false;
    const startedAt = Date.now();
    const reqTag = `${parsed.depth}/${parsed.multipv}${parsed.stream ? "/sse" : ""} busy=${pool.inFlight} queued=${pool.pending}`;

    // A position already analysed at this depth is returned without touching the engine.
    const cached = parsed.movetime ? null : cacheGet(parsed.fen, parsed.depth, parsed.multipv);
    if (cached) {
        log(`[req] cache hit ${reqTag} ${parsed.fen.slice(0, 48)}`);
        if (parsed.stream) {
            res.writeHead(200, {
                "Content-Type": "text/event-stream; charset=utf-8",
                "Cache-Control": "no-cache, no-transform",
                Connection: "keep-alive",
                "X-Accel-Buffering": "no",
                ...CORS
            });
            res.write(`: husschess engine (cache)\n\n`);
            res.write(`event: lines\ndata: ${JSON.stringify(cached.lines)}\n\n`);
            res.write(`event: final\ndata: ${JSON.stringify(cached)}\n\n`);
        } else {
            sendJson(res, 200, cached);
        }
        res.end();
        return;
    }

    log(`[req] start ${reqTag} ${parsed.fen.slice(0, 48)}`);
    res.on("close", () => {
        if (!finished) {
            log(`[req] client closed early after ${Date.now() - startedAt}ms (${reqTag}) -> abort`);
            controller.abort();
        }
    });

    const onLines = parsed.stream
        ? (lines) => {
              if (finished || res.writableEnded) return;
              res.write(`event: lines\ndata: ${JSON.stringify(lines)}\n\n`);
          }
        : undefined;

    try {
        await pool.initializing;
        if (parsed.stream) {
            res.writeHead(200, {
                "Content-Type": "text/event-stream; charset=utf-8",
                "Cache-Control": "no-cache, no-transform",
                Connection: "keep-alive",
                "X-Accel-Buffering": "no",
                ...CORS
            });
            res.write(`: husschess engine\n\n`);
        }
        const result = await pool.run(
            {
                fen: parsed.fen,
                side: parsed.side,
                depth: parsed.depth,
                multipv: parsed.multipv,
                movetime: parsed.movetime,
                threads: THREADS_PER_ENGINE,
                onLines
            },
            controller.signal
        );
        finished = true;
        if (!parsed.movetime) cacheSet(parsed.fen, parsed.depth, parsed.multipv, result);
        log(`[req] done in ${Date.now() - startedAt}ms (${reqTag}) depth=${result.depth} lines=${result.lines.length}`);
        if (parsed.stream) {
            if (!res.writableEnded) {
                res.write(`event: final\ndata: ${JSON.stringify(result)}\n\n`);
                res.end();
            }
        } else {
            sendJson(res, 200, result);
        }
    } catch (err) {
        finished = true;
        log(`[req] error after ${Date.now() - startedAt}ms (${reqTag}): ${err.message}`);
        if (res.headersSent) {
            if (!res.writableEnded) {
                if (parsed.stream) {
                    res.write(`event: error\ndata: ${JSON.stringify({ error: err.message })}\n\n`);
                }
                res.end();
            }
        } else {
            sendJson(res, controller.signal.aborted ? 499 : 500, { error: err.message || "Analysis failed" });
        }
    }
});

pool.initializing
    .then(() => {
        server.listen(PORT, HOST, () => {
            console.log(`Husschess engine API listening on http://${HOST}:${PORT} (${pool.engines[0].name})`);
        });
    })
    .catch((err) => {
        console.error("Failed to start Stockfish:", err);
        process.exit(1);
    });

function shutdown() {
    for (const engine of pool.engines) engine.stop();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
