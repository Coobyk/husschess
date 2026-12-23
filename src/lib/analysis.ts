import { Chess } from "chess.js";
import type { Classification, Color, EngineLine, GameData, GameReport, MoveAnalysis, PositionEval } from "../types";
import {
    PIECE_VALUES,
    START_FEN,
    describeLine,
    formatEvalShort,
    pieceName,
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

/** Win probability (0..100) for the side that made the move. */
function winPercentForMover(line: EngineLine | null | undefined, mover: Color): number | null {
    if (!line) return null;
    const white = winPercentWhite(line.whiteType, line.whiteScore);
    return mover === "w" ? white : 100 - white;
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

    // Expected points (win probability) from the mover's point of view, like
    // Chess.com's Classification V2. A drop of 2/5/10/20 points maps to
    // Excellent / Good / Inaccuracy / Mistake / Blunder.
    const winBefore = winPercentForMover(beforeLine, mover) ?? 50;
    const winAfter = winPercentForMover(afterLine, mover) ?? 50;
    const loss = Math.max(0, winBefore - winAfter);
    const accuracy = moveAccuracyFromLoss(loss);

    let legalCount = 0;
    try {
        legalCount = legalMovesFrom(fenBefore).length;
    } catch {
        legalCount = 2;
    }

    const firstEval = lineEvalForMover(beforeLine ?? undefined, mover);
    const secondEval = lineEvalForMover(before?.lines[1], mover);
    const afterEval = lineEvalForMover(afterLine ?? undefined, mover);

    const isTop = !!bestUci && (bestUci === playedUci || bestSan === move.san);
    // A move that ties the engine's top choice (within 5cp) counts as Best too,
    // matching Chess.com where several equally good moves are all Best.
    const closeToBest = firstEval !== null && afterEval !== null && firstEval - afterEval <= 5;
    const isBest = isTop || closeToBest;
    const opponentBest = afterLine?.pv[0] ?? after?.bestMove;
    const sacrifice = isBest && !move.promotion && isSacrifice(fenBefore, move.fenAfter, mover, opponentBest);
    let classification: Classification;

    if (move.isMate) {
        classification = "best";
    } else if (legalCount <= 1) {
        classification = "forced";
    } else if (isBook) {
        classification = "book";
    } else if (isBest) {
        // Brilliant: the best (or an equally good) move that gives up material,
        // still leaves a sound position and was not already completely winning.
        if (sacrifice && afterEval !== null && afterEval >= 50 && winBefore <= 90) {
            classification = "brilliant";
        } else {
            // Great: critical to the outcome — the only good move, or one that
            // turns a losing position into an equal one / equal into winning.
            const onlyGoodMove = firstEval !== null && secondEval !== null && firstEval - secondEval >= 180;
            const changedOutcome =
                (winBefore <= 25 && winAfter >= 45) || (winBefore <= 55 && winAfter >= 75);
            classification = onlyGoodMove || changedOutcome ? "great" : "best";
        }
    } else if (loss < 2) {
        classification = "excellent";
    } else if (loss < 5) {
        classification = "good";
    } else if (loss < 10) {
        classification = "inaccuracy";
    } else if (loss < 20) {
        classification = "mistake";
    } else {
        classification = "blunder";
    }

    return {
        moveIndex,
        color: mover,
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
        const isBook = game.startFen === START_FEN && move.moveNumber <= 10 && !!lookupOpening(move.fenAfter);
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
export interface MoveExplanation {
    /** One short sentence: what actually happened. */
    headline: string;
    /** Two or three labelled facts, kept short enough to scan. */
    facts: { label: string; value: string }[];
    /** Optional move-by-move walk-through, one short beat per line. */
    steps?: string[];
}

function materialOf(fen: string, mover: Color): number {
    const white = materialForWhite(fen);
    return mover === "w" ? white : -white;
}

/** Material the mover gives up over the reply, in pawn units. */
function sacrificedValue(move: GameData["moves"][number], after: EngineLine | null): number {
    const replyUci = after?.pv?.[0];
    if (!replyUci) return 0;
    let fenAfterReply = move.fenAfter;
    try {
        const chess = new Chess(move.fenAfter);
        const played = chess.move({
            from: replyUci.slice(0, 2),
            to: replyUci.slice(2, 4),
            promotion: replyUci.length > 4 ? replyUci[4] : undefined
        });
        if (played) fenAfterReply = chess.fen();
    } catch {
        return 0;
    }
    return Math.max(0, materialOf(move.fenBefore, move.color) - materialOf(fenAfterReply, move.color));
}

function evalFact(before: EngineLine | null, after: EngineLine | null): { label: string; value: string }[] {
    if (!before || !after) return [];
    return [
        {
            label: "Eval",
            value: `${formatEvalShort(before.whiteType, before.whiteScore)} → ${formatEvalShort(after.whiteType, after.whiteScore)}`
        }
    ];
}

function explainBrilliant(game: GameData, analysis: MoveAnalysis): MoveExplanation | null {
    const move = game.moves[analysis.moveIndex];
    if (!move) return null;
    const after = analysis.evalAfter;
    const line = after?.pv?.length ? describeLine(move.fenAfter, after.pv, 4) : [];
    const lost = sacrificedValue(move, after);

    let headline = "Gives up material and stays winning.";
    if (lost >= 1) {
        const piece = lost >= 9 ? "queen" : lost >= 5 ? "rook" : lost >= 3 ? "piece" : "pawn";
        headline = `Gives up a ${piece} and stays winning.`;
    }

    const steps = line.map((step) => `${step.label} ${step.text}`);
    return { headline, facts: evalFact(analysis.evalBefore, after), steps };
}

function explainLoss(game: GameData, analysis: MoveAnalysis): MoveExplanation | null {
    const move = game.moves[analysis.moveIndex];
    if (!move) return null;
    const before = analysis.evalBefore;
    const after = analysis.evalAfter;
    const facts: { label: string; value: string }[] = [];
    const reply = after?.pv?.length ? describeLine(move.fenAfter, [after.pv[0]], 1)[0] : undefined;
    const swing =
        before && after && before.whiteType === "cp" && after.whiteType === "cp"
            ? Math.abs(before.whiteScore - after.whiteScore) / 100
            : 0;

    let headline = "Big drop in advantage.";
    if (after?.whiteType === "mate") {
        headline = `Walks into mate in ${Math.abs(after.whiteScore)}.`;
    } else if (reply?.captured) {
        const who = move.color === "w" ? "Black" : "White";
        headline = `${cap(pieceName(reply.captured))} on ${reply.to} is hanging — ${who} takes it.`;
    } else if (swing >= 1) {
        headline = `Throws away ${swing.toFixed(1)} pawn${swing >= 2 ? "s" : ""}.`;
    }

    if (swing >= 1) {
        facts.push({ label: "Loses", value: `${swing.toFixed(1)} pawn${swing >= 2 ? "s" : ""}` });
    }
    facts.push(...evalFact(before, after));
    if (analysis.bestSan && analysis.bestSan !== analysis.playedSan) {
        const number = move.color === "w" ? `${move.moveNumber}.` : `${move.moveNumber}…`;
        facts.push({ label: "Best", value: `${number} ${analysis.bestSan}` });
    }
    if (reply && !reply.captured) {
        facts.push({ label: "Then", value: `${reply.label} ${reply.san}` });
    }
    return { headline, facts };
}

function cap(text: string): string {
    return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Short, scannable reason for a brilliant, mistake or blunder. */
export function explainMove(game: GameData, analysis: MoveAnalysis): MoveExplanation | null {
    if (analysis.classification === "brilliant") return explainBrilliant(game, analysis);
    if (analysis.classification === "blunder" || analysis.classification === "mistake") return explainLoss(game, analysis);
    return null;
}

export function getKeyMoments(report: GameReport, side?: Color): MoveAnalysis[] {
    const pool = side ? report.moves.filter((m) => m.color === side) : report.moves;
    const losses = pool
        .filter((m) => m.loss >= 10 && m.classification !== "book" && m.classification !== "forced")
        .sort((a, b) => b.loss - a.loss)
        .slice(0, 6);
    const brilliants = pool.filter((m) => m.classification === "brilliant").slice(0, 3);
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
