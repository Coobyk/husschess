import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { ExternalLink, Loader2 } from "./components/icons";
import type { Color, EngineLine, GameData, GameReport, GameMove, PositionEval, Settings } from "./types";
import {
    START_FEN,
    buildPgn,
    capturedList,
    gameFromPgn,
    getOpeningForGame,
    lookupOpening,
    materialForWhite,
    normalizeFenInput,
    sideToMove
} from "./lib/chessUtils";
import { buildReport, getKeyMoments, positionKey } from "./lib/analysis";
import { buildAnnotatedPgn } from "./lib/annotatedPgn";
import { RemoteEngine, analyzeBatch, type EngineInfo } from "./lib/engine";
import { fetchCloudEval, peekCloudEval, type CloudEvalResult } from "./lib/cloudEval";
import { playSound } from "./lib/sound";
import { readGameFromUrl, syncGameUrl } from "./lib/gameUrl";
import { getCachedReview, putCachedReview } from "./lib/reviewCache";
import { BoardArea } from "./components/BoardArea";
import { AnalysisPanel, ReviewProgressBar, type PanelTab, type ReviewProgress } from "./components/AnalysisPanel";
import { ChesscomHeader } from "./components/ChesscomHeader";
import { PasteBar } from "./components/PasteBar";
import { SettingsDialog } from "./components/SettingsDialog";
import { ShortcutsDialog } from "./components/ShortcutsDialog";

const SETTINGS_KEY = "husschess:settings:v2";
const LEGACY_SETTINGS_KEY = "husschess:settings:v1";
const REVIEW_DEPTH_MIGRATION_KEY = "husschess:review-depth-16:v1";
const REVIEW_DEPTH_18_KEY = "husschess:review-depth-18:v1";
const GAME_KEY = "husschess:last-game:v2";
const LEGACY_GAME_KEY = "husschess:last-game:v1";

const DEFAULT_SETTINGS: Settings = {
    showCoords: true,
    showLegal: true,
    animation: true,
    sound: true,
    showEvalBar: true,
    showBestArrow: true,
    showMoveBadges: true,
    engineEnabled: true,
    engineDepth: 16,
    engineLines: 2,
    reviewDepth: 18,
    explainBlunders: true,
    explainBrilliants: true
};

function loadSettings(): Settings {
    try {
        const raw = localStorage.getItem(SETTINGS_KEY) ?? localStorage.getItem(LEGACY_SETTINGS_KEY);
        if (!raw) return DEFAULT_SETTINGS;
        const parsed = JSON.parse(raw) as Partial<Settings>;
        const merged: Settings = { ...DEFAULT_SETTINGS, ...parsed };
        // One-time migration: earlier builds defaulted review depth to 14, then 12.
        // Move saved defaults up to 16 so review matches live analysis.
        if (localStorage.getItem(REVIEW_DEPTH_MIGRATION_KEY) !== "1") {
            localStorage.setItem(REVIEW_DEPTH_MIGRATION_KEY, "1");
            if (parsed.reviewDepth === 12 || parsed.reviewDepth === 14) merged.reviewDepth = 16;
        }
        // Deeper reviews classify moves more accurately, so lift the old 16 default once.
        if (localStorage.getItem(REVIEW_DEPTH_18_KEY) !== "1") {
            localStorage.setItem(REVIEW_DEPTH_18_KEY, "1");
            if (merged.reviewDepth === 16) merged.reviewDepth = 18;
        }
        return merged;
    } catch {
        return DEFAULT_SETTINGS;
    }
}

function emptyGame(): GameData {
    const headers = { White: "White", Black: "Black", Result: "*" };
    return {
        id: "game-start",
        startFen: START_FEN,
        moves: [],
        headers,
        result: "*",
        pgn: buildPgn(START_FEN, headers, []),
        source: "fen"
    };
}

function loadInitialGame(): GameData {
    try {
        // v1 could hold one of the old bundled sample games; drop it on sight.
        localStorage.removeItem(LEGACY_GAME_KEY);
        const raw = localStorage.getItem(GAME_KEY);
        if (raw) {
            const game = gameFromPgn(raw, "pgn");
            if (game.moves.length || game.startFen !== START_FEN) return game;
        }
    } catch {
        // fall through to an empty board
    }
    return emptyGame();
}

