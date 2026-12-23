import type { GameData, GameReport } from "../types";
import { START_FEN } from "./chessUtils";
import { explainMove } from "./analysis";
import { CLASSIFICATION_META } from "./classifications";

const HEADER_ORDER = ["Event", "Site", "Date", "Round", "White", "Black", "Result", "WhiteElo", "BlackElo", "ECO", "Opening"];

function formatCommentEval(scoreType: "cp" | "mate", whiteScore: number): string {
    if (scoreType === "mate") {
        const sign = whiteScore < 0 ? "-" : "";
        return `[%eval ${sign}#${Math.abs(whiteScore)}]`;
    }
    return `[%eval ${(whiteScore / 100).toFixed(2)}]`;
}

function escapeHeader(value: string): string {
    return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/**
 * The game PGN with each reviewed move annotated: the evaluated score, its
 * classification and, for mistakes/blunders/brilliants, the short explanation.
 */
export function buildAnnotatedPgn(game: GameData, report: GameReport | null): string {
    const headers: Record<string, string> = {
        Event: "Husschess Analysis",
        Site: "Husschess",
        Date: new Date().toISOString().slice(0, 10).replace(/-/g, "."),
        Round: "-",
        White: "White",
        Black: "Black",
        Result: "?",
        ...game.headers
    };
    if (!headers.Result || headers.Result === "*") headers.Result = "?";
    if (game.startFen !== START_FEN) {
        headers.SetUp = "1";
        headers.FEN = game.startFen;
    }

    const lines: string[] = [];
    for (const key of HEADER_ORDER) {
        if (headers[key] !== undefined) lines.push(`[${key} "${escapeHeader(headers[key])}"]`);
    }
    for (const [key, value] of Object.entries(headers)) {
        if (!HEADER_ORDER.includes(key) && key !== "SetUp" && key !== "FEN") {
            lines.push(`[${key} "${escapeHeader(value)}"]`);
        }
    }
    if (headers.FEN) {
        lines.push(`[FEN "${escapeHeader(headers.FEN)}"]`);
        lines.push(`[SetUp "1"]`);
    }

    const tokens: string[] = [];
    for (let i = 0; i < game.moves.length; i++) {
        const move = game.moves[i];
        if (move.color === "w") tokens.push(`${move.moveNumber}.`);
        else if (i === 0) tokens.push(`${move.moveNumber}...`);
        tokens.push(move.san);

        const analysis = report?.moves[i];
        if (!analysis) continue;
        const bits: string[] = [];
        if (analysis.evalAfter) bits.push(formatCommentEval(analysis.evalAfter.whiteType, analysis.evalAfter.whiteScore));
        const label = CLASSIFICATION_META[analysis.classification].label;
        const why = explainMove(game, analysis);
        bits.push(why ? `${label}: ${why.headline}` : label);
        tokens.push(`{ ${bits.join(" ")} }`);
    }
    tokens.push(game.result && game.result !== "*" ? game.result : headers.Result);

    // Wrap the movetext at a readable width.
    const movetext: string[] = [];
    let line = "";
    for (const token of tokens) {
        if (line && line.length + token.length + 1 > 100) {
            movetext.push(line);
            line = token;
        } else {
            line = line ? `${line} ${token}` : token;
        }
    }
    if (line) movetext.push(line);

    return `${lines.join("\n")}\n\n${movetext.join("\n")}\n`;
}
