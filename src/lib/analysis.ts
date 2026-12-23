import { Chess } from "chess.js";
import type { Classification, Color, EngineLine, GameData, GameReport, MoveAnalysis, PositionEval } from "../types";
import {
    PIECE_VALUES,
    START_FEN,
    formatEval,
    pvToSan,
    evalValueWhite,
    legalMovesFrom,
    lookupOpening,
    materialForWhite,
    sideToMove,
    stripFen,
    uciToSan,
    winPercentWhite
} from "./chessUtils";
import { CLASSIFICATION_ORDER, emptyCounts } from "./classifications";

export function positionKey(fen: string): string {
    return stripFen(fen);
}

export function moveAccuracyFromLoss(loss: number): number {
    const acc = 103.1668 * Math.exp(-0.04354 * loss) - 3.1669;
    return Math.max(0, Math.min(100, acc));
}

function evalForMover(type: "cp" | "mate", whiteScore: number, mover: Color): number {
    const whiteValue = evalValueWhite(type, whiteScore);
    return mover === "w" ? whiteValue : -whiteValue;
}

function lineEvalForMover(line: EngineLine | undefined, mover: Color): number | null {
    if (!line) return null;
    return evalForMover(line.whiteType, line.whiteScore, mover);
}

function uciOf(move: { from: string; to: string; promotion?: string }): string {
    return `${move.from}${move.to}${move.promotion ?? ""}`;
}

/** Detect a real material sacrifice from a played move and the opponent's best reply. */
function isSacrifice(fenBefore: string, fenAfter: string, mover: Color, opponentBestUci?: string): boolean {
    const beforeMaterial = mover === "w" ? materialForWhite(fenBefore) : -materialForWhite(fenBefore);
    let fenFinal = fenAfter;
    if (opponentBestUci && opponentBestUci.length >= 4) {
        try {
            const chess = new Chess(fenAfter);
            chess.move({
                from: opponentBestUci.slice(0, 2),
                to: opponentBestUci.slice(2, 4),
                promotion: opponentBestUci.length > 4 ? opponentBestUci[4] : undefined
            });
            fenFinal = chess.fen();
        } catch {
            // ignore bad PV move
        }
    }
    const afterMaterial = mover === "w" ? materialForWhite(fenFinal) : -materialForWhite(fenFinal);
    return beforeMaterial - afterMaterial >= 1.8;
}

function classifyMove(
    game: GameData,
    moveIndex: number,
    before: PositionEval | undefined,
    after: PositionEval | undefined,
    isBook: boolean
): MoveAnalysis {
    const move = game.moves[moveIndex];
    const mover = move.color;
    const beforeLine = before?.lines[0] ?? null;
    const afterLine = after?.lines[0] ?? null;
    const fenBefore = move.fenBefore;

    const playedUci = uciOf(move);
    const bestUci = before?.bestMove || beforeLine?.pv[0];
    const bestSan = bestUci ? uciToSan(fenBefore, bestUci) ?? undefined : undefined;

    const winBefore = beforeLine ? winPercentWhite(beforeLine.whiteType, beforeLine.whiteScore) : 50;
    const winAfter = afterLine ? winPercentWhite(afterLine.whiteType, afterLine.whiteScore) : 50;
    const loss = Math.max(0, mover === "w" ? winBefore - winAfter : winAfter - winBefore);
    const accuracy = moveAccuracyFromLoss(loss);

    let legalCount = 0;
    try {
        legalCount = legalMovesFrom(fenBefore).length;
    } catch {
        legalCount = 2;
    }

    const isTop = !!bestUci && (bestUci === playedUci || bestSan === move.san);
    const opponentBest = afterLine?.pv[0] ?? after?.bestMove;
    const sacrifice = isTop && !move.promotion && isSacrifice(fenBefore, move.fenAfter, mover, opponentBest);
    let classification: Classification;

    if (move.isMate) {
        classification = "best";
    } else if (legalCount <= 1) {
        classification = "forced";
    } else if (isBook) {
        classification = "book";
    } else if (isTop) {
        const afterEval = lineEvalForMover(afterLine ?? undefined, mover);
        const beforeEval = lineEvalForMover(beforeLine ?? undefined, mover);

        // Brilliant: a sound sacrifice that keeps at least a clear advantage.
        if (sacrifice && afterEval !== null && afterEval >= 100 && (beforeEval === null || beforeEval <= 900)) {
            classification = "brilliant";
        } else {
            // Great: the only move that keeps the game on track (big gap to 2nd choice).
            const secondLine = before?.lines[1];
            const firstEval = lineEvalForMover(beforeLine ?? undefined, mover);
            const secondEval = lineEvalForMover(secondLine, mover);
            const gap = firstEval !== null && secondEval !== null ? firstEval - secondEval : 0;
            if (gap >= 150 && afterEval !== null && afterEval >= -50 && (beforeEval === null || beforeEval <= 200)) {
                classification = "great";
            } else {
                classification = "best";
            }
        }
    } else if (loss < 2) {
        classification = "excellent";
    } else if (loss < 5) {
        classification = "good";
    } else if (loss < 10) {
        classification = "inaccuracy";
    } else if (loss < 18) {
        classification = "mistake";
    } else {
        classification = "blunder";
    }

    return {
        moveIndex,
        classification,
        accuracy,
        loss,
        playedSan: move.san,
        sacrifice,
        bestSan,
        bestUci,
        evalBefore: beforeLine,
        evalAfter: afterLine
    };
}

