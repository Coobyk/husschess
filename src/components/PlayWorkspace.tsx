import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import {
    Bot,
    Cpu,
    FlipVertical2,
    Lightbulb,
    Loader2,
    Play,
    RotateCcw,
    Search,
    Swords,
    Undo2,
    User
} from "lucide-react";
import type { Color, GameData, GameMove, Settings } from "../types";
import { START_FEN, gameFromPgn, makeGameFromMoves, materialForWhite, uciToSan } from "../lib/chessUtils";
import { StockfishEngine } from "../lib/engine";
import { playSound } from "../lib/sound";
import { Board } from "./Board";
import { MoveList } from "./MoveList";

interface Props {
    settings: Settings;
    onAnalyzeGame: (game: GameData) => void;
}

interface Level {
    name: string;
    skill: number;
    depth: number;
    movetime: number;
}

const LEVELS: Level[] = [
    { name: "Beginner", skill: 0, depth: 1, movetime: 80 },
    { name: "Novice", skill: 2, depth: 2, movetime: 120 },
    { name: "Casual", skill: 4, depth: 3, movetime: 180 },
    { name: "Club player", skill: 7, depth: 4, movetime: 280 },
    { name: "Intermediate", skill: 9, depth: 6, movetime: 400 },
    { name: "Advanced", skill: 11, depth: 8, movetime: 550 },
    { name: "Strong", skill: 13, depth: 10, movetime: 750 },
    { name: "Expert", skill: 15, depth: 12, movetime: 1000 },
    { name: "Master", skill: 17, depth: 14, movetime: 1400 },
    { name: "Maximum", skill: 20, depth: 16, movetime: 1900 }
];

interface GameResult {
    headline: string;
    detail: string;
    code: string;
}

function buildGameMove(chessBefore: Chess, beforeFen: string, applied: ReturnType<Chess["move"]>): GameMove {
    const pieceChar = chessBefore.get(applied.from as never) as { type: string } | undefined;
    return {
        san: applied.san,
        from: applied.from,
        to: applied.to,
        promotion: applied.promotion,
        color: applied.color as Color,
        piece: applied.piece || pieceChar?.type || "p",
        captured: applied.captured,
        flags: applied.flags,
        fenBefore: beforeFen,
        fenAfter: chessBefore.fen(),
        moveNumber: parseInt(beforeFen.split(/\s+/)[5] || "1", 10) || 1,
        isCheck: chessBefore.inCheck(),
        isMate: chessBefore.isCheckmate()
    };
}

function capturedFromFen(fen: string): { w: string[]; b: string[] } {
    // Basic captured-piece tracking from current FEN.
    const initial: Record<string, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 };
    const counts: Record<string, number> = {};
    for (const ch of fen.split(" ")[0]) {
        if (/[a-zA-Z]/.test(ch)) {
            const color = ch === ch.toUpperCase() ? "w" : "b";
            const key = color + ch.toLowerCase();
            counts[key] = (counts[key] ?? 0) + 1;
        }
    }
    const missing = (color: Color) => {
        const out: string[] = [];
        for (const type of ["q", "r", "b", "n", "p"]) {
            const lost = Math.max(0, initial[type] - (counts[color + type] ?? 0));
            for (let i = 0; i < lost; i++) out.push(type);
        }
        return out;
    };
    return { w: missing("w"), b: missing("b") };
}

