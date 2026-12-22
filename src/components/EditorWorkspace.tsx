import { useEffect, useMemo, useState } from "react";
import { Chess } from "chess.js";
import { Check, Clipboard, Eraser, FlipVertical2, Grid3X3, RotateCcw, Search, Trash2 } from "lucide-react";
import type { Color, Settings } from "../types";
import { START_FEN, boardFromFen, buildFenFromBoard, normalizeFenInput } from "../lib/chessUtils";
import { Board } from "./Board";

interface Props {
    settings: Settings;
    onAnalyzeFen: (fen: string) => void;
}

type BoardGrid = (null | { type: string; color: Color })[][];
type Tool = { kind: "piece"; color: Color; type: string } | { kind: "erase" };

const WHITE_PIECES = ["k", "q", "r", "b", "n", "p"];
const BLACK_PIECES = ["k", "q", "r", "b", "n", "p"];

function cloneBoard(board: BoardGrid): BoardGrid {
    return board.map((row) => row.map((p) => (p ? { ...p } : null)));
}

function countKings(board: BoardGrid): { w: number; b: number } {
    let w = 0;
    let b = 0;
    for (const row of board) {
        for (const p of row) {
            if (p?.type === "k") {
                if (p.color === "w") w++;
                else b++;
            }
        }
    }
    return { w, b };
}

function syncCastling(
    board: BoardGrid,
    castling: { K: boolean; Q: boolean; k: boolean; q: boolean }
): { K: boolean; Q: boolean; k: boolean; q: boolean } {
    const at = (sq: string) => {
        const file = sq.charCodeAt(0) - 97;
        const rank = parseInt(sq[1], 10);
        return board[8 - rank]?.[file] ?? null;
    };
    const has = (sq: string, type: string, color: Color) => {
        const p = at(sq);
        return !!p && p.type === type && p.color === color;
    };
    return {
        K: castling.K && has("e1", "k", "w") && has("h1", "r", "w"),
        Q: castling.Q && has("e1", "k", "w") && has("a1", "r", "w"),
        k: castling.k && has("e8", "k", "b") && has("h8", "r", "b"),
        q: castling.q && has("e8", "k", "b") && has("a8", "r", "b")
    };
}

