import {
    ChevronFirst,
    ChevronLast,
    ChevronLeft,
    ChevronRight,
    Clipboard,
    Download,
    FlipVertical2,
    Pause,
    Play,
    Upload
} from "lucide-react";
import type { Classification, Color } from "../types";
import { Board } from "./Board";
import { EvalBar } from "./EvalBar";

export interface StagePlayer {
    name: string;
    rating?: string;
    color: Color;
    captured: string[];
    advantage: number;
}

interface Props {
    variant: "chesscom" | "lichess";
    fen: string;
    orientation: Color;
    lastMove: { from: string; to: string } | null;
    bestArrow: { from: string; to: string; color?: string } | null;
    classificationMark: { square: string; classification: Classification } | null;
    showCoords: boolean;
    showLegal: boolean;
    animation: boolean;
    onMove: (from: string, to: string, promotion?: string) => boolean;
    onPieceSound: (kind: "move" | "capture" | "castle" | "check") => void;
    evalType: "cp" | "mate";
    evalScore: number;
    topPlayer: StagePlayer;
    bottomPlayer: StagePlayer;
    turn: Color;
    inCheck: boolean;
    ply: number;
    totalMoves: number;
    autoReplay: boolean;
    onFirst: () => void;
    onPrev: () => void;
    onNext: () => void;
    onLast: () => void;
    onToggleReplay: () => void;
    onFlip: () => void;
    onCopyFen: () => void;
    onDownloadPgn: () => void;
    onImport: () => void;
}

function CapturedPieces({ captured, color, material }: { captured: string[]; color: Color; material: number }) {
    const enemy: Color = color === "w" ? "b" : "w";
    return (
        <span className="stage-captured">
            {captured.map((p, i) => (
                <img key={`${p}${i}`} src={`/pieces/${enemy}${p.toUpperCase()}.svg`} alt="" draggable={false} />
            ))}
            {material > 0 && <span className="stage-material">+{material}</span>}
        </span>
    );
}

function ChesscomPlayer({
    player,
    active,
    check
}: {
    player: StagePlayer;
    active: boolean;
    check?: boolean;
}) {
    return (
        <div className={`cc-player ${active ? "cc-player-active" : ""}`}>
            <div className="cc-player-left">
                <span className={`cc-player-avatar cc-player-avatar-${player.color}`}>
                    <img src={`/pieces/${player.color}${player.color === "w" ? "K" : "K"}.svg`} alt="" />
                </span>
                <div className="cc-player-info">
                    <div className="cc-player-name-row">
                        <span className="cc-player-name">{player.name}</span>
                        {player.rating && <span className="cc-player-rating">({player.rating})</span>}
                        {check && <span className="cc-check-badge">Check</span>}
                    </div>
                    <div className="cc-player-captured-row">
                        <CapturedPieces captured={player.captured} color={player.color} material={player.advantage} />
                    </div>
                </div>
            </div>
            <span className={`cc-player-clock ${active ? "cc-player-clock-active" : ""}`}>
                {active ? "Your move" : "—"}
            </span>
        </div>
    );
}

function LichessPlayer({
    player,
    active,
    check
}: {
    player: StagePlayer;
    active: boolean;
    check?: boolean;
}) {
    return (
        <div className={`li-player ${active ? "li-player-active" : ""}`}>
            <div className="li-player-left">
                <span className={`li-player-color li-player-color-${player.color}`} />
                <span className="li-player-name">{player.name}</span>
                {player.rating && <span className="li-player-rating">({player.rating})</span>}
                <CapturedPieces captured={player.captured} color={player.color} material={player.advantage} />
                {check && <span className="li-check">Check</span>}
            </div>
            <span className="li-player-time">{active ? "to move" : ""}</span>
        </div>
    );
}