export function buildReport(
    game: GameData,
    positions: Record<string, PositionEval>,
    depth: number,
    noteCount = 0
): GameReport {
    const analyses: MoveAnalysis[] = [];
    const counts = { white: emptyCounts(), black: emptyCounts() };
    const accs = { white: [] as number[], black: [] as number[] };

    for (let i = 0; i < game.moves.length; i++) {
        const move = game.moves[i];
        const before = positions[positionKey(move.fenBefore)];
        const after = positions[positionKey(move.fenAfter)];
        const isBook = game.startFen === START_FEN && !!lookupOpening(move.fenAfter);
        const analysis = classifyMove(game, i, before, after, isBook);
        analyses.push(analysis);

        const colorKey = move.color === "w" ? "white" : "black";
        counts[colorKey][analysis.classification]++;
        accs[colorKey].push(analysis.accuracy);
    }

    const mean = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);

    let opening = game.startFen === START_FEN ? "Starting position" : undefined;
    if (game.startFen === START_FEN) {
        for (const move of game.moves) {
            const found = lookupOpening(move.fenAfter);
            if (found) opening = `${found.eco} · ${found.name}`;
        }
    }

    return {
        depth,
        positions,
        moves: analyses,
        accuracy: {
            white: Math.round(mean(accs.white) * 10) / 10,
            black: Math.round(mean(accs.black) * 10) / 10
        },
        counts,
        opening,
        createdAt: Date.now()
    };
}

/** Pick the key moments for the report summary (worst moves first). */
/** Why a brilliant move works: the sacrifice and the line that justifies it. */
export function explainBrilliantMove(game: GameData, analysis: MoveAnalysis): string | null {
    if (analysis.classification !== "brilliant") return null;
    const move = game.moves[analysis.moveIndex];
    if (!move) return null;

    const parts: string[] = ["A sound sacrifice: material goes, the advantage does not."];
    const before = analysis.evalBefore;
    const after = analysis.evalAfter;
    if (before && after) {
        parts.push(
            `Eval (White's view) ${formatEval(before.whiteType, before.whiteScore)} → ${formatEval(after.whiteType, after.whiteScore)}.`
        );
    }
    const line = after?.pv?.length ? pvToSan(move.fenAfter, after.pv, 4) : [];
    if (line.length) parts.push(`Stockfish continues ${line.join(" ")}.`);
    return parts.join(" ");
}

/**
 * Plain-language reason for a losing move: how far the evaluation fell and what
 * the opponent gets to play instead.
 */
export function explainLosingMove(game: GameData, analysis: MoveAnalysis): string | null {
    if (analysis.classification !== "blunder" && analysis.classification !== "mistake") return null;
    const move = game.moves[analysis.moveIndex];
    if (!move) return null;

    const before = analysis.evalBefore;
    const after = analysis.evalAfter;
    const parts: string[] = [];

    if (before && after) {
        parts.push(
            `Eval (White's view) goes ${formatEval(before.whiteType, before.whiteScore)} → ${formatEval(after.whiteType, after.whiteScore)}.`
        );
        if (before.whiteType === "cp" && after.whiteType === "cp") {
            const swing = Math.abs(before.whiteScore - after.whiteScore) / 100;
            if (swing >= 1) {
                parts.push(`About ${swing.toFixed(1)} pawn${swing >= 2 ? "s" : ""} thrown away.`);
            }
        } else if (after.whiteType === "mate") {
            parts.push(`That walks into a forced mate in ${Math.abs(after.whiteScore)}.`);
        }
    } else if (after) {
        parts.push(`The evaluation falls to ${formatEval(after.whiteType, after.whiteScore)}.`);
    }

    const replyUci = after?.pv?.[0];
    if (replyUci) {
        const replySan = uciToSan(move.fenAfter, replyUci);
        if (replySan) {
            const opponent = move.color === "w" ? "Black" : "White";
            const number = move.color === "w" ? `${move.moveNumber}…` : `${move.moveNumber + 1}.`;
            parts.push(`${opponent} now plays ${number} ${replySan}.`);
        }
    }

    return parts.length ? parts.join(" ") : null;
}

export function getKeyMoments(report: GameReport): MoveAnalysis[] {
    const losses = report.moves
        .filter((m) => m.loss >= 5 && m.classification !== "book" && m.classification !== "forced")
        .sort((a, b) => b.loss - a.loss)
        .slice(0, 6);
    const brilliants = report.moves.filter((m) => m.classification === "brilliant").slice(0, 3);
    const picked = new Set(losses.map((m) => m.moveIndex));
    const all = [...losses, ...brilliants.filter((m) => !picked.has(m.moveIndex))];
    return all.sort((a, b) => a.moveIndex - b.moveIndex);
}

export function formatLoss(loss: number): string {
    return `${loss.toFixed(1)}%`;
}

export function getReportCountTotal(counts: Record<Classification, number>): number {
    return CLASSIFICATION_ORDER.reduce((sum, key) => sum + counts[key], 0);
}

export function sideName(color: Color): string {
    return color === "w" ? "White" : "Black";
}

export function evalLineToDisplay(line: EngineLine | undefined): { type: "cp" | "mate"; score: number } | null {
    if (!line) return null;
    return { type: line.whiteType, score: line.whiteScore };
}

export function currentSide(fen: string): Color {
    return sideToMove(fen);
}

const PIECE_ORDER = ["q", "r", "b", "n", "p"];
export function pieceValue(type: string): number {
    return PIECE_VALUES[type] ?? 0;
}
export { PIECE_ORDER };