export function EditorWorkspace({ settings, onAnalyzeFen }: Props) {
    const [board, setBoard] = useState<BoardGrid>(() => boardFromFen(START_FEN));
    const [side, setSide] = useState<Color>("w");
    const [castling, setCastling] = useState({ K: true, Q: true, k: true, q: true });
    const [tool, setTool] = useState<Tool>({ kind: "piece", color: "w", type: "k" });
    const [orientation, setOrientation] = useState<Color>("w");
    const [fenInput, setFenInput] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);

    const fen = useMemo(() => {
        const validCastling = syncCastling(board, castling);
        try {
            const chess = new Chess(buildFenFromBoard(board, side, validCastling));
            return chess.fen();
        } catch {
            return buildFenFromBoard(board, side, validCastling);
        }
    }, [board, side, castling]);

    useEffect(() => {
        setFenInput(fen);
    }, [fen]);

    const editSquare = (sq: string) => {
        const file = sq.charCodeAt(0) - 97;
        const rank = parseInt(sq[1], 10);
        const row = 8 - rank;
        const next = cloneBoard(board);
        if (tool.kind === "erase") {
            next[row][file] = null;
        } else {
            next[row][file] = { type: tool.type, color: tool.color };
        }
        setBoard(next);
        // Auto-sync castling rights with piece placement.
        setCastling((prev) => syncCastling(next, prev));
        setError(null);
    };

    const resetStart = () => {
        setBoard(boardFromFen(START_FEN));
        setSide("w");
        setCastling({ K: true, Q: true, k: true, q: true });
        setError(null);
    };

    const clearBoard = () => {
        setBoard(Array.from({ length: 8 }, () => Array(8).fill(null)));
        setCastling({ K: false, Q: false, k: false, q: false });
        setError(null);
    };

    const loadFen = () => {
        try {
            const normalized = normalizeFenInput(fenInput);
            setBoard(boardFromFen(normalized));
            const parts = normalized.split(/\s+/);
            setSide(parts[1] === "b" ? "b" : "w");
            const c = parts[2] ?? "-";
            setCastling({ K: c.includes("K"), Q: c.includes("Q"), k: c.includes("k"), q: c.includes("q") });
            setError(null);
        } catch (err) {
            setError((err as Error).message);
        }
    };

    const copyFen = async () => {
        try {
            await navigator.clipboard.writeText(fen);
            setCopied(true);
            setTimeout(() => setCopied(false), 1600);
        } catch {
            setError("Couldn't copy to clipboard.");
        }
    };

    const analyze = () => {
        try {
            const normalized = normalizeFenInput(fenInput || fen);
            const kings = countKings(boardFromFen(normalized));
            if (kings.w !== 1 || kings.b !== 1) {
                setError("A legal position needs exactly one white king and one black king.");
                return;
            }
            // Validate the board loads in chess.js and has no pawns on the back ranks.
            new Chess(normalized);
            setError(null);
            onAnalyzeFen(normalized);
        } catch (err) {
            setError((err as Error).message || "That is not a valid position.");
        }
    };

    return (
        <div className="analysis-layout editor-layout">
            <section className="board-column">
                <div className="workspace-title-row">
                    <div>
                        <h1 className="workspace-title">
                            <Grid3X3 size={22} /> Board editor
                        </h1>
                        <p className="muted small">Click a piece in the palette, then click a square to place it.</p>
                    </div>
                </div>
                <div className="board-shell board-shell-standalone">
                    <Board
                        fen={fen}
                        orientation={orientation}
                        showCoords={settings.showCoords}
                        showLegal={false}
                        animation={false}
                        editable
                        onSquareEdit={editSquare}
                        bestArrow={null}
                        lastMove={null}
                    />
                </div>
                <div className="editor-board-actions">
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOrientation((o) => (o === "w" ? "b" : "w"))}>
                        <FlipVertical2 size={15} /> Flip board
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={resetStart}>
                        <RotateCcw size={15} /> Starting position
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={clearBoard}>
                        <Trash2 size={15} /> Clear board
                    </button>
                </div>
            </section>

            <aside className="side-column">
                <div className="panel editor-panel">
                    <div className="panel-plain-header">
                        <h2>Position setup</h2>
                        <span className="muted small">
                            {tool.kind === "erase" ? "Eraser" : `${tool.color === "w" ? "White" : "Black"} ${tool.type.toUpperCase()}`}
                        </span>
                    </div>
                    <div className="editor-body">
                        <div className="editor-section">
                            <div className="settings-label">Piece palette</div>
                            <div className="piece-palette">
                                {WHITE_PIECES.map((type) => {
                                    const active = tool.kind === "piece" && tool.color === "w" && tool.type === type;
                                    return (
                                        <button
                                            type="button"
                                            key={`w${type}`}
                                            className={`palette-piece ${active ? "active" : ""}`}
                                            onClick={() => setTool({ kind: "piece", color: "w", type })}
                                            title={`White ${type.toUpperCase()}`}
                                        >
                                            <img src={`/pieces/w${type.toUpperCase()}.svg`} alt={`White ${type}`} />
                                        </button>
                                    );
                                })}
                                {BLACK_PIECES.map((type) => {
                                    const active = tool.kind === "piece" && tool.color === "b" && tool.type === type;
                                    return (
                                        <button
                                            type="button"
                                            key={`b${type}`}
                                            className={`palette-piece ${active ? "active" : ""}`}
                                            onClick={() => setTool({ kind: "piece", color: "b", type })}
                                            title={`Black ${type.toUpperCase()}`}
                                        >
                                            <img src={`/pieces/b${type.toUpperCase()}.svg`} alt={`Black ${type}`} />
                                        </button>
                                    );
                                })}
                                <button
                                    type="button"
                                    className={`palette-piece palette-erase ${tool.kind === "erase" ? "active" : ""}`}
                                    onClick={() => setTool({ kind: "erase" })}
                                    title="Eraser"
                                >
                                    <Eraser size={22} />
                                    <span className="palette-erase-label">Erase</span>
                                </button>
                            </div>
                        </div>

                        <div className="editor-section">
                            <div className="settings-label">Side to move</div>
                            <div className="segmented segmented-wide">
                                <button type="button" className={side === "w" ? "active" : ""} onClick={() => setSide("w")}>
                                    <span className="color-dot color-dot-w" /> White to move
                                </button>
                                <button type="button" className={side === "b" ? "active" : ""} onClick={() => setSide("b")}>
                                    <span className="color-dot color-dot-b" /> Black to move
                                </button>
                            </div>
                        </div>

                        <div className="editor-section">
                            <div className="settings-label">Castling rights</div>
                            <div className="castling-row">
                                {(
                                    [
                                        ["K", "White kingside"],
                                        ["Q", "White queenside"],
                                        ["k", "Black kingside"],
                                        ["q", "Black queenside"]
                                    ] as const
                                ).map(([key, label]) => (
                                    <button
                                        type="button"
                                        key={key}
                                        title={label}
                                        className={`castling-chip ${castling[key] ? "active" : ""}`}
                                        onClick={() => setCastling((c) => ({ ...c, [key]: !c[key] }))}
                                    >
                                        {key}
                                    </button>
                                ))}
                                <span className="muted small">Rights are auto-checked against piece placement.</span>
                            </div>
                        </div>

                        <div className="editor-section">
                            <label className="settings-label" htmlFor="editor-fen">
                                FEN
                            </label>
                            <div className="fen-input-row">
                                <input
                                    id="editor-fen"
                                    className="text-input mono fen-input"
                                    value={fenInput}
                                    onChange={(e) => setFenInput(e.target.value)}
                                    spellCheck={false}
                                />
                                <button type="button" className="icon-btn" onClick={copyFen} title="Copy FEN">
                                    {copied ? <Check size={16} /> : <Clipboard size={16} />}
                                </button>
                            </div>
                            <button type="button" className="btn btn-secondary btn-sm fen-load-btn" onClick={loadFen}>
                                Load FEN
                            </button>
                        </div>

                        {error && <div className="alert alert-error">{error}</div>}

                        <button type="button" className="btn btn-primary btn-lg editor-analyze-btn" onClick={analyze}>
                            <Search size={18} /> Analyze this position
                        </button>
                        <p className="muted small editor-tip">
                            Tip: after analyzing, you can play moves on the board to explore variations with live Stockfish
                            analysis.
                        </p>
                    </div>
                </div>
            </aside>
        </div>
    );
}
