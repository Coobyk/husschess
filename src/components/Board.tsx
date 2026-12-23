import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import type { Classification, Color } from "../types";
import {
    FILES,
    boardFromFen,
    kingSquare,
    pieceAt,
    sideToMove,
    squareColor,
    squareName
} from "../lib/chessUtils";
import { ClassificationIcon } from "./ClassificationIcon";

interface Arrow {
    from: string;
    to: string;
    color?: string;
}

interface BoardProps {
    fen: string;
    orientation: Color;
    lastMove?: { from: string; to: string } | null;
    onMove?: (from: string, to: string, promotion?: string) => boolean;
    bestArrow?: Arrow | null;
    extraArrows?: Arrow[];
    classificationMark?: { square: string; classification: Classification } | null;
    interactive?: boolean;
    showCoords?: boolean;
    showLegal?: boolean;
    animation?: boolean;
    editable?: boolean;
    onSquareEdit?: (square: string) => void;
    ghostSquares?: string[];
    onPieceSound?: (kind: "move" | "capture" | "castle" | "check") => void;
}

interface PieceInfo {
    square: string;
    type: string;
    color: Color;
}

interface RenderPiece extends PieceInfo {
    id: string;
}

const PIECE_TYPES = ["q", "r", "b", "n"];

function listPieces(fen: string): PieceInfo[] {
    const board = boardFromFen(fen);
    const out: PieceInfo[] = [];
    for (let row = 0; row < 8; row++) {
        for (let col = 0; col < 8; col++) {
            const p = board[row][col];
            if (!p) continue;
            out.push({ square: squareName(col, 7 - row), type: p.type, color: p.color });
        }
    }
    return out;
}

function visualXY(square: string, orientation: Color): { x: number; y: number } {
    const file = square.charCodeAt(0) - 97;
    const rank = parseInt(square[1], 10) - 1;
    if (orientation === "w") return { x: file, y: 7 - rank };
    return { x: 7 - file, y: rank };
}

function squareFromVisual(x: number, y: number, orientation: Color): string {
    if (orientation === "w") {
        return squareName(x, 7 - y);
    }
    return squareName(7 - x, y);
}

function arrowGeometry(from: string, to: string, orientation: Color) {
    const a = visualXY(from, orientation);
    const b = visualXY(to, orientation);
    const x1 = a.x + 0.5;
    const y1 = a.y + 0.5;
    const x2 = b.x + 0.5;
    const y2 = b.y + 0.5;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 0.001;
    const ux = dx / len;
    const uy = dy / len;
    const headLen = Math.min(0.34, len * 0.42);
    const shaftEndX = x2 - ux * headLen * 0.82;
    const shaftEndY = y2 - uy * headLen * 0.82;
    const headWidth = 0.26;
    const leftX = x2 - ux * headLen - uy * headWidth;
    const leftY = y2 - uy * headLen + ux * headWidth;
    const rightX = x2 - ux * headLen + uy * headWidth;
    const rightY = y2 - uy * headLen - ux * headWidth;
    const startX = x1 + ux * 0.16;
    const startY = y1 + uy * 0.16;
    return { startX, startY, shaftEndX, shaftEndY, head: `${x2},${y2} ${leftX},${leftY} ${rightX},${rightY}` };
}

