import { useEffect, useMemo, useRef } from "react";
import type { GameData, GameReport } from "../types";
import { ClassificationIcon } from "./ClassificationIcon";

interface Props {
    game: GameData;
    ply: number;
    report: GameReport | null;
    onSelectPly: (ply: number) => void;
    compact?: boolean;
}

interface MoveRow {
    moveNumber: number;
    white?: { index: number; san: string; classification?: GameReport["moves"][number]["classification"] };
    black?: { index: number; san: string; classification?: GameReport["moves"][number]["classification"] };
}

export function MoveList({ game, ply, report, onSelectPly, compact = false }: Props) {
    const activeRef = useRef<HTMLButtonElement | null>(null);

    const rows = useMemo<MoveRow[]>(() => {
        const map = new Map<number, MoveRow>();
        game.moves.forEach((move, index) => {
            const classification = report?.moves[index]?.classification;
            const entry = { index, san: move.san, classification };
            const existing = map.get(move.moveNumber) ?? { moveNumber: move.moveNumber };
            const side = move.color;
            if (side === "w") existing.white = entry;
            else existing.black = entry;
            map.set(move.moveNumber, existing);
        });
        return Array.from(map.values()).sort((a, b) => a.moveNumber - b.moveNumber);
    }, [game, report]);

    useEffect(() => {
        activeRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }, [ply]);

    if (!game.moves.length) {
        return (
            <div className="moves-empty">
                <p>No moves yet.</p>
                {game.startFen !== "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" && (
                    <p className="muted">Use the board to play moves from this position.</p>
                )}
            </div>
        );
    }

    return (
        <div className={`move-list ${compact ? "move-list-compact" : ""}`}>
            <div className="move-list-header">
                <span className="move-list-title">Moves</span>
                <span className="muted small">
                    {Math.ceil(game.moves.length / 2)} moves · click to jump
                </span>
            </div>
            <div className="move-list-scroll">
                <div className="move-start-row">
                    <button
                        type="button"
                        className={`move-start-btn ${ply === 0 ? "active" : ""}`}
                        onClick={() => onSelectPly(0)}
                    >
                        Start position
                    </button>
                </div>
                {rows.map((row) => (
                    <div className="move-row" key={row.moveNumber}>
                        <span className="move-number">{row.moveNumber}.</span>
                        <MoveCell
                            game={game}
                            ply={ply}
                            move={row.white}
                            onSelectPly={onSelectPly}
                            activeRef={activeRef}
                        />
                        <MoveCell
                            game={game}
                            ply={ply}
                            move={row.black}
                            onSelectPly={onSelectPly}
                            activeRef={activeRef}
                        />
                    </div>
                ))}
            </div>
        </div>
    );
}

function MoveCell({
    game,
    ply,
    move,
    onSelectPly,
    activeRef
}: {
    game: GameData;
    ply: number;
    move?: MoveRow["white"];
    onSelectPly: (ply: number) => void;
    activeRef: React.MutableRefObject<HTMLButtonElement | null>;
}) {
    if (!move) return <span className="move-cell move-cell-empty">…</span>;
    const isActive = ply === move.index + 1;
    const moveObj = game.moves[move.index];
    const isBlackStart = moveObj && move.index === 0 && moveObj.color === "b";
    return (
        <button
            type="button"
            ref={isActive ? activeRef : undefined}
            className={`move-cell move-cell-btn ${isActive ? "active" : ""}`}
            onClick={() => onSelectPly(move.index + 1)}
        >
            {isBlackStart && <span className="move-ellipsis">…</span>}
            <span className="move-san">{move.san}</span>
            {move.classification && <ClassificationIcon type={move.classification} size={17} withTitle={false} />}
        </button>
    );
}
