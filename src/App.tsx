import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import {
    BarChart3,
    BookOpen,
    ChevronFirst,
    ChevronLast,
    ChevronLeft,
    ChevronRight,
    Clipboard,
    Cpu,
    Download,
    ExternalLink,
    FlipVertical2,
    Github,
    LineChart as LineChartIcon,
    ListOrdered,
    Loader2,
    Pause,
    Play,
    Search,
    Settings as SettingsIcon,
    Sparkles,
    Upload,
    X
} from "lucide-react";
import type { Color, EngineLine, GameData, GameReport, GameMove, PositionEval, Settings } from "./types";
import {
    START_FEN,
    buildPgn,
    capturedList,
    formatEval,
    gameFromPgn,
    getOpeningForGame,
    lookupOpening,
    materialForWhite,
    normalizeFenInput,
    sideToMove
} from "./lib/chessUtils";
import { buildReport, positionKey } from "./lib/analysis";
import { StockfishEngine } from "./lib/engine";
import { playSound } from "./lib/sound";
import { EXAMPLE_GAMES } from "./data/examples";
import { Board } from "./components/Board";
import { EvalBar } from "./components/EvalBar";
import { EnginePanel } from "./components/EnginePanel";
import { MoveList } from "./components/MoveList";
import { ReportPanel } from "./components/ReportPanel";
import { ExplorerPanel } from "./components/ExplorerPanel";
import { ImportDialog } from "./components/ImportDialog";
import { SettingsDialog } from "./components/SettingsDialog";
import { EditorWorkspace } from "./components/EditorWorkspace";
import { PlayWorkspace } from "./components/PlayWorkspace";
import { PlayerBar } from "./components/PlayerBar";

const SETTINGS_KEY = "husschess:settings:v1";
const GAME_KEY = "husschess:last-game:v1";

const DEFAULT_SETTINGS: Settings = {
    appTheme: "dark",
    boardTheme: "emerald",
    showCoords: true,
    showLegal: true,
    animation: true,
    sound: true,
    engineEnabled: true,
    engineDepth: 16,
    engineLines: 2,
    reviewDepth: 14
};

function loadSettings(): Settings {
    try {
        const raw = localStorage.getItem(SETTINGS_KEY);
        if (!raw) return DEFAULT_SETTINGS;
        const parsed = JSON.parse(raw) as Partial<Settings>;
        return { ...DEFAULT_SETTINGS, ...parsed };
    } catch {
        return DEFAULT_SETTINGS;
    }
}

function loadInitialGame(): GameData {
    try {
        const raw = localStorage.getItem(GAME_KEY);
        if (raw) {
            const game = gameFromPgn(raw, "pgn");
            if (game.moves.length || game.startFen !== START_FEN) return game;
        }
    } catch {
        // fall through to example
    }
    return gameFromPgn(EXAMPLE_GAMES[0].pgn, "example");
}

type Mode = "analyze" | "play" | "editor";
type PanelTab = "engine" | "report" | "moves" | "explorer";

interface ReviewProgress {
    done: number;
    total: number;
    lastEval?: EngineLine | null;
}