export function Board({
    fen,
    orientation,
    lastMove,
    onMove,
    bestArrow,
    extraArrows = [],
    classificationMark,
    interactive = true,
    showCoords = true,
    showLegal = true,
    animation = true,
    editable = false,
    onSquareEdit,
    ghostSquares = [],
    onPieceSound
}: BoardProps) {
    const wrapperRef = useRef<HTMLDivElement>(null);
    const idRef = useRef(0);
    const [selected, setSelected] = useState<string | null>(null);
    const [pendingPromotion, setPendingPromotion] = useState<{ from: string; to: string; color: Color } | null>(null);
    const [drag, setDrag] = useState<{ from: string; piece: { type: string; color: Color }; x: number; y: number; moved: boolean } | null>(null);
    const dragRef = useRef<{ from: string; wasSelected: boolean; pointerId: number; startX: number; startY: number; moved: boolean } | null>(null);
    const lastMoveRef = useRef(lastMove);
    lastMoveRef.current = lastMove;

    const [pieces, setPieces] = useState<RenderPiece[]>(() => {
        const initial = listPieces(fen);
        return initial.map((p) => ({ ...p, id: `p-${++idRef.current}` }));
    });

    // Reconcile piece layer to keep stable IDs for smooth movement animation.
    useEffect(() => {
        const target = listPieces(fen);
        const move = lastMoveRef.current;
        setPieces((prev) => {
            const same = prev.length === target.length && target.every((p, i) => p.square === prev[i].square && p.type === prev[i].type && p.color === prev[i].color);
            if (same) return prev;
            if (!prev.length || !animation) {
                return target.map((p) => ({ ...p, id: `p-${++idRef.current}` }));
            }
            const sameCount = target.filter((p) => prev.some((q) => q.square === p.square && q.type === p.type && q.color === p.color)).length;
            const overlap = sameCount / Math.max(prev.length, target.length, 1);
            if (overlap < 0.8) {
                return target.map((p) => ({ ...p, id: `p-${++idRef.current}` }));
            }
            const remaining = [...prev];
            const next: RenderPiece[] = target.map((p) => {
                let idx = remaining.findIndex((q) => q.square === p.square && q.type === p.type && q.color === p.color);
                if (idx >= 0) {
                    const [found] = remaining.splice(idx, 1);
                    return { ...p, id: found.id };
                }
                // Prefer moving the piece from the last move's origin.
                if (move && p.square === move.to) {
                    idx = remaining.findIndex((q) => q.square === move.from && q.type === p.type && q.color === p.color);
                }
                if (idx < 0) idx = remaining.findIndex((q) => q.type === p.type && q.color === p.color);
                if (idx >= 0) {
                    const [found] = remaining.splice(idx, 1);
                    return { ...p, id: found.id };
                }
                return { ...p, id: `p-${++idRef.current}` };
            });
            return next;
        });
    }, [fen, animation]);

    useEffect(() => {
        setSelected(null);
        setPendingPromotion(null);
        setDrag(null);
        dragRef.current = null;
    }, [fen, orientation]);

    // Keep the DOM order pinned to creation order. Re-ordering keyed nodes while
    // their transform changes makes the browser drop the move transition, which
    // is why pieces used to move instantly instead of sliding.
    const orderedPieces = useMemo(
        () => [...pieces].sort((a, b) => Number(a.id.slice(2)) - Number(b.id.slice(2))),
        [pieces]
    );

    const turn = sideToMove(fen);
    const checkSquare = useMemo(() => {
        try {
            const chess = new Chess(fen);
            if (chess.inCheck()) return kingSquare(fen, chess.turn() as Color);
        } catch {
            // ignore
        }
        return null;
    }, [fen]);

    const legalTargets = useMemo(() => {
        if (!selected) return new Map<string, boolean>();
        try {
            const chess = new Chess(fen);
            const targets = new Map<string, boolean>();
            for (const move of chess.moves({ verbose: true })) {
                if (move.from === selected) {
                    targets.set(move.to, !!move.captured);
                }
            }
            return targets;
        } catch {
            return new Map<string, boolean>();
        }
    }, [fen, selected]);

    const legalPromotionMoves = useMemo(() => {
        if (!pendingPromotion) return new Set<string>();
        try {
            const chess = new Chess(fen);
            const set = new Set<string>();
            for (const move of chess.moves({ verbose: true })) {
                if (move.from === pendingPromotion.from && move.to === pendingPromotion.to && move.promotion) {
                    set.add(move.promotion);
                }
            }
            return set;
        } catch {
            return new Set<string>();
        }
    }, [fen, pendingPromotion]);

    const attemptMove = useCallback(
        (from: string, to: string, promotion?: string): boolean => {
            if (!onMove) return false;
            try {
                const chess = new Chess(fen);
                const candidates = chess.moves({ verbose: true }).filter((m) => m.from === from && m.to === to);
                if (!candidates.length) return false;
                if (candidates[0].promotion && !promotion) {
                    setPendingPromotion({ from, to, color: candidates[0].color as Color });
                    return true;
                }
                const chosen = promotion ? candidates.find((m) => m.promotion === promotion) : candidates[0];
                if (!chosen) return false;
                const ok = onMove(from, to, promotion);
                if (ok) {
                    setSelected(null);
                    const kind = chosen.flags.includes("k") || chosen.flags.includes("q")
                        ? "castle"
                        : chosen.captured
                          ? "capture"
                          : "move";
                    if (onPieceSound) onPieceSound(kind);
                }
                return ok;
            } catch {
                return false;
            }
        },
        [fen, onMove, onPieceSound]
    );

    const getSquareFromPoint = useCallback(
        (clientX: number, clientY: number): string | null => {
            const el = wrapperRef.current;
            if (!el) return null;
            const rect = el.getBoundingClientRect();
            const x = clientX - rect.left;
            const y = clientY - rect.top;
            if (x < 0 || y < 0 || x > rect.width || y > rect.height) return null;
            const col = Math.min(7, Math.max(0, Math.floor((x / rect.width) * 8)));
            const row = Math.min(7, Math.max(0, Math.floor((y / rect.height) * 8)));
            return squareFromVisual(col, row, orientation);
        },
        [orientation]
    );

    const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        if (pendingPromotion) return;
        const sq = getSquareFromPoint(e.clientX, e.clientY);
        if (!sq) return;
        e.preventDefault();

        if (editable) {
            onSquareEdit?.(sq);
            return;
        }
        if (!interactive) return;

        if (selected && legalTargets.has(sq) && selected !== sq) {
            attemptMove(selected, sq);
            return;
        }

        const piece = pieceAt(fen, sq);
        if (piece && piece.color === turn) {
            const wasSelected = selected === sq;
            setSelected(sq);
            dragRef.current = { from: sq, wasSelected, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, moved: false };
            try {
                wrapperRef.current?.setPointerCapture(e.pointerId);
            } catch {
                // ignore
            }
        } else {
            setSelected(null);
        }
    };

    const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        const info = dragRef.current;
        if (!info || info.pointerId !== e.pointerId) return;
        const dx = e.clientX - info.startX;
        const dy = e.clientY - info.startY;
        if (!info.moved && Math.hypot(dx, dy) > 5) {
            info.moved = true;
            const piece = pieceAt(fen, info.from);
            if (piece) {
                const rect = wrapperRef.current?.getBoundingClientRect();
                setSelected(info.from);
                if (rect) {
                    setDrag({ from: info.from, piece, x: e.clientX - rect.left, y: e.clientY - rect.top, moved: true });
                }
            }
        } else if (info.moved) {
            const rect = wrapperRef.current?.getBoundingClientRect();
            const piece = pieceAt(fen, info.from);
            if (rect && piece) {
                setDrag({ from: info.from, piece, x: e.clientX - rect.left, y: e.clientY - rect.top, moved: true });
            }
        }
    };

    const finishDrag = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
        const info = dragRef.current;
        if (!info || info.pointerId !== e.pointerId) return;
        dragRef.current = null;
        setDrag(null);
        try {
            wrapperRef.current?.releasePointerCapture(e.pointerId);
        } catch {
            // ignore
        }
        if (!info.moved) {
            if (info.wasSelected) setSelected(null);
            return;
        }
        if (cancelled) return;
        const target = getSquareFromPoint(e.clientX, e.clientY);
        if (target && target !== info.from) {
            attemptMove(info.from, target);
        }
    };

    const squares = useMemo(() => {
        const out: { square: string; fileIndex: number; rankIndex: number }[] = [];
        for (let row = 0; row < 8; row++) {
            for (let col = 0; col < 8; col++) {
                const x = orientation === "w" ? col : 7 - col;
                const y = orientation === "w" ? row : 7 - row;
                const file = orientation === "w" ? col : 7 - col;
                const rank = orientation === "w" ? 7 - row : row;
                out.push({ square: squareName(file, rank), fileIndex: x, rankIndex: y });
            }
        }
        return out;
    }, [orientation]);

    const arrows: Arrow[] = useMemo(() => {
        const list: Arrow[] = [];
        if (bestArrow && bestArrow.from !== bestArrow.to) list.push(bestArrow);
        for (const a of extraArrows) if (a.from !== a.to) list.push(a);
        return list;
    }, [bestArrow, extraArrows]);

    const ghostSet = useMemo(() => new Set(ghostSquares), [ghostSquares]);

    const boardStyle = {
        "--light": "var(--board-light)",
        "--dark": "var(--board-dark)"
    } as React.CSSProperties;

    return (
        <div
            ref={wrapperRef}
            className={`board ${editable ? "board-editable" : ""} ${drag ? "board-dragging" : ""}`}
            style={boardStyle}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={(e) => finishDrag(e, false)}
            onPointerCancel={(e) => finishDrag(e, true)}
            onContextMenu={(e) => e.preventDefault()}
        >
            <div className="board-squares">
                {squares.map(({ square, fileIndex, rankIndex }) => {
                    const isLight = squareColor(square) === "light";
                    const isLast = lastMove && (lastMove.from === square || lastMove.to === square);
                    const isSelected = selected === square;
                    const isLegal = legalTargets.has(square);
                    const isCapture = isLegal && !!legalTargets.get(square);
                    const isCheck = checkSquare === square;
                    return (
                        <div
                            key={square}
                            data-square={square}
                            className={[
                                "square",
                                isLight ? "square-light" : "square-dark",
                                isLast ? "square-last" : "",
                                isSelected ? "square-selected" : "",
                                isCheck ? "square-check" : "",
                                ghostSet.has(square) ? "square-ghost" : "",
                                classificationMark?.square === square ? "square-classified" : ""
                            ]
                                .filter(Boolean)
                                .join(" ")}
                            style={{ gridColumn: fileIndex + 1, gridRow: rankIndex + 1 }}
                        >
                            {isLegal && showLegal && !isCapture && <span className="legal-dot" />}
                            {isLegal && showLegal && isCapture && <span className="legal-capture" />}
                            {showCoords && rankIndex === 7 && (
                                <span className={`coord coord-file ${isLight ? "coord-on-light" : "coord-on-dark"}`}>
                                    {square[0]}
                                </span>
                            )}
                            {showCoords && fileIndex === 0 && (
                                <span className={`coord coord-rank ${isLight ? "coord-on-light" : "coord-on-dark"}`}>
                                    {square[1]}
                                </span>
                            )}
                        </div>
                    );
                })}
            </div>

            <div className="board-pieces">
                {orderedPieces.map((p) => {
                    const pos = visualXY(p.square, orientation);
                    const isDraggingSource = drag && drag.from === p.square;
                    return (
                        <div
                            key={p.id}
                            className={`board-piece ${animation ? "board-piece-animated" : ""} ${isDraggingSource ? "board-piece-dragging-source" : ""}`}
                            style={{
                                transform: `translate(${pos.x * 100}%, ${pos.y * 100}%)`
                            }}
                        >
                            <img
                                src={`/pieces/${p.color}${p.type.toUpperCase()}.svg`}
                                alt={`${p.color === "w" ? "White" : "Black"} ${p.type}`}
                                draggable={false}
                            />
                        </div>
                    );
                })}
            </div>

            {classificationMark && (
                <div className="board-marks">
                    <span
                        className="board-classification-mark"
                        style={{
                            gridColumn: visualXY(classificationMark.square, orientation).x + 1,
                            gridRow: visualXY(classificationMark.square, orientation).y + 1
                        }}
                    >
                        <ClassificationIcon type={classificationMark.classification} size={22} />
                    </span>
                </div>
            )}

            <svg className="board-arrows" viewBox="0 0 8 8" preserveAspectRatio="none" aria-hidden="true">
                {arrows.map((arrow, idx) => {
                    const g = arrowGeometry(arrow.from, arrow.to, orientation);
                    const color = arrow.color ?? "#f6c343";
                    return (
                        <g key={`${arrow.from}${arrow.to}${idx}`} opacity={0.88}>
                            <line
                                x1={g.startX}
                                y1={g.startY}
                                x2={g.shaftEndX}
                                y2={g.shaftEndY}
                                stroke={color}
                                strokeWidth={0.16}
                                strokeLinecap="round"
                            />
                            <polygon points={g.head} fill={color} />
                        </g>
                    );
                })}
            </svg>

            {drag && drag.moved && (
                <div
                    className="board-drag-ghost"
                    style={{
                        left: drag.x,
                        top: drag.y
                    }}
                >
                    <img src={`/pieces/${drag.piece.color}${drag.piece.type.toUpperCase()}.svg`} alt="" draggable={false} />
                </div>
            )}

            {pendingPromotion && (
                <div className="promotion-picker" onPointerDown={(e) => e.stopPropagation()}>
                    <div className="promotion-picker-title">Promote to</div>
                    <div className="promotion-options">
                        {PIECE_TYPES.filter((t) => legalPromotionMoves.size === 0 || legalPromotionMoves.has(t)).map((type) => (
                            <button
                                key={type}
                                type="button"
                                className="promotion-option"
                                onClick={() => {
                                    const promo = pendingPromotion;
                                    setPendingPromotion(null);
                                    attemptMove(promo.from, promo.to, type);
                                }}
                            >
                                <img src={`/pieces/${pendingPromotion.color}${type.toUpperCase()}.svg`} alt={type} draggable={false} />
                            </button>
                        ))}
                        <button
                            type="button"
                            className="promotion-cancel"
                            onClick={() => {
                                setPendingPromotion(null);
                                setSelected(null);
                            }}
                        >
                            Cancel
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}

export { FILES };