export function PlayWorkspace({ settings, onAnalyzeGame }: Props) {
    const [setupColor, setSetupColor] = useState<"w" | "b" | "random">("w");
    const [level, setLevel] = useState(4);
    const [activeLevel, setActiveLevel] = useState(4);
    const [playerColor, setPlayerColor] = useState<Color>("w");
    const [orientation, setOrientation] = useState<Color>("w");
    const [fen, setFen] = useState(START_FEN);
    const [moves, setMoves] = useState<GameMove[]>([]);
    const [thinking, setThinking] = useState(false);
    const [phase, setPhase] = useState<"playing" | "over">("playing");
    const [result, setResult] = useState<GameResult | null>(null);
    const [hint, setHint] = useState<{ from: string; to: string; san: string; evalText: string } | null>(null);
    const [hintLoading, setHintLoading] = useState(false);
    const [engineError, setEngineError] = useState<string | null>(null);

    const engineRef = useRef<StockfishEngine | null>(null);
    const aiGenRef = useRef(0);
    const movesRef = useRef<GameMove[]>([]);
    movesRef.current = moves;
    const fenRef = useRef(fen);
    fenRef.current = fen;

    const getEngine = useCallback(() => {
        if (!engineRef.current) engineRef.current = new StockfishEngine("play");
        return engineRef.current;
    }, []);

    useEffect(() => {
        getEngine()
            .init()
            .catch((err) => setEngineError((err as Error).message || "Failed to load Stockfish"));
        return () => {
            aiGenRef.current++;
            engineRef.current?.destroy();
            engineRef.current = null;
        };
    }, [getEngine]);

    const soundOn = settings.sound;

    const startNewGame = useCallback(
        (colorChoice: "w" | "b" | "random" = setupColor, lvl: number = level) => {
            aiGenRef.current++;
            engineRef.current?.stop();
            const chosen: Color = colorChoice === "random" ? (Math.random() < 0.5 ? "w" : "b") : colorChoice;
            setPlayerColor(chosen);
            setOrientation(chosen);
            setActiveLevel(lvl);
            setFen(START_FEN);
            setMoves([]);
            setThinking(false);
            setPhase("playing");
            setResult(null);
            setHint(null);
            setHintLoading(false);
            playSound("start", soundOn);
        },
        [setupColor, level, soundOn]
    );

    // Start the first game automatically.
    useEffect(() => {
        startNewGame("w", 4);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const finishIfOver = useCallback(
        (chess: Chess): boolean => {
            if (chess.isCheckmate()) {
                const whiteWon = chess.turn() === "b";
                const winnerColor: Color = whiteWon ? "w" : "b";
                const youWin = winnerColor === playerColor;
                const code = whiteWon ? "1-0" : "0-1";
                setResult({
                    headline: youWin ? "You win! 🎉" : "Stockfish wins",
                    detail: `Checkmate · ${code}`,
                    code
                });
                setPhase("over");
                setHint(null);
                playSound("end", soundOn);
                return true;
            }
            if (chess.isStalemate()) {
                setResult({ headline: "Draw", detail: "Stalemate · ½–½", code: "1/2-1/2" });
                setPhase("over");
                setHint(null);
                playSound("end", soundOn);
                return true;
            }
            if (chess.isInsufficientMaterial()) {
                setResult({ headline: "Draw", detail: "Insufficient material · ½–½", code: "1/2-1/2" });
                setPhase("over");
                setHint(null);
                playSound("end", soundOn);
                return true;
            }
            if (chess.isDraw()) {
                setResult({ headline: "Draw", detail: "Draw by repetition or 50-move rule · ½–½", code: "1/2-1/2" });
                setPhase("over");
                setHint(null);
                playSound("end", soundOn);
                return true;
            }
            return false;
        },
        [playerColor, soundOn]
    );

    const applyMove = useCallback(
        (from: string, to: string, promotion: string | undefined, playBaseSound: boolean): boolean => {
            const before = fenRef.current;
            const chess = new Chess(before);
            let applied;
            try {
                applied = chess.move({ from, to, promotion });
            } catch {
                return false;
            }
            if (!applied) return false;
            const move = buildGameMove(chess, before, applied);
            const nextMoves = [...movesRef.current, move];
            movesRef.current = nextMoves;
            setMoves(nextMoves);
            setFen(chess.fen());
            setHint(null);

            if (playBaseSound) {
                const kind = applied.flags.includes("k") || applied.flags.includes("q")
                    ? "castle"
                    : applied.captured
                      ? "capture"
                      : "move";
                playSound(kind, soundOn);
            }
            if (!finishIfOver(chess)) {
                if (chess.inCheck()) playSound("check", soundOn);
            }
            return true;
        },
        [finishIfOver, soundOn]
    );

    const turn = useMemo(() => new Chess(fen).turn() as Color, [fen]);
    const gameOverNow = phase === "over";
    const isPlayerTurn = phase === "playing" && !thinking && turn === playerColor;

    // Engine reply.
    useEffect(() => {
        if (phase !== "playing") return;
        const chess = new Chess(fen);
        if (chess.isGameOver()) return;
        if (chess.turn() === playerColor) return;

        const gen = ++aiGenRef.current;
        let cancelled = false;
        const lv = LEVELS[activeLevel - 1];
        setThinking(true);
        setHint(null);

        const timer = setTimeout(async () => {
            try {
                const engine = getEngine();
                await engine.init();
                const res = await engine.analyze(fen, {
                    skill: lv.skill,
                    depth: lv.depth,
                    movetime: lv.movetime
                });
                if (cancelled || gen !== aiGenRef.current || !res) return;
                const uci = res.bestMove;
                let from = uci?.slice(0, 2);
                let to = uci?.slice(2, 4);
                let promotion = uci && uci.length > 4 ? uci[4] : undefined;
                const check = new Chess(fen);
                const legal = check.moves({ verbose: true });
                if (!from || !to || !legal.some((m) => m.from === from && m.to === to && (m.promotion ?? undefined) === promotion)) {
                    const pick = legal[Math.floor(Math.random() * legal.length)];
                    if (!pick) return;
                    from = pick.from;
                    to = pick.to;
                    promotion = pick.promotion;
                }
                if (gen !== aiGenRef.current) return;
                setThinking(false);
                applyMove(from, to, promotion, true);
            } catch (err) {
                if (!cancelled) {
                    setEngineError((err as Error).message || "Engine error");
                    setThinking(false);
                }
            }
        }, 260);

        return () => {
            cancelled = true;
            clearTimeout(timer);
            if (gen === aiGenRef.current) engineRef.current?.stop();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fen, phase, playerColor, activeLevel]);

    const onUserMove = (from: string, to: string, promotion?: string): boolean => {
        if (!isPlayerTurn) return false;
        if (new Chess(fen).turn() !== playerColor) return false;
        return applyMove(from, to, promotion, false);
    };

    const undo = () => {
        if (!moves.length) return;
        aiGenRef.current++;
        engineRef.current?.stop();
        setThinking(false);
        setHint(null);
        let arr = [...moves];
        while (arr.length > 0) {
            arr.pop();
            const chess = new Chess(START_FEN);
            for (const m of arr) {
                try {
                    chess.move({ from: m.from, to: m.to, promotion: m.promotion });
                } catch {
                    break;
                }
            }
            if (arr.length === 0 || (chess.turn() as Color) === playerColor) {
                movesRef.current = arr;
                setMoves(arr);
                setFen(chess.fen());
                setPhase("playing");
                setResult(null);
                return;
            }
        }
    };

    const requestHint = async () => {
        if (!isPlayerTurn || hintLoading) return;
        setHintLoading(true);
        setEngineError(null);
        try {
            const engine = getEngine();
            await engine.init();
            if (thinking) return;
            const fenAtRequest = fen;
            const res = await engine.analyze(fen, { depth: 14, movetime: 900, multipv: 1, skill: 20 });
            if (!res?.bestMove || fenRef.current !== fenAtRequest) return;
            const from = res.bestMove.slice(0, 2);
            const to = res.bestMove.slice(2, 4);
            const san = uciToSan(fen, res.bestMove) || res.bestMove;
            const line = res.lines[0];
            let evalText = "";
            if (line) {
                if (line.whiteType === "mate") evalText = `${line.whiteScore > 0 ? "+" : "−"}M${Math.abs(line.whiteScore)}`;
                else evalText = `${line.whiteScore >= 0 ? "+" : "−"}${Math.abs(line.whiteScore / 100).toFixed(1)}`;
            }
            setHint({ from, to, san, evalText });
        } catch (err) {
            setEngineError((err as Error).message || "Couldn't compute a hint");
        } finally {
            setHintLoading(false);
        }
    };

    const resign = () => {
        if (phase !== "playing") return;
        aiGenRef.current++;
        engineRef.current?.stop();
        setThinking(false);
        const youAreWhite = playerColor === "w";
        setResult({
            headline: "You resigned",
            detail: `Stockfish wins · ${youAreWhite ? "0-1" : "1-0"}`,
            code: youAreWhite ? "0-1" : "1-0"
        });
        setPhase("over");
        setHint(null);
    };

    const exportedGame: GameData = useMemo(() => {
        const youName = "You";
        const botName = `Stockfish (Level ${activeLevel} · ${LEVELS[activeLevel - 1].name})`;
        const headers: Record<string, string> =
            playerColor === "w"
                ? { White: youName, Black: botName, Result: result?.code ?? "*" }
                : { White: botName, Black: youName, Result: result?.code ?? "*" };
        return makeGameFromMoves(START_FEN, moves, headers, "play");
    }, [moves, playerColor, activeLevel, result]);

    const analyzeGame = () => {
        if (!moves.length) return;
        // Rebuild PGN text from parsed game data for consistency.
        const withPgn = gameFromPgn(exportedGame.pgn, "play");
        onAnalyzeGame(withPgn);
    };

    const captured = useMemo(() => capturedFromFen(fen), [fen]);
    const material = materialForWhite(fen);
    const topColor: Color = orientation === "w" ? "b" : "w";
    const bottomColor: Color = orientation === "w" ? "w" : "b";
    const nameFor = (color: Color) => (color === playerColor ? "You" : `Stockfish · L${activeLevel} ${LEVELS[activeLevel - 1].name}`);
    const capturedFor = (color: Color) => {
        // Pieces captured BY this color = enemy pieces missing from the board.
        const enemy = color === "w" ? "b" : "w";
        return captured[enemy];
    };

    return (
        <div className="analysis-layout play-layout">
            <section className="board-column">
                <div className="workspace-title-row">
                    <div>
                        <h1 className="workspace-title">
                            <Swords size={22} /> Play vs Stockfish
                        </h1>
                        <p className="muted small">Practice against the engine — then send the game to analysis.</p>
                    </div>
                </div>

                <div className="player-bar player-bar-top">
                    <div className="player-identity">
                        <span className="player-avatar">{topColor === playerColor ? <User size={18} /> : <Cpu size={18} />}</span>
                        <div>
                            <div className="player-name-row">
                                <span className="player-name">{nameFor(topColor)}</span>
                                <span className={`color-dot color-dot-${topColor}`} />
                            </div>
                            <div className="captured-row">
                                {capturedFor(topColor).map((p, i) => (
                                    <img key={i} src={`/pieces/${topColor === "w" ? "b" : "w"}${p.toUpperCase()}.svg`} alt="" className="captured-piece" />
                                ))}
                                {((topColor === "w" && material > 0) || (topColor === "b" && material < 0)) && (
                                    <span className="material-adv">+{Math.abs(material)}</span>
                                )}
                            </div>
                        </div>
                    </div>
                    {topColor !== playerColor && thinking && (
                        <span className="thinking-pill">
                            <Loader2 size={14} className="spin" /> Thinking…
                        </span>
                    )}
                </div>

                <div className="board-shell board-shell-standalone">
                    <Board
                        fen={fen}
                        orientation={orientation}
                        lastMove={moves.length ? { from: moves[moves.length - 1].from, to: moves[moves.length - 1].to } : null}
                        onMove={onUserMove}
                        interactive={isPlayerTurn}
                        bestArrow={hint ? { from: hint.from, to: hint.to, color: "#f6c343" } : null}
                        showCoords={settings.showCoords}
                        showLegal={settings.showLegal}
                        animation={settings.animation}
                        onPieceSound={(kind) => playSound(kind, soundOn)}
                    />
                </div>

                <div className="player-bar player-bar-bottom">
                    <div className="player-identity">
                        <span className="player-avatar">{bottomColor === playerColor ? <User size={18} /> : <Cpu size={18} />}</span>
                        <div>
                            <div className="player-name-row">
                                <span className="player-name">{nameFor(bottomColor)}</span>
                                <span className={`color-dot color-dot-${bottomColor}`} />
                            </div>
                            <div className="captured-row">
                                {capturedFor(bottomColor).map((p, i) => (
                                    <img key={i} src={`/pieces/${bottomColor === "w" ? "b" : "w"}${p.toUpperCase()}.svg`} alt="" className="captured-piece" />
                                ))}
                                {((bottomColor === "w" && material > 0) || (bottomColor === "b" && material < 0)) && (
                                    <span className="material-adv">+{Math.abs(material)}</span>
                                )}
                            </div>
                        </div>
                    </div>
                    {bottomColor !== playerColor && thinking && (
                        <span className="thinking-pill">
                            <Loader2 size={14} className="spin" /> Thinking…
                        </span>
                    )}
                </div>

                <div className="board-controls">
                    <div className="controls-group">
                        <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => setOrientation((o) => (o === "w" ? "b" : "w"))}
                            title="Flip board"
                        >
                            <FlipVertical2 size={16} /> Flip
                        </button>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={undo} disabled={!moves.length} title="Take back moves">
                            <Undo2 size={16} /> Undo
                        </button>
                        <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={requestHint}
                            disabled={!isPlayerTurn || hintLoading}
                            title="Ask Stockfish for a hint"
                        >
                            {hintLoading ? <Loader2 size={16} className="spin" /> : <Lightbulb size={16} />} Hint
                        </button>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={resign} disabled={phase !== "playing"} title="Resign the game">
                            <RotateCcw size={15} /> Resign
                        </button>
                    </div>
                    {hint && isPlayerTurn && (
                        <div className="hint-banner">
                            <Lightbulb size={15} /> Suggestion: <strong>{hint.san}</strong>
                            {hint.evalText && <span className="hint-eval">{hint.evalText}</span>}
                        </div>
                    )}
                </div>
            </section>

            <aside className="side-column">
                <div className="panel play-panel">
                    <div className="play-status-card">
                        {phase === "over" && result ? (
                            <>
                                <div className="play-result-headline">{result.headline}</div>
                                <div className="muted small">{result.detail}</div>
                            </>
                        ) : (
                            <>
                                <div className="play-status-line">
                                    {thinking ? (
                                        <>
                                            <Loader2 size={16} className="spin" /> Stockfish is thinking…
                                        </>
                                    ) : isPlayerTurn ? (
                                        "Your move"
                                    ) : (
                                        "Stockfish to move"
                                    )}
                                </div>
                                {!thinking && isPlayerTurn && new Chess(fen).inCheck() && (
                                    <div className="alert alert-warning">You are in check!</div>
                                )}
                            </>
                        )}
                        {engineError && <div className="alert alert-error">{engineError}</div>}
                    </div>

                    <div className="play-actions-row">
                        <button type="button" className="btn btn-primary" onClick={analyzeGame} disabled={!moves.length}>
                            <Search size={16} /> Analyze game
                        </button>
                        <button type="button" className="btn btn-secondary" onClick={() => startNewGame()} title="Start a new game with current settings">
                            <Play size={16} /> New game
                        </button>
                    </div>

                    <details className="play-setup" open={phase === "over"}>
                        <summary>
                            <Cpu size={15} /> New game settings
                        </summary>
                        <div className="play-setup-body">
                            <div className="settings-label">Play as</div>
                            <div className="segmented segmented-wide">
                                <button type="button" className={setupColor === "w" ? "active" : ""} onClick={() => setSetupColor("w")}>
                                    <span className="color-dot color-dot-w" /> White
                                </button>
                                <button type="button" className={setupColor === "b" ? "active" : ""} onClick={() => setSetupColor("b")}>
                                    <span className="color-dot color-dot-b" /> Black
                                </button>
                                <button type="button" className={setupColor === "random" ? "active" : ""} onClick={() => setSetupColor("random")}>
                                    Random
                                </button>
                            </div>
                            <div className="engine-setting-row">
                                <label htmlFor="play-level">Difficulty</label>
                                <input
                                    id="play-level"
                                    type="range"
                                    min={1}
                                    max={10}
                                    step={1}
                                    value={level}
                                    onChange={(e) => setLevel(Number(e.target.value))}
                                />
                                <span className="setting-value">
                                    {level} · {LEVELS[level - 1].name}
                                </span>
                            </div>
                            <button type="button" className="btn btn-primary btn-block" onClick={() => startNewGame()}>
                                <Play size={16} /> Start new game
                            </button>
                            <p className="muted small">Starting a new game resets the board and applies these settings.</p>
                        </div>
                    </details>

                    <MoveList game={exportedGame} ply={moves.length} report={null} onSelectPly={() => {}} compact />
                </div>
            </aside>
        </div>
    );
}