export default function App() {
    const [settings, setSettings] = useState<Settings>(() => loadSettings());
    const [game, setGame] = useState<GameData>(() => loadInitialGame());
    const [ply, setPly] = useState(0);
    const [orientation, setOrientation] = useState<Color>("w");
    const [panelTab, setPanelTab] = useState<PanelTab>("engine");
    const [report, setReport] = useState<GameReport | null>(null);
    const [reviewRunning, setReviewRunning] = useState(false);
    const [reviewProgress, setReviewProgress] = useState<ReviewProgress | null>(null);
    const [reviewError, setReviewError] = useState<string | null>(null);
    const [autoReplay, setAutoReplay] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [shortcutsOpen, setShortcutsOpen] = useState(false);
    const [sideFilter, setSideFilter] = useState<"both" | Color>("both");
    const [toast, setToast] = useState<string | null>(null);
    const [copiedFen, setCopiedFen] = useState(false);

    // Live engine state (server-side Stockfish on the VPS).
    const [liveLines, setLiveLines] = useState<EngineLine[]>([]);
    const [liveSearching, setLiveSearching] = useState(false);
    const [engineInfo, setEngineInfo] = useState<EngineInfo | null>(null);
    const [engineError, setEngineError] = useState<string | null>(null);
    const liveEngineRef = useRef<RemoteEngine | null>(null);
    const reviewEngineRef = useRef<RemoteEngine | null>(null);
    const reviewAbortRef = useRef<AbortController | null>(null);
    const reviewGenRef = useRef(0);
    const evalCacheRef = useRef<Map<string, PositionEval>>(new Map());
    const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const showToast = useCallback((msg: string) => {
        setToast(msg);
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        toastTimerRef.current = setTimeout(() => setToast(null), 2600);
    }, []);

    // Persist settings & apply the selected interface skin.
    useEffect(() => {
        try {
            localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
        } catch {
            // ignore storage errors
        }
    }, [settings]);

    useEffect(() => {
        document.documentElement.dataset.ui = "chesscom";
        const meta = document.querySelector('meta[name="theme-color"]');
        if (meta) meta.setAttribute("content", "#262421");
    }, []);

    // Persist the last game, but never an untouched starting board.
    useEffect(() => {
        try {
            if (!game.moves.length && game.startFen === START_FEN) {
                localStorage.removeItem(GAME_KEY);
                return;
            }
            localStorage.setItem(GAME_KEY, game.pgn);
        } catch {
            // ignore
        }
    }, [game.pgn, game.moves.length, game.startFen]);

    const currentFen = useMemo(() => (ply === 0 ? game.startFen : game.moves[ply - 1].fenAfter), [game, ply]);
    const currentMove = ply > 0 ? game.moves[ply - 1] : null;
    const lastMove = useMemo(() => (currentMove ? { from: currentMove.from, to: currentMove.to } : null), [currentMove]);
    const gameKeySafe = positionKey(currentFen);

    const updateSettings = useCallback((patch: Partial<Settings>) => {
        setSettings((prev) => ({ ...prev, ...patch }));
    }, []);

    const getLiveEngine = useCallback(() => {
        if (!liveEngineRef.current) {
            liveEngineRef.current = new RemoteEngine("live");
        }
        return liveEngineRef.current;
    }, []);

    // Initialize engine info once.
    useEffect(() => {
        let mounted = true;
        const engine = getLiveEngine();
        engine
            .init()
            .then((info) => {
                if (mounted) setEngineInfo(info);
            })
            .catch((err) => {
                if (mounted) setEngineError((err as Error).message || "Could not reach the analysis server");
            });
        return () => {
            mounted = false;
        };
    }, [getLiveEngine]);

    useEffect(() => {
        return () => {
            reviewAbortRef.current?.abort();
            liveEngineRef.current?.destroy();
            reviewEngineRef.current?.destroy();
        };
    }, []);

    // Live analysis effect — runs whenever the position or settings change.
    useEffect(() => {
        if (!settings.engineEnabled || reviewRunning) {
            setLiveSearching(false);
            return;
        }
        let cancelled = false;
        let cloudSettled = false;
        const cacheKey = `${gameKeySafe}|${settings.engineDepth}|${settings.engineLines}`;
        const cloudCached = peekCloudEval(currentFen, settings.engineLines);
        if (cloudCached && cloudCached.depth >= settings.engineDepth && cloudCached.lines.length >= settings.engineLines) {
            evalCacheRef.current.set(cacheKey, cloudCached);
            setLiveLines(cloudCached.lines.slice(0, settings.engineLines));
            setLiveSearching(false);
            setEngineError(null);
            return;
        }
        const cached = evalCacheRef.current.get(cacheKey);
        if (cached) {
            setLiveLines(cached.lines.slice(0, settings.engineLines));
            setLiveSearching(false);
            setEngineError(null);
            return;
        }
        // A finished review has already evaluated this position; reuse it instead of
        // starting the engine over every time you step through the game.
        const reviewed =
            report?.positions[gameKeySafe] ??
            evalCacheRef.current.get(`${gameKeySafe}|${settings.reviewDepth}|2`);
        if (reviewed) {
            setLiveLines(reviewed.lines.slice(0, settings.engineLines));
            setLiveSearching(false);
            setEngineError(null);
            return;
        }
        if (cloudCached) {
            setLiveLines(cloudCached.lines.slice(0, settings.engineLines));
        } else {
            setLiveLines([]);
        }

        const engine = getLiveEngine();
        const cloudAbort = new AbortController();

        // Start the cloud-cache lookup immediately; the VPS stream runs alongside it.
        // Live lookups are prioritized ahead of any review prefetch queue.
        fetchCloudEval(currentFen, settings.engineLines, cloudAbort.signal, true)
            .then((cloud) => {
                if (cancelled || cloudSettled || cloud.status !== "ok") return;
                const cloudEval = cloud.eval;
                if (!cloudEval || cloudEval.depth < settings.engineDepth || cloudEval.lines.length < settings.engineLines) return;
                cloudSettled = true;
                evalCacheRef.current.set(cacheKey, cloudEval);
                setLiveLines(cloudEval.lines.slice(0, settings.engineLines));
                setLiveSearching(false);
                setEngineError(null);
                engine.stop();
            })
            .catch(() => {});

        const timer = setTimeout(async () => {
            if (cancelled || cloudSettled) return;
            setLiveSearching(true);
            setEngineError(null);
            try {
                const res = await engine.analyze(
                    currentFen,
                    { depth: settings.engineDepth, multipv: settings.engineLines },
                    (lines) => {
                        if (!cancelled && !cloudSettled) setLiveLines(lines);
                    }
                );
                if (cancelled || cloudSettled) return;
                if (res) {
                    evalCacheRef.current.set(cacheKey, res);
                    setLiveLines(res.lines);
                    setEngineInfo(engine.status);
                }
            } catch (err) {
                if (!cancelled && !cloudSettled) setEngineError((err as Error).message || "Engine error");
            } finally {
                if (!cancelled && !cloudSettled) setLiveSearching(false);
            }
        }, 80);

        return () => {
            cancelled = true;
            clearTimeout(timer);
            cloudAbort.abort();
            engine.stop();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [currentFen, gameKeySafe, settings.engineEnabled, settings.engineDepth, settings.engineLines, settings.reviewDepth, reviewRunning, report]);

    const cancelReview = useCallback(() => {
        reviewGenRef.current++;
        reviewAbortRef.current?.abort();
        reviewEngineRef.current?.stop();
        setReviewRunning(false);
        setReviewProgress(null);
    }, []);

    const applyReport = useCallback((rep: GameReport) => {
        for (const [key, pos] of Object.entries(rep.positions)) {
            evalCacheRef.current.set(`${key}|${rep.depth}|2`, pos);
        }
        setReport(rep);
        setReviewError(null);
        setPanelTab("report");
    }, []);

    const startReview = useCallback(
        (targetGame: GameData, depthOverride?: number) => {
            if (!targetGame.moves.length) {
                showToast("Only games with moves can be fully analysed.");
                return;
            }
            const depth = depthOverride ?? settings.reviewDepth;
            reviewGenRef.current++;
            const gen = reviewGenRef.current;
            reviewEngineRef.current?.stop();
            reviewAbortRef.current?.abort();
            const controller = new AbortController();
            reviewAbortRef.current = controller;

            setReport(null);
            setReviewError(null);
            setReviewRunning(true);
            setPanelTab("report");
            setAutoReplay(false);
            const total = targetGame.moves.length + 1;
            setReviewProgress({ done: 0, total });

            const engine = new RemoteEngine("review");
            reviewEngineRef.current = engine;

            (async () => {
                // A report computed earlier in this browser loads instantly, even offline.
                const browserCached = await getCachedReview(targetGame.pgn, depth);
                if (gen !== reviewGenRef.current) return;
                if (browserCached) {
                    applyReport(browserCached);
                    setReviewRunning(false);
                    setReviewProgress(null);
                    controller.abort();
                    if (reviewAbortRef.current === controller) reviewAbortRef.current = null;
                    engine.destroy();
                    if (reviewEngineRef.current === engine) reviewEngineRef.current = null;
                    playSound("notify", settings.sound);
                    return;
                }

                const fens = [targetGame.startFen, ...targetGame.moves.map((m) => m.fenAfter)];
                const positions: Record<string, PositionEval> = {};
                const keysInOrder = fens.map(positionKey);
                const uniqueFens = new Map<string, string>();
                const pliesByKey = new Map<string, number>();
                for (let i = 0; i < fens.length; i++) {
                    const key = keysInOrder[i];
                    if (!uniqueFens.has(key)) uniqueFens.set(key, fens[i]);
                    pliesByKey.set(key, (pliesByKey.get(key) ?? 0) + 1);
                }
                const uniqueKeys = [...uniqueFens.keys()];

                let donePlies = 0;
                const resolved = new Set<string>();
                const markResolved = (key: string, res: PositionEval) => {
                    if (resolved.has(key)) return;
                    resolved.add(key);
                    positions[key] = res;
                    donePlies += pliesByKey.get(key) ?? 1;
                    setReviewProgress({ done: donePlies, total, lastEval: res.lines[0] ?? null });
                };

                // Warm from the per-session evaluation cache first.
                const pending: string[] = [];
                for (const key of uniqueKeys) {
                    const cached = evalCacheRef.current.get(`${key}|${depth}|2`);
                    if (cached) markResolved(key, cached);
                    else pending.push(key);
                }

                // Look up Lichess cloud evaluations a few positions ahead. Keep going while
                // the game is in the cloud database; stop at the first miss/rate-limit so the
                // rest of the game falls straight through to the VPS engine instead of waiting.
                const cloudMiss: CloudEvalResult = { status: "miss", eval: null };
                const cloudAbort = new AbortController();
                controller.signal.addEventListener("abort", () => cloudAbort.abort(), { once: true });
                const cloudQueue = pending.slice();
                const cloudPromises = new Map<string, Promise<CloudEvalResult>>();
                let cloudStopped = false;
                let cloudActive = 0;
                const stopCloud = () => {
                    if (cloudStopped) return;
                    cloudStopped = true;
                    cloudAbort.abort();
                    for (const key of cloudQueue) cloudPromises.set(key, Promise.resolve(cloudMiss));
                    cloudQueue.length = 0;
                };
                const startCloud = () => {
                    if (cloudStopped) return;
                    while (!cloudStopped && cloudActive < 4 && cloudQueue.length) {
                        const key = cloudQueue.shift()!;
                        cloudActive++;
                        const promise = fetchCloudEval(uniqueFens.get(key)!, 2, cloudAbort.signal).then((cloud) => {
                            cloudActive--;
                            const usable =
                                cloud.status === "ok" &&
                                !!cloud.eval &&
                                cloud.eval.depth >= depth &&
                                cloud.eval.lines.length >= 2;
                            if (usable) startCloud();
                            else stopCloud();
                            return cloud;
                        });
                        cloudPromises.set(key, promise);
                    }
                };
                startCloud();
                // Cloud hits resolve in tens of milliseconds; give the opening positions a brief
                // window so the batch below only covers what the cloud database does not know.
                if (cloudPromises.size) {
                    const cloudSettled = new Promise<void>((resolve) => {
                        const poll = () => {
                            if (cloudStopped || (cloudActive === 0 && !cloudQueue.length)) resolve();
                            else setTimeout(poll, 10);
                        };
                        poll();
                    });
                    await Promise.race([cloudSettled, new Promise((resolve) => setTimeout(resolve, 500))]);
                }
                if (gen !== reviewGenRef.current) return;

                const engineKeys: string[] = [];
                for (const key of pending) {
                    if (resolved.has(key)) continue;
                    const cloudEval = peekCloudEval(uniqueFens.get(key)!, 2);
                    if (cloudEval && cloudEval.depth >= depth && cloudEval.lines.length >= 2) {
                        markResolved(key, cloudEval);
                    } else {
                        engineKeys.push(key);
                    }
                }

                try {
                    if (engineKeys.length) {
                        await engine.init();
                        if (gen === reviewGenRef.current) setEngineInfo(engine.status);
                        const BATCH_SIZE = 24;
                        const chunks: string[][] = [];
                        for (let i = 0; i < engineKeys.length; i += BATCH_SIZE) {
                            chunks.push(engineKeys.slice(i, i + BATCH_SIZE));
                        }
                        await Promise.all(
                            chunks.map((chunk) =>
                                analyzeBatch(
                                    chunk.map((key) => uniqueFens.get(key)!),
                                    {
                                        depth,
                                        multipv: 2,
                                        signal: controller.signal,
                                        onResult: (index, res) => {
                                            if (gen !== reviewGenRef.current) return;
                                            const key = chunk[index];
                                            if (!key || !res) return;
                                            evalCacheRef.current.set(`${key}|${depth}|2`, res);
                                            markResolved(key, res);
                                        }
                                    }
                                )
                            )
                        );
                    }
                    if (gen === reviewGenRef.current) {
                        const rep = buildReport(targetGame, positions, depth);
                        setReport(rep);
                        void putCachedReview(targetGame.pgn, depth, rep);
                        playSound("notify", settings.sound);
                    }
                } catch (err) {
                    if (gen === reviewGenRef.current) {
                        setReviewError((err as Error).message || "Analysis failed.");
                    }
                } finally {
                    controller.abort();
                    if (reviewAbortRef.current === controller) reviewAbortRef.current = null;
                    engine.destroy();
                    if (reviewEngineRef.current === engine) reviewEngineRef.current = null;
                    if (gen === reviewGenRef.current) {
                        setReviewRunning(false);
                        setReviewProgress(null);
                    }
                }
            })();
        },
        [settings.reviewDepth, settings.sound, showToast, applyReport]
    );

    const replaceGame = useCallback(
        (next: GameData, nextPly = 0) => {
            cancelReview();
            setGame(next);
            setPly(nextPly);
            setReport(null);
            setReviewError(null);
            setAutoReplay(false);
        },
        [cancelReview]
    );

    const loadGameFromImport = useCallback(
        (loaded: GameData) => {
            replaceGame(loaded, 0);
            setOrientation("w");
            if (loaded.moves.length > 0) {
                setTimeout(() => startReview(loaded), 30);
            } else {
                setPanelTab("engine");
            }
        },
        [replaceGame, startReview]
    );

    // Header wordmark: back to the empty start page, dropping the loaded game.
    const resetToStart = useCallback(() => {
        replaceGame(emptyGame(), 0);
        setOrientation("w");
        setPanelTab("engine");
        setLiveLines([]);
        setEngineError(null);
        try {
            localStorage.removeItem(GAME_KEY);
        } catch {
            // ignore storage errors
        }
    }, [replaceGame]);

    // Restore a game that was put in the URL, and keep the URL in step afterwards.
    const [urlReady, setUrlReady] = useState(false);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                const fromUrl = await readGameFromUrl();
                if (!cancelled && fromUrl) {
                    replaceGame(fromUrl.game, fromUrl.ply);
                    if (fromUrl.game.moves.length) setTimeout(() => startReview(fromUrl.game), 30);
                }
            } finally {
                if (!cancelled) setUrlReady(true);
            }
        })();
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        if (!urlReady) return;
        const hasGame = game.moves.length > 0 || game.startFen !== START_FEN;
        void syncGameUrl(hasGame ? game : null, ply);
    }, [urlReady, game.pgn, game.moves.length, game.startFen, ply]);

    const loadFen = useCallback(
        (fen: string) => {
            const normalized = normalizeFenInput(fen);
            const custom: GameData = {
                id: `game-${Date.now()}`,
                startFen: normalized,
                moves: [],
                headers: { White: "White", Black: "Black", Result: "*" },
                result: "*",
                pgn: buildPgn(normalized, { White: "White", Black: "Black", Result: "*" }, []),
                source: "fen"
            };
            replaceGame(custom, 0);
            setOrientation("w");
            setPanelTab("engine");
        },
        [replaceGame]
    );

    // Auto replay playback.
    useEffect(() => {
        if (!autoReplay) return;
        if (ply >= game.moves.length) {
            setAutoReplay(false);
            return;
        }
        const interval = setInterval(() => {
            setPly((p) => {
                if (p >= game.moves.length) {
                    setAutoReplay(false);
                    return p;
                }
                return p + 1;
            });
        }, 850);
        return () => clearInterval(interval);
    }, [autoReplay, ply, game.moves.length]);

    const goToPly = useCallback(
        (next: number) => {
            setAutoReplay(false);
            setPly(Math.max(0, Math.min(game.moves.length, next)));
        },
        [game.moves.length]
    );

    const keyMomentPlies = useMemo(() => {
        if (!report) return [];
        return getKeyMoments(report, sideFilter === "both" ? undefined : sideFilter).map((m) => m.moveIndex + 1);
    }, [report, sideFilter]);

    const prevKeyMomentPly = useMemo(() => {
        for (let i = keyMomentPlies.length - 1; i >= 0; i--) {
            if (keyMomentPlies[i] < ply) return keyMomentPlies[i];
        }
        return null;
    }, [keyMomentPlies, ply]);

    const nextKeyMomentPly = useMemo(() => keyMomentPlies.find((p) => p > ply) ?? null, [keyMomentPlies, ply]);

    const appendMove = useCallback(
        (from: string, to: string, promotion?: string): boolean => {
            const before = currentFen;
            let chess: Chess;
            let applied;
            try {
                chess = new Chess(before);
                applied = chess.move({ from, to, promotion });
            } catch {
                return false;
            }
            if (!applied) return false;

            // If the exact next move of the game is played, just advance the cursor.
            const existingNext = game.moves[ply];
            if (existingNext && existingNext.from === from && existingNext.to === to && (existingNext.promotion ?? undefined) === (promotion ?? undefined)) {
                setAutoReplay(false);
                setPly(ply + 1);
                return true;
            }

            const prefix = game.moves.slice(0, ply);
            const after = chess.fen();
            const moveNumber = parseInt(before.split(/\s+/)[5] || "1", 10) || 1;
            const newMove: GameMove = {
                san: applied.san,
                from: applied.from,
                to: applied.to,
                promotion: applied.promotion,
                color: applied.color as Color,
                piece: applied.piece,
                captured: applied.captured,
                flags: applied.flags,
                fenBefore: before,
                fenAfter: after,
                moveNumber,
                isCheck: chess.inCheck(),
                isMate: chess.isCheckmate()
            };
            const newMoves = [...prefix, newMove];
            const headers = { ...game.headers };
            const nextGame: GameData = {
                ...game,
                id: `game-${Date.now()}`,
                moves: newMoves,
                pgn: buildPgn(game.startFen, headers, newMoves),
                source: "pgn"
            };
            cancelReview();
            setGame(nextGame);
            setPly(newMoves.length);
            setReport(null);
            setReviewError(null);
            setAutoReplay(false);
            if (ply < game.moves.length && !reviewRunning) {
                showToast("Variation added — later moves were replaced.");
            }
            if (chess.isCheckmate()) playSound("end", settings.sound);
            else if (chess.inCheck()) playSound("check", settings.sound);
            return true;
        },
        [currentFen, game, ply, cancelReview, reviewRunning, settings.sound, showToast]
    );

    const handlePlayUci = useCallback(
        (uci: string) => {
            if (!uci || uci.length < 4) return;
            appendMove(uci.slice(0, 2), uci.slice(2, 4), uci.length > 4 ? uci[4] : undefined);
        },
        [appendMove]
    );

    // Keyboard navigation.
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const target = e.target as HTMLElement | null;
            if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) return;
            if (settingsOpen || shortcutsOpen) return;
            switch (e.key) {
                case "ArrowLeft":
                    e.preventDefault();
                    goToPly(ply - 1);
                    break;
                case "ArrowRight":
                    e.preventDefault();
                    goToPly(ply + 1);
                    break;
                case "Home":
                    e.preventDefault();
                    goToPly(0);
                    break;
                case "End":
                    e.preventDefault();
                    goToPly(game.moves.length);
                    break;
                case "[":
                    e.preventDefault();
                    if (prevKeyMomentPly !== null) goToPly(prevKeyMomentPly);
                    break;
                case "]":
                    e.preventDefault();
                    if (nextKeyMomentPly !== null) goToPly(nextKeyMomentPly);
                    break;
                case " ":
                    e.preventDefault();
                    if (game.moves.length) {
                        if (autoReplay) setAutoReplay(false);
                        else {
                            if (ply >= game.moves.length) setPly(0);
                            setAutoReplay(true);
                        }
                    }
                    break;
                case "?":
                    e.preventDefault();
                    setShortcutsOpen(true);
                    break;
                case "c":
                    e.preventDefault();
                    void copyFen();
                    break;
                case "C":
                    e.preventDefault();
                    void copyPgn();
                    break;
                case "f":
                case "F":
                    setOrientation((o) => (o === "w" ? "b" : "w"));
                    break;
                default:
                    break;
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ply, game.moves.length, goToPly, settingsOpen, shortcutsOpen, prevKeyMomentPly, nextKeyMomentPly, autoReplay]);

    async function copyFen() {
        try {
            await navigator.clipboard.writeText(currentFen);
            setCopiedFen(true);
            setTimeout(() => setCopiedFen(false), 1600);
            showToast("FEN copied to clipboard");
        } catch {
            showToast("Couldn't copy FEN");
        }
    }

    async function copyPgn() {
        try {
            await navigator.clipboard.writeText(game.pgn);
            showToast("PGN copied to clipboard");
        } catch {
            showToast("Couldn't copy PGN");
        }
    }

    const downloadPgn = () => {
        try {
            const annotated = report ? buildAnnotatedPgn(game, report) : game.pgn;
            const blob = new Blob([annotated], { type: "application/x-chess-pgn" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = report ? "husschess-game-annotated.pgn" : "husschess-game.pgn";
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
        } catch {
            showToast("Couldn't download PGN");
        }
    };

    const topColor: Color = orientation === "w" ? "b" : "w";
    const bottomColor: Color = orientation === "w" ? "w" : "b";
    const captured = useMemo(() => capturedList(currentFen), [currentFen]);
    const material = useMemo(() => materialForWhite(currentFen), [currentFen]);

    const playerFor = (color: Color) => {
        const key = color === "w" ? "White" : "Black";
        const eloKey = color === "w" ? "WhiteElo" : "BlackElo";
        return {
            color,
            name: game.headers[key] || (color === "w" ? "White" : "Black"),
            rating: game.headers[eloKey] || undefined,
            captured: color === "w" ? captured.b : captured.w,
            advantage: color === "w" ? Math.max(0, material) : Math.max(0, -material)
        };
    };

    const topPlayer = playerFor(topColor);
    const bottomPlayer = playerFor(bottomColor);

    const liveTop = liveLines[0] ?? null;
    const reportPosForFen = report?.positions[gameKeySafe];
    const cachedTop = reportPosForFen?.lines[0] ?? null;
    const evalTop = liveTop ?? cachedTop;
    const evalType = evalTop?.whiteType ?? "cp";
    const evalScore = evalTop?.whiteScore ?? 0;

    const bestArrow = useMemo(() => {
        if (!settings.engineEnabled || !settings.showBestArrow || reviewRunning || !liveTop) return null;
        const uci = liveTop.pv[0];
        if (!uci || uci.length < 4) return null;
        return { from: uci.slice(0, 2), to: uci.slice(2, 4), color: "#f6c343" };
    }, [settings.engineEnabled, settings.showBestArrow, reviewRunning, liveTop]);

    const openingName = useMemo(() => {
        if (lookupOpening(currentFen)) {
            const found = lookupOpening(currentFen)!;
            return `${found.eco} · ${found.name}`;
        }
        return getOpeningForGame(game) ?? "Starting position";
    }, [currentFen, game]);

    const classificationMark = useMemo(() => {
        if (!report || ply === 0 || !settings.showMoveBadges) return null;
        const analysis = report.moves[ply - 1];
        if (!analysis) return null;
        if (sideFilter !== "both" && currentMove && currentMove.color !== sideFilter) return null;
        if (analysis.classification === "book" || analysis.classification === "forced") return null;
        return { square: currentMove!.to, classification: analysis.classification };
    }, [report, ply, currentMove, settings.showMoveBadges, sideFilter]);

    const turn = sideToMove(currentFen);
    const inCheck = useMemo(() => {
        try {
            return new Chess(currentFen).inCheck();
        } catch {
            return false;
        }
    }, [currentFen]);

    const progressPct = reviewProgress && reviewProgress.total > 0 ? Math.round((reviewProgress.done / reviewProgress.total) * 100) : 0;
    const emptyState = game.moves.length === 0 && game.startFen === START_FEN;

    return (
        <div className="app ui-chesscom">
            <ChesscomHeader
                panelTab={panelTab}
                onSelectTab={setPanelTab}
                onOpenSettings={() => setSettingsOpen(true)}
                onHome={resetToStart}
                minimal={emptyState}
            />

            <main className="cc-main">
                {emptyState ? (
                    <div className="cc-empty">
                        <h1>Analyse a game</h1>
                        <p>Paste a Lichess link, type a username, or drop in a PGN or FEN — everything is detected.</p>
                        <PasteBar onLoadGame={loadGameFromImport} onLoadFen={loadFen} />
                    </div>
                ) : null}
                {!emptyState && reviewRunning && reviewProgress && (
                    <div className="cc-analyze-progress">
                        <ReviewProgressBar progress={reviewProgress} onCancel={cancelReview} />
                    </div>
                )}
                {!emptyState && <PasteBar onLoadGame={loadGameFromImport} onLoadFen={loadFen} />}
                {!emptyState && (
                <div className="cc-layout">
                    <BoardArea
                        fen={currentFen}
                        orientation={orientation}
                        lastMove={lastMove}
                        bestArrow={bestArrow}
                        classificationMark={classificationMark}
                        showCoords={settings.showCoords}
                        showLegal={settings.showLegal}
                        animation={settings.animation}
                        showEvalBar={settings.showEvalBar}
                        onMove={appendMove}
                        onPieceSound={(kind) => playSound(kind, settings.sound)}
                        evalType={evalType}
                        evalScore={evalScore}
                        topPlayer={topPlayer}
                        bottomPlayer={bottomPlayer}
                        turn={turn}
                        inCheck={inCheck}
                        ply={ply}
                        totalMoves={game.moves.length}
                        autoReplay={autoReplay}
                        onFirst={() => goToPly(0)}
                        onPrev={() => goToPly(ply - 1)}
                        onNext={() => goToPly(ply + 1)}
                        onLast={() => goToPly(game.moves.length)}
                        onToggleReplay={() => {
                            if (autoReplay) {
                                setAutoReplay(false);
                            } else {
                                if (ply >= game.moves.length) setPly(0);
                                setAutoReplay(true);
                            }
                        }}
                        onFlip={() => setOrientation((o) => (o === "w" ? "b" : "w"))}
                        onCopyFen={copyFen}
                        onCopyPgn={copyPgn}
                        onDownloadPgn={downloadPgn}
                        onPrevKeyMoment={() => {
                            if (prevKeyMomentPly !== null) goToPly(prevKeyMomentPly);
                        }}
                        onNextKeyMoment={() => {
                            if (nextKeyMomentPly !== null) goToPly(nextKeyMomentPly);
                        }}
                        hasPrevKeyMoment={prevKeyMomentPly !== null}
                        hasNextKeyMoment={nextKeyMomentPly !== null}
                    />

                    <AnalysisPanel
                        panelTab={panelTab}
                        onSelectTab={setPanelTab}
                        game={game}
                        openingName={openingName}
                        report={report}
                        ply={ply}
                        onSelectPly={goToPly}
                        fen={currentFen}
                        lines={liveLines}
                        searching={liveSearching}
                        engineEnabled={settings.engineEnabled}
                        engineDepth={settings.engineDepth}
                        engineLines={settings.engineLines}
                        engineInfo={engineInfo}
                        engineError={engineError}
                        onToggleEngine={(v) => updateSettings({ engineEnabled: v })}
                        onDepthChange={(d) => updateSettings({ engineDepth: d })}
                        onMultiPvChange={(n) => updateSettings({ engineLines: n })}
                        onPlayUci={handlePlayUci}
                        reviewDepth={settings.reviewDepth}
                        onReviewDepthChange={(d) => updateSettings({ reviewDepth: d })}
                        explainBlunders={settings.explainBlunders}
                        explainBrilliants={settings.explainBrilliants}
                        reviewRunning={reviewRunning}
                        reviewError={reviewError}
                        onStartReview={() => startReview(game)}
                        onCancelReview={cancelReview}
                        sideFilter={sideFilter}
                        onSideFilterChange={setSideFilter}
                    />
                </div>
                )}
            </main>

            <footer className="cc-footer">
                <div className="footer-inner">
                    <span>
                        Husschess — free chess analysis powered by{" "}
                        <a href="https://stockfishchess.org/" target="_blank" rel="noreferrer noopener">
                            Stockfish <ExternalLink size={11} />
                        </a>{" "}
                        running on the VPS.
                    </span>
                    <span className="footer-hint">
                        <kbd>←</kbd> <kbd>→</kbd> navigate · <kbd>F</kbd> flip board · <kbd>?</kbd> shortcuts
                    </span>
                </div>
            </footer>

            <SettingsDialog open={settingsOpen} settings={settings} engineInfo={engineInfo} onChange={updateSettings} onClose={() => setSettingsOpen(false)} />
            <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

            {toast && <div className="toast">{toast}</div>}
            {reviewRunning && panelTab !== "report" && (
                <button type="button" className="floating-progress" onClick={() => setPanelTab("report")}>
                    <Loader2 size={15} className="spin" /> Reviewing game… {progressPct}%
                </button>
            )}
        </div>
    );
}