export default function App() {
    const [mode, setMode] = useState<Mode>("analyze");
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
    const [importOpen, setImportOpen] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [toast, setToast] = useState<string | null>(null);
    const [copiedFen, setCopiedFen] = useState(false);

    // Live engine state
    const [liveLines, setLiveLines] = useState<EngineLine[]>([]);
    const [liveSearching, setLiveSearching] = useState(false);
    const [engineInfo, setEngineInfo] = useState<{ multi: boolean; threads: number } | null>(null);
    const [engineError, setEngineError] = useState<string | null>(null);
    const liveEngineRef = useRef<StockfishEngine | null>(null);
    const reviewEngineRef = useRef<StockfishEngine | null>(null);
    const reviewGenRef = useRef(0);
    const evalCacheRef = useRef<Map<string, PositionEval>>(new Map());
    const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const showToast = useCallback((msg: string) => {
        setToast(msg);
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        toastTimerRef.current = setTimeout(() => setToast(null), 2600);
    }, []);

    // Persist settings & apply theme.
    useEffect(() => {
        try {
            localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
        } catch {
            // ignore storage errors
        }
    }, [settings]);

    useEffect(() => {
        const root = document.documentElement;
        root.dataset.theme = settings.appTheme;
        root.dataset.board = settings.boardTheme;
        const meta = document.querySelector('meta[name="theme-color"]');
        if (meta) meta.setAttribute("content", settings.appTheme === "light" ? "#f4f6fb" : "#0b0f14");
    }, [settings.appTheme, settings.boardTheme]);

    // Persist the last game.
    useEffect(() => {
        try {
            localStorage.setItem(GAME_KEY, game.pgn);
        } catch {
            // ignore
        }
    }, [game.pgn]);

    const currentFen = useMemo(() => (ply === 0 ? game.startFen : game.moves[ply - 1].fenAfter), [game, ply]);
    const currentMove = ply > 0 ? game.moves[ply - 1] : null;
    const lastMove = useMemo(() => (currentMove ? { from: currentMove.from, to: currentMove.to } : null), [currentMove]);
    const gameKeySafe = positionKey(currentFen);

    const updateSettings = useCallback((patch: Partial<Settings>) => {
        setSettings((prev) => ({ ...prev, ...patch }));
    }, []);

    const getLiveEngine = useCallback(() => {
        if (!liveEngineRef.current) {
            liveEngineRef.current = new StockfishEngine("live");
        }
        return liveEngineRef.current;
    }, []);

    // Initialize live engine info once.
    useEffect(() => {
        let mounted = true;
        const engine = getLiveEngine();
        engine
            .init()
            .then(() => {
                if (mounted) setEngineInfo({ multi: engine.isMulti, threads: engine.threads });
            })
            .catch((err) => {
                if (mounted) setEngineError((err as Error).message || "Could not load Stockfish");
            });
        return () => {
            mounted = false;
        };
    }, [getLiveEngine]);

    useEffect(() => {
        return () => {
            liveEngineRef.current?.destroy();
            reviewEngineRef.current?.destroy();
        };
    }, []);

    // Live analysis effect — runs whenever the position, settings or mode changes.
    useEffect(() => {
        if (mode !== "analyze" || !settings.engineEnabled || reviewRunning) {
            liveEngineRef.current?.stop();
            setLiveSearching(false);
            return;
        }
        let cancelled = false;
        const cacheKey = `${gameKeySafe}|${settings.engineDepth}|${settings.engineLines}`;
        const cached = evalCacheRef.current.get(cacheKey);
        if (cached) {
            setLiveLines(cached.lines.slice(0, settings.engineLines));
        } else if (report?.positions[gameKeySafe]) {
            setLiveLines(report.positions[gameKeySafe].lines.slice(0, settings.engineLines));
        } else {
            setLiveLines([]);
        }

        const engine = getLiveEngine();
        const timer = setTimeout(async () => {
            if (cancelled) return;
            setLiveSearching(true);
            setEngineError(null);
            try {
                const res = await engine.analyze(
                    currentFen,
                    { depth: settings.engineDepth, multipv: settings.engineLines },
                    (lines) => {
                        if (!cancelled) setLiveLines(lines);
                    }
                );
                if (cancelled) return;
                if (res) {
                    evalCacheRef.current.set(cacheKey, res);
                    setLiveLines(res.lines);
                    setEngineInfo({ multi: engine.isMulti, threads: engine.threads });
                }
            } catch (err) {
                if (!cancelled) setEngineError((err as Error).message || "Engine error");
            } finally {
                if (!cancelled) setLiveSearching(false);
            }
        }, 90);

        return () => {
            cancelled = true;
            clearTimeout(timer);
            engine.stop();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mode, currentFen, gameKeySafe, settings.engineEnabled, settings.engineDepth, settings.engineLines, reviewRunning]);

    const cancelReview = useCallback(() => {
        reviewGenRef.current++;
        reviewEngineRef.current?.stop();
        setReviewRunning(false);
        setReviewProgress(null);
    }, []);

    const startReview = useCallback(
        (targetGame: GameData, depthOverride?: number) => {
            if (!targetGame.moves.length) {
                showToast("Only games with moves can be fully analysed.");
                return;
            }
            const depth = depthOverride ?? settings.reviewDepth;
            // Invalidate any previous review
            reviewGenRef.current++;
            reviewEngineRef.current?.stop();
            const gen = reviewGenRef.current;

            setReport(null);
            setReviewError(null);
            setReviewRunning(true);
            setPanelTab("report");
            setAutoReplay(false);
            const total = targetGame.moves.length + 1;
            setReviewProgress({ done: 0, total });

            const engine = new StockfishEngine("review");
            reviewEngineRef.current = engine;

            (async () => {
                const fens = [targetGame.startFen, ...targetGame.moves.map((m) => m.fenAfter)];
                const positions: Record<string, PositionEval> = {};
                try {
                    await engine.init();
                    for (let i = 0; i < fens.length; i++) {
                        if (gen !== reviewGenRef.current) break;
                        const fen = fens[i];
                        const key = positionKey(fen);
                        if (positions[key]) {
                            setReviewProgress({ done: i + 1, total });
                            continue;
                        }
                        const cacheKey = `${key}|${depth}|2`;
                        let res = evalCacheRef.current.get(cacheKey);
                        if (!res) {
                            res = (await engine.analyze(fen, { depth, multipv: 2 })) ?? undefined;
                            if (res) evalCacheRef.current.set(cacheKey, res);
                        }
                        if (gen !== reviewGenRef.current) break;
                        if (!res) continue;
                        positions[key] = res;
                        setReviewProgress({ done: i + 1, total, lastEval: res.lines[0] ?? null });
                    }
                    if (gen === reviewGenRef.current) {
                        const rep = buildReport(targetGame, positions, depth);
                        setReport(rep);
                        playSound("notify", settings.sound);
                    }
                } catch (err) {
                    if (gen === reviewGenRef.current) {
                        setReviewError((err as Error).message || "Analysis failed.");
                    }
                } finally {
                    engine.destroy();
                    if (reviewEngineRef.current === engine) reviewEngineRef.current = null;
                    if (gen === reviewGenRef.current) {
                        setReviewRunning(false);
                        setReviewProgress(null);
                    }
                }
            })();
        },
        [settings.reviewDepth, settings.sound, showToast]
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
            setMode("analyze");
            setOrientation("w");
            setImportOpen(false);
            if (loaded.moves.length > 0) {
                // Start full-game review immediately since the user asked to analyse it.
                setTimeout(() => startReview(loaded), 30);
            } else {
                setPanelTab("engine");
            }
        },
        [replaceGame, startReview]
    );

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
                source: "editor"
            };
            replaceGame(custom, 0);
            setMode("analyze");
            setOrientation(sideToMove(normalized) === "w" ? "w" : "w");
            setPanelTab("engine");
            setImportOpen(false);
        },
        [replaceGame]
    );

    // Auto replay playback.
    useEffect(() => {
        if (!autoReplay || mode !== "analyze") return;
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
    }, [autoReplay, mode, ply, game.moves.length]);

    const goToPly = useCallback(
        (next: number) => {
            setAutoReplay(false);
            setPly(Math.max(0, Math.min(game.moves.length, next)));
        },
        [game.moves.length]
    );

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

    const handleBoardMove = useCallback(
        (from: string, to: string, promotion?: string) => {
            if (mode !== "analyze") return false;
            return appendMove(from, to, promotion);
        },
        [mode, appendMove]
    );

    const handlePlayUci = useCallback(
        (uci: string) => {
            if (mode !== "analyze" || !uci || uci.length < 4) return;
            appendMove(uci.slice(0, 2), uci.slice(2, 4), uci.length > 4 ? uci[4] : undefined);
        },
        [mode, appendMove]
    );

    const analyzePlayedGame = useCallback(
        (played: GameData) => {
            replaceGame(played, 0);
            setMode("analyze");
            setOrientation("w");
            setPanelTab("report");
            setTimeout(() => startReview(played), 30);
        },
        [replaceGame, startReview]
    );

    const switchMode = useCallback(
        (next: Mode) => {
            if (next === mode) return;
            cancelReview();
            setAutoReplay(false);
            setMode(next);
            setImportOpen(false);
        },
        [mode, cancelReview]
    );

    // Keyboard navigation.
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const target = e.target as HTMLElement | null;
            if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) return;
            if (importOpen || settingsOpen) return;
            if (mode !== "analyze") return;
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
    }, [mode, ply, game.moves.length, goToPly, importOpen, settingsOpen]);

    const copyFen = async () => {
        try {
            await navigator.clipboard.writeText(currentFen);
            setCopiedFen(true);
            setTimeout(() => setCopiedFen(false), 1600);
            showToast("FEN copied to clipboard");
        } catch {
            showToast("Couldn't copy FEN");
        }
    };

    const downloadPgn = () => {
        try {
            const blob = new Blob([game.pgn], { type: "application/x-chess-pgn" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = "husschess-game.pgn";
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
        if (mode !== "analyze" || !settings.engineEnabled || reviewRunning || !liveTop) return null;
        const uci = liveTop.pv[0];
        if (!uci || uci.length < 4) return null;
        return { from: uci.slice(0, 2), to: uci.slice(2, 4), color: "#f6c343" };
    }, [mode, settings.engineEnabled, reviewRunning, liveTop]);

    const openingName = useMemo(() => {
        if (lookupOpening(currentFen)) {
            const found = lookupOpening(currentFen)!;
            return `${found.eco} · ${found.name}`;
        }
        return getOpeningForGame(game);
    }, [currentFen, game]);

    const classificationMark = useMemo(() => {
        if (!report || ply === 0) return null;
        const analysis = report.moves[ply - 1];
        if (!analysis) return null;
        if (analysis.classification === "book" || analysis.classification === "forced") return null;
        return { square: currentMove!.to, classification: analysis.classification };
    }, [report, ply, currentMove]);

    const turn = sideToMove(currentFen);
    const inCheck = useMemo(() => {
        try {
            return new Chess(currentFen).inCheck();
        } catch {
            return false;
        }
    }, [currentFen]);

    const progressPct = reviewProgress && reviewProgress.total > 0 ? Math.round((reviewProgress.done / reviewProgress.total) * 100) : 0;

    return (
        <div className="app">
            <header className="topbar">
                <div className="topbar-inner">
                    <button type="button" className="brand" onClick={() => switchMode("analyze")}>
                        <img src="/icon.svg" alt="" className="brand-icon" />
                        <span className="brand-text">
                            <span className="brand-name">Husschess</span>
                            <span className="brand-sub">Chess Analysis</span>
                        </span>
                    </button>

                    <nav className="main-nav" aria-label="Main">
                        <button type="button" className={mode === "analyze" ? "active" : ""} onClick={() => switchMode("analyze")}>
                            <LineChartIcon size={17} /> <span>Analyze</span>
                        </button>
                        <button type="button" className={mode === "play" ? "active" : ""} onClick={() => switchMode("play")}>
                            <Cpu size={17} /> <span>Play</span>
                        </button>
                        <button type="button" className={mode === "editor" ? "active" : ""} onClick={() => switchMode("editor")}>
                            <Sparkles size={17} /> <span>Editor</span>
                        </button>
                    </nav>

                    <div className="topbar-actions">
                        {mode === "analyze" && (
                            <button type="button" className="btn btn-primary btn-sm" onClick={() => setImportOpen(true)}>
                                <Upload size={15} /> <span>Import</span>
                            </button>
                        )}
                        <button type="button" className="icon-btn topbar-icon" onClick={() => setSettingsOpen(true)} title="Settings" aria-label="Settings">
                            <SettingsIcon size={19} />
                        </button>
                        <a className="icon-btn topbar-icon" href="https://github.com/Coobyk/husschess" target="_blank" rel="noreferrer noopener" title="Source on GitHub" aria-label="GitHub repository">
                            <Github size={19} />
                        </a>
                    </div>
                </div>
            </header>

            <main className="main-container">
                {mode === "analyze" && (
                    <div className="analysis-layout">
                        <section className="board-column">
                            <PlayerBar
                                name={topPlayer.name}
                                rating={topPlayer.rating}
                                color={topColor}
                                captured={topPlayer.captured}
                                materialAdvantage={topPlayer.advantage}
                                isActive={turn === topColor}
                            />
                            <div className="board-row">
                                <EvalBar type={evalType} whiteScore={evalScore} orientation={orientation} />
                                <div className="board-shell">
                                    <Board
                                        fen={currentFen}
                                        orientation={orientation}
                                        lastMove={lastMove}
                                        onMove={handleBoardMove}
                                        bestArrow={bestArrow}
                                        classificationMark={classificationMark}
                                        showCoords={settings.showCoords}
                                        showLegal={settings.showLegal}
                                        animation={settings.animation}
                                        onPieceSound={(kind) => playSound(kind, settings.sound)}
                                    />
                                </div>
                            </div>
                            <PlayerBar
                                name={bottomPlayer.name}
                                rating={bottomPlayer.rating}
                                color={bottomColor}
                                captured={bottomPlayer.captured}
                                materialAdvantage={bottomPlayer.advantage}
                                isActive={turn === bottomColor}
                                rightSlot={
                                    inCheck ? (
                                        <span className="check-badge">Check</span>
                                    ) : null
                                }
                            />

                            <div className="board-controls">
                                <div className="controls-group">
                                    <button type="button" className="ctrl-btn" onClick={() => goToPly(0)} disabled={ply === 0} title="First move (Home)">
                                        <ChevronFirst size={19} />
                                    </button>
                                    <button type="button" className="ctrl-btn" onClick={() => goToPly(ply - 1)} disabled={ply === 0} title="Previous move (←)">
                                        <ChevronLeft size={19} />
                                    </button>
                                    <button type="button" className="ctrl-btn" onClick={() => goToPly(ply + 1)} disabled={ply >= game.moves.length} title="Next move (→)">
                                        <ChevronRight size={19} />
                                    </button>
                                    <button type="button" className="ctrl-btn" onClick={() => goToPly(game.moves.length)} disabled={ply >= game.moves.length} title="Last move (End)">
                                        <ChevronLast size={19} />
                                    </button>
                                    <button
                                        type="button"
                                        className={`ctrl-btn ${autoReplay ? "ctrl-btn-active" : ""}`}
                                        onClick={() => {
                                            if (autoReplay) {
                                                setAutoReplay(false);
                                            } else {
                                                if (ply >= game.moves.length) setPly(0);
                                                setAutoReplay(true);
                                            }
                                        }}
                                        disabled={game.moves.length === 0}
                                        title={autoReplay ? "Pause replay" : "Replay game"}
                                    >
                                        {autoReplay ? <Pause size={18} /> : <Play size={18} />}
                                    </button>
                                    <span className="controls-divider" />
                                    <button type="button" className="ctrl-btn" onClick={() => setOrientation((o) => (o === "w" ? "b" : "w"))} title="Flip board (F)">
                                        <FlipVertical2 size={18} />
                                    </button>
                                    <button type="button" className="ctrl-btn" onClick={copyFen} title="Copy FEN">
                                        {copiedFen ? <Clipboard size={18} /> : <Clipboard size={18} />}
                                    </button>
                                    <button type="button" className="ctrl-btn" onClick={downloadPgn} title="Download PGN">
                                        <Download size={18} />
                                    </button>
                                </div>
                                <div className="move-counter">
                                    {ply} / {game.moves.length}
                                </div>
                            </div>
                        </section>

                        <aside className="side-column">
                            <div className="analysis-action-card">
                                <div className="analysis-action-top">
                                    <div className="game-title-block">
                                        <div className="game-title-line">
                                            {game.headers.Event && game.headers.Event !== "Husschess Analysis" ? (
                                                <span className="game-event" title={game.headers.Event}>
                                                    {game.headers.Event}
                                                </span>
                                            ) : (
                                                <span className="game-event">Position analysis</span>
                                            )}
                                            {game.headers.Result && game.headers.Result !== "*" && (
                                                <span className="result-chip">{game.headers.Result}</span>
                                            )}
                                        </div>
                                        <div className="game-opening-line">
                                            {openingName ? (
                                                <>
                                                    <BookOpen size={13} /> <span>{openingName}</span>
                                                </>
                                            ) : (
                                                <span className="muted">Custom position</span>
                                            )}
                                        </div>
                                    </div>
                                    <div className="analysis-action-buttons">
                                        <select
                                            className="depth-select"
                                            value={settings.reviewDepth}
                                            onChange={(e) => updateSettings({ reviewDepth: Number(e.target.value) })}
                                            title="Review depth"
                                            disabled={reviewRunning}
                                        >
                                            <option value={10}>Fast · 10</option>
                                            <option value={12}>Quick · 12</option>
                                            <option value={14}>Balanced · 14</option>
                                            <option value={16}>Strong · 16</option>
                                            <option value={18}>Deep · 18</option>
                                        </select>
                                        {reviewRunning ? (
                                            <button type="button" className="btn btn-danger" onClick={cancelReview}>
                                                <X size={16} /> Cancel
                                            </button>
                                        ) : (
                                            <button
                                                type="button"
                                                className="btn btn-primary analyze-btn"
                                                onClick={() => startReview(game)}
                                                disabled={!game.moves.length}
                                                title={game.moves.length ? "Run full game review" : "Load a game with moves first"}
                                            >
                                                <Sparkles size={16} /> {report ? "Re-analyze" : "Analyze game"}
                                            </button>
                                        )}
                                    </div>
                                </div>
                                {reviewRunning && reviewProgress && (
                                    <div className="review-progress">
                                        <div className="review-progress-info">
                                            <span>
                                                <Loader2 size={14} className="spin" /> Analysing position {reviewProgress.done} of{" "}
                                                {reviewProgress.total}
                                                {reviewProgress.lastEval ? (
                                                    <span className={`progress-eval ${reviewProgress.lastEval.whiteScore >= 0 ? "eval-pos" : "eval-neg"}`}>
                                                        {formatEval(reviewProgress.lastEval.whiteType, reviewProgress.lastEval.whiteScore)}
                                                    </span>
                                                ) : null}
                                            </span>
                                            <span>{progressPct}%</span>
                                        </div>
                                        <div className="progress-track">
                                            <div className="progress-fill" style={{ width: `${progressPct}%` }} />
                                        </div>
                                    </div>
                                )}
                                {reviewError && <div className="alert alert-error">{reviewError}</div>}
                            </div>

                            <div className="panel side-panel">
                                <div className="panel-tabs" role="tablist">
                                    <button type="button" role="tab" aria-selected={panelTab === "engine"} className={panelTab === "engine" ? "active" : ""} onClick={() => setPanelTab("engine")}>
                                        <Cpu size={16} /> <span>Engine</span>
                                    </button>
                                    <button type="button" role="tab" aria-selected={panelTab === "report"} className={panelTab === "report" ? "active" : ""} onClick={() => setPanelTab("report")}>
                                        <BarChart3 size={16} /> <span>Report</span>
                                        {reviewRunning && <span className="tab-dot pulse" />}
                                    </button>
                                    <button type="button" role="tab" aria-selected={panelTab === "moves"} className={panelTab === "moves" ? "active" : ""} onClick={() => setPanelTab("moves")}>
                                        <ListOrdered size={16} /> <span>Moves</span>
                                    </button>
                                    <button type="button" role="tab" aria-selected={panelTab === "explorer"} className={panelTab === "explorer" ? "active" : ""} onClick={() => setPanelTab("explorer")}>
                                        <BookOpen size={16} /> <span>Explorer</span>
                                    </button>
                                </div>
                                <div className="panel-body">
                                    {panelTab === "engine" && (
                                        <EnginePanel
                                            fen={currentFen}
                                            lines={liveLines}
                                            searching={liveSearching}
                                            enabled={settings.engineEnabled}
                                            depth={settings.engineDepth}
                                            multiPv={settings.engineLines}
                                            engineInfo={engineInfo}
                                            error={engineError}
                                            onToggle={(v) => updateSettings({ engineEnabled: v })}
                                            onDepthChange={(d) => updateSettings({ engineDepth: d })}
                                            onMultiPvChange={(n) => updateSettings({ engineLines: n })}
                                            onPlayUci={handlePlayUci}
                                        />
                                    )}
                                    {panelTab === "report" && (
                                        <ReportPanel game={game} report={report} currentPly={ply} onSelectPly={goToPly} />
                                    )}
                                    {panelTab === "moves" && (
                                        <MoveList game={game} ply={ply} report={report} onSelectPly={goToPly} />
                                    )}
                                    {panelTab === "explorer" && <ExplorerPanel fen={currentFen} onPlayUci={handlePlayUci} />}
                                </div>
                            </div>
                        </aside>
                    </div>
                )}

                {mode === "play" && <PlayWorkspace settings={settings} onAnalyzeGame={analyzePlayedGame} />}
                {mode === "editor" && (
                    <EditorWorkspace
                        settings={settings}
                        onAnalyzeFen={(fen) => {
                            loadFen(fen);
                        }}
                    />
                )}
            </main>

            <footer className="footer">
                <div className="footer-inner">
                    <span>
                        Husschess — free chess analysis powered by{" "}
                        <a href="https://stockfishchess.org/" target="_blank" rel="noreferrer noopener">
                            Stockfish 17.1 <ExternalLink size={11} />
                        </a>
                        . Everything runs in your browser.
                    </span>
                    <span className="footer-hint">
                        <kbd>←</kbd> <kbd>→</kbd> navigate · <kbd>F</kbd> flip board
                    </span>
                </div>
            </footer>

            <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} onLoadGame={loadGameFromImport} onLoadFen={loadFen} />
            <SettingsDialog open={settingsOpen} settings={settings} engineInfo={engineInfo} onChange={updateSettings} onClose={() => setSettingsOpen(false)} />

            {toast && <div className="toast">{toast}</div>}
            {mode === "analyze" && reviewRunning && panelTab !== "report" && (
                <button type="button" className="floating-progress" onClick={() => setPanelTab("report")}>
                    <Loader2 size={15} className="spin" /> Reviewing game… {progressPct}%
                </button>
            )}
        </div>
    );
}