export function BoardArea(props: Props) {
    const {
        variant,
        fen,
        orientation,
        lastMove,
        bestArrow,
        classificationMark,
        showCoords,
        showLegal,
        animation,
        onMove,
        onPieceSound,
        evalType,
        evalScore,
        topPlayer,
        bottomPlayer,
        turn,
        inCheck,
        ply,
        totalMoves,
        autoReplay,
        onFirst,
        onPrev,
        onNext,
        onLast,
        onToggleReplay,
        onFlip,
        onCopyFen,
        onDownloadPgn,
        onImport
    } = props;

    const board = (
        <div className={variant === "lichess" ? "li-board-shell" : "cc-board-shell"}>
            <Board
                fen={fen}
                orientation={orientation}
                lastMove={lastMove}
                onMove={onMove}
                bestArrow={bestArrow}
                classificationMark={classificationMark}
                showCoords={showCoords}
                showLegal={showLegal}
                animation={animation}
                onPieceSound={onPieceSound}
            />
        </div>
    );

    if (variant === "lichess") {
        return (
            <div className="li-board-area">
                <LichessPlayer player={topPlayer} active={turn === topPlayer.color} />
                <div className="li-board-row">
                    <EvalBar type={evalType} whiteScore={evalScore} orientation={orientation} />
                    {board}
                </div>
                <LichessPlayer player={bottomPlayer} active={turn === bottomPlayer.color} check={inCheck} />
                <div className="li-underboard">
                    <div className="li-move-controls">
                        <button type="button" onClick={onFirst} disabled={ply === 0} title="First move (Home)" aria-label="First move">
                            <ChevronFirst size={18} />
                        </button>
                        <button type="button" onClick={onPrev} disabled={ply === 0} title="Previous move (←)" aria-label="Previous move">
                            <ChevronLeft size={18} />
                        </button>
                        <button type="button" onClick={onNext} disabled={ply >= totalMoves} title="Next move (→)" aria-label="Next move">
                            <ChevronRight size={18} />
                        </button>
                        <button type="button" onClick={onLast} disabled={ply >= totalMoves} title="Last move (End)" aria-label="Last move">
                            <ChevronLast size={18} />
                        </button>
                        <button
                            type="button"
                            className={autoReplay ? "active" : ""}
                            onClick={onToggleReplay}
                            disabled={totalMoves === 0}
                            title={autoReplay ? "Pause replay" : "Replay game"}
                            aria-label={autoReplay ? "Pause replay" : "Replay game"}
                        >
                            {autoReplay ? <Pause size={17} /> : <Play size={17} />}
                        </button>
                    </div>
                    <div className="li-move-count">
                        {ply} / {totalMoves}
                    </div>
                    <div className="li-underboard-actions">
                        <button type="button" onClick={onFlip} title="Flip board (F)">
                            <FlipVertical2 size={15} /> Flip
                        </button>
                        <button type="button" onClick={onCopyFen} title="Copy FEN">
                            <Clipboard size={15} /> FEN
                        </button>
                        <button type="button" onClick={onDownloadPgn} title="Download PGN">
                            <Download size={15} /> PGN
                        </button>
                        <button type="button" onClick={onImport} title="Import a game">
                            <Upload size={15} /> Import
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="cc-board-area">
            <ChesscomPlayer player={topPlayer} active={turn === topPlayer.color} />
            <div className="cc-board-row">
                <EvalBar type={evalType} whiteScore={evalScore} orientation={orientation} />
                {board}
            </div>
            <ChesscomPlayer player={bottomPlayer} active={turn === bottomPlayer.color} check={inCheck} />
            <div className="cc-underboard">
                <div className="cc-move-controls">
                    <button type="button" onClick={onFirst} disabled={ply === 0} title="First move (Home)" aria-label="First move">
                        <ChevronFirst size={18} />
                    </button>
                    <button type="button" onClick={onPrev} disabled={ply === 0} title="Previous move (←)" aria-label="Previous move">
                        <ChevronLeft size={18} />
                    </button>
                    <button type="button" onClick={onNext} disabled={ply >= totalMoves} title="Next move (→)" aria-label="Next move">
                        <ChevronRight size={18} />
                    </button>
                    <button type="button" onClick={onLast} disabled={ply >= totalMoves} title="Last move (End)" aria-label="Last move">
                        <ChevronLast size={18} />
                    </button>
                    <span className="cc-controls-divider" />
                    <button
                        type="button"
                        className={autoReplay ? "active" : ""}
                        onClick={onToggleReplay}
                        disabled={totalMoves === 0}
                        title={autoReplay ? "Pause replay" : "Replay game"}
                        aria-label={autoReplay ? "Pause replay" : "Replay game"}
                    >
                        {autoReplay ? <Pause size={17} /> : <Play size={17} />}
                    </button>
                    <button type="button" onClick={onFlip} title="Flip board (F)" aria-label="Flip board">
                        <FlipVertical2 size={17} />
                    </button>
                    <button type="button" onClick={onCopyFen} title="Copy FEN" aria-label="Copy FEN">
                        <Clipboard size={17} />
                    </button>
                    <button type="button" onClick={onDownloadPgn} title="Download PGN" aria-label="Download PGN">
                        <Download size={17} />
                    </button>
                </div>
                <div className="cc-move-count">
                    {ply} / {totalMoves}
                </div>
            </div>
        </div>
    );
}
