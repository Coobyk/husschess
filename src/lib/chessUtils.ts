import { Chess } from "chess.js";
import type { Color, EngineLine, GameData, GameMove } from "../types";
import openings from "../data/openings.json";

export const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
export const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"] as const;

const openingsMap = openings as Record<string, string>;
const sanCache = new Map<string, string[]>();

export const PIECE_VALUES: Record<string, number> = {
    p: 1,
    n: 3,
    b: 3,
    r: 5,
    q: 9,
    k: 0
};

export const PIECE_NAMES: Record<string, string> = {
    p: "Pawn",
    n: "Knight",
    b: "Bishop",
    r: "Rook",
    q: "Queen",
    k: "King"
};

export function stripFen(fen: string): string {
    return fen.trim().split(/\s+/).slice(0, 4).join(" ");
}

export function sideToMove(fen: string): Color {
    return fen.split(/\s+/)[1] === "b" ? "b" : "w";
}

export function squareColor(sq: string): "light" | "dark" {
    const file = sq.charCodeAt(0) - 97;
    const rank = parseInt(sq[1], 10) - 1;
    return (file + rank) % 2 === 0 ? "dark" : "light";
}

export function squareName(file: number, rank: number): string {
    return FILES[file] + String(rank + 1);
}

/** Map of square -> piece ({ type, color }) parsed from a FEN. */
export function boardFromFen(fen: string): (null | { type: string; color: Color })[][] {
    const rows = fen.split(/\s+/)[0].split("/");
    const board: (null | { type: string; color: Color })[][] = [];
    for (const row of rows) {
        const rank: (null | { type: string; color: Color })[] = [];
        for (const ch of row) {
            if (/\d/.test(ch)) {
                for (let i = 0; i < Number(ch); i++) rank.push(null);
            } else {
                const color: Color = ch === ch.toUpperCase() ? "w" : "b";
                rank.push({ type: ch.toLowerCase(), color });
            }
        }
        board.push(rank);
    }
    return board;
}

export function materialForWhite(fen: string): number {
    const board = boardFromFen(fen);
    let score = 0;
    for (const row of board) {
        for (const piece of row) {
            if (!piece) continue;
            const value = PIECE_VALUES[piece.type] ?? 0;
            score += piece.color === "w" ? value : -value;
        }
    }
    return score;
}

/** Convert a UCI move (e2e4, e7e8q) to SAN in the given position. */
export function pieceName(code: string | undefined): string {
    if (!code) return "piece";
    return (PIECE_NAMES[code.toLowerCase()] ?? "Piece").toLowerCase();
}

export interface DescribedMove {
    /** Turn label, e.g. "24." or "24…". */
    label: string;
    san: string;
    /** Plain-English description, e.g. "Bishop takes the rook on e4, check". */
    text: string;
    piece: string;
    captured?: string;
    to: string;
}

/** Describe a line move by move in plain English, with piece names and squares. */
export function describeLine(fen: string, pv: string[], max = 4): DescribedMove[] {
    const out: DescribedMove[] = [];
    try {
        const chess = new Chess(fen);
        const parts = fen.split(" ");
        let turn: Color = parts[1] === "b" ? "b" : "w";
        let number = Number(parts[5] || 1) || 1;
        for (const uci of pv.slice(0, max)) {
            if (!uci || uci.length < 4) break;
            const move = chess.move({
                from: uci.slice(0, 2),
                to: uci.slice(2, 4),
                promotion: uci.length > 4 ? uci[4] : undefined
            });
            if (!move) break;
            const label = turn === "w" ? `${number}.` : `${number}…`;
            const piece = pieceName(move.piece);
            let text: string;
            if (move.flags.includes("k")) text = "castles kingside";
            else if (move.flags.includes("q")) text = "castles queenside";
            else if (move.captured) text = `${cap(piece)} takes the ${pieceName(move.captured)} on ${move.to}`;
            else text = `${cap(piece)} to ${move.to}`;
            if (move.san.includes("#")) text += " — checkmate";
            else if (move.san.includes("+")) text += ", check";
            out.push({ label, san: move.san, text, piece, captured: move.captured, to: move.to });
            if (turn === "b") number++;
            turn = turn === "w" ? "b" : "w";
        }
    } catch {
        // ignore malformed lines
    }
    return out;
}

function cap(text: string): string {
    return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Convert an engine principal variation into numbered SAN segments. */
export function pvToSan(fen: string, pv: string[], max = 4): string[] {
    const out: string[] = [];
    try {
        const chess = new Chess(fen);
        const parts = fen.split(" ");
        let turn: Color = parts[1] === "b" ? "b" : "w";
        let number = Number(parts[5] || 1) || 1;
        for (const uci of pv.slice(0, max)) {
            if (!uci || uci.length < 4) break;
            const move = chess.move({
                from: uci.slice(0, 2),
                to: uci.slice(2, 4),
                promotion: uci.length > 4 ? uci[4] : undefined
            });
            if (!move) break;
            out.push(`${turn === "w" ? `${number}.` : `${number}…`} ${move.san}`);
            if (turn === "b") number++;
            turn = turn === "w" ? "b" : "w";
        }
    } catch {
        // ignore malformed lines
    }
    return out;
}

export function uciToSan(fen: string, uci: string): string | null {
    if (!uci || uci.length < 4) return null;
    try {
        const chess = new Chess(fen);
        const move = chess.move({
            from: uci.slice(0, 2),
            to: uci.slice(2, 4),
            promotion: uci.length > 4 ? uci[4] : undefined
        });
        return move ? move.san : null;
    } catch {
        return null;
    }
}

/** Convert a list of UCI moves from a position into readable SAN. */
export function uciPvToSan(fen: string, pv: string[], maxMoves = 12): string[] {
    if (!pv.length) return [];
    const key = `${fen}|${pv.slice(0, maxMoves).join(" ")}`;
    const cached = sanCache.get(key);
    if (cached) return cached;

    const result: string[] = [];
    try {
        const chess = new Chess(fen);
        for (let i = 0; i < Math.min(pv.length, maxMoves); i++) {
            const uci = pv[i];
            if (!uci || uci.length < 4) break;
            try {
                const move = chess.move({
                    from: uci.slice(0, 2),
                    to: uci.slice(2, 4),
                    promotion: uci.length > 4 ? uci[4] : undefined
                });
                result.push(move.san);
            } catch {
                break;
            }
        }
    } catch {
        // ignore
    }
    if (sanCache.size > 4000) sanCache.clear();
    sanCache.set(key, result);
    return result;
}

/** Convert engine score (side-to-move POV) to White's POV. */
export function toWhiteScore(type: "cp" | "mate", score: number, side: Color): { type: "cp" | "mate"; score: number } {
    const sign = side === "w" ? 1 : -1;
    return { type, score: score * sign };
}

export function formatEval(type: "cp" | "mate", whiteScore: number): string {
    if (type === "mate") {
        if (whiteScore === 0) return "#";
        return `${whiteScore > 0 ? "+" : "-"}M${Math.abs(whiteScore)}`;
    }
    const pawns = whiteScore / 100;
    if (Math.abs(pawns) < 0.005) return "0.00";
    return `${pawns > 0 ? "+" : "−"}${Math.abs(pawns).toFixed(2)}`;
}

export function formatEvalShort(type: "cp" | "mate", whiteScore: number): string {
    if (type === "mate") return `${whiteScore > 0 ? "+" : "−"}M${Math.abs(whiteScore)}`;
    const pawns = whiteScore / 100;
    const rounded = Math.round(pawns * 10) / 10;
    if (rounded === 0) return "0.0";
    return `${rounded > 0 ? "+" : "−"}${Math.abs(rounded).toFixed(1)}`;
}

/** Lichess-style win probability (0..100) from White's POV. */
export function winPercentWhite(type: "cp" | "mate", whiteScore: number): number {
    if (type === "mate") return whiteScore > 0 ? 100 : 0;
    return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * whiteScore)) - 1);
}

/** Numeric value for comparing White-perspective evaluations. */
export function evalValueWhite(type: "cp" | "mate", whiteScore: number): number {
    if (type === "mate") return whiteScore > 0 ? 10000 - Math.min(Math.abs(whiteScore), 50) * 10 : -10000 + Math.min(Math.abs(whiteScore), 50) * 10;
    return whiteScore;
}

export function lineToWhite(line: EngineLine | null | undefined): { type: "cp" | "mate"; score: number } | null {
    if (!line) return null;
    return { type: line.whiteType, score: line.whiteScore };
}

export function lookupOpening(fen: string): { eco: string; name: string } | null {
    const raw = openingsMap[stripFen(fen)];
    if (!raw) return null;
    const [eco, name] = raw.split("|");
    return { eco, name: name ?? "" };
}

export function getOpeningForGame(game: GameData): string | undefined {
    if (game.startFen !== START_FEN) return undefined;
    let opening: string | undefined;
    for (const move of game.moves) {
        const found = lookupOpening(move.fenAfter);
        if (found) opening = `${found.eco} · ${found.name}`;
    }
    return opening;
}

export function isStandardStart(fen: string): boolean {
    return stripFen(fen) === stripFen(START_FEN);
}

export function parseHeaders(pgn: string): Record<string, string> {
    const headers: Record<string, string> = {};
    const re = /^\s*\[([A-Za-z0-9_]+)\s+"((?:[^"\\]|\\.)*)"\]\s*$/gm;
    let match: RegExpExecArray | null;
    while ((match = re.exec(pgn))) {
        headers[match[1]] = match[2].replace(/\\"/g, '"');
    }
    return headers;
}

/** Normalize PGN text and return the first game if multiple games are present. */
export function firstGamePgn(pgn: string): { pgn: string; count: number } {
    const text = pgn.replace(/\r\n?/g, "\n").trim();
    const chunks = text.split(/\n(?=\s*\[Event\s+")/).filter((x) => x.trim());
    if (chunks.length > 1 && /\[Event\s+"/.test(chunks[0])) {
        return { pgn: chunks[0].trim(), count: chunks.length };
    }
    return { pgn: text, count: 1 };
}

export function movesFromChess(chess: Chess, startFen: string): GameMove[] {
    const moves: GameMove[] = [];
    let replay = new Chess(startFen);
    let index = 0;
    const verbose = chess.history({ verbose: true });
    for (const m of verbose) {
        const before = replay.fen();
        let applied;
        try {
            applied = replay.move({ from: m.from, to: m.to, promotion: m.promotion });
        } catch {
            break;
        }
        if (!applied) break;
        const after = replay.fen();
        index++;
        moves.push({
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
            moveNumber: Math.floor((index - 1) / 2) + 1,
            isCheck: replay.isCheck(),
            isMate: replay.isCheckmate()
        });
    }
    return moves;
}

export function gameFromPgn(rawPgn: string, source: GameData["source"] = "pgn"): GameData {
    const { pgn, count } = firstGamePgn(rawPgn);
    if (!pgn.trim()) throw new Error("The PGN is empty.");
    const headers = parseHeaders(pgn);

    let startFen = START_FEN;
    if (headers.SetUp === "1" && headers.FEN) startFen = headers.FEN;

    const chess = new Chess();
    let loaded = false;
    try {
        if (startFen !== START_FEN) {
            chess.load(startFen);
            // Parse moves without relying on SetUp headers.
            const body = pgn
                .replace(/^\s*\[[^\]]*\]\s*$/gm, "")
                .replace(/\{[^}]*\}/g, " ")
                .replace(/;[^\n]*/g, " ")
                .trim();
            if (body) chess.loadPgn(body);
        } else {
            chess.loadPgn(pgn);
        }
        loaded = true;
    } catch (err) {
        // Retry with a more forgiving cleanup (strip variations/comments).
        try {
            const cleaned = pgn
                .replace(/^\s*\[[^\]]*\]\s*$/gm, "")
                .replace(/\{[^}]*\}/g, " ")
                .replace(/\([^()]*\)/g, " ")
                .replace(/;[^\n]*/g, " ")
                .trim();
            chess.loadPgn(cleaned);
            loaded = true;
        } catch {
            loaded = false;
        }
    }

    if (!loaded) {
        throw new Error("Couldn't parse that PGN. Check that moves are in standard algebraic notation.");
    }

    const moves = movesFromChess(chess, startFen);
    if (!moves.length && startFen === START_FEN) {
        throw new Error("No moves were found in that PGN.");
    }

    return {
        id: `game-${Date.now()}`,
        startFen,
        moves,
        headers,
        result: headers.Result,
        pgn: pgn.trim() + "\n",
        source
    };
}

export function makeGameFromMoves(startFen: string, moves: GameMove[], headers: Record<string, string>, source: GameData["source"]): GameData {
    return {
        id: `game-${Date.now()}`,
        startFen,
        moves,
        headers,
        result: headers.Result,
        pgn: buildPgn(startFen, headers, moves),
        source
    };
}

export function buildPgn(startFen: string, headers: Record<string, string>, moves: GameMove[]): string {
    const merged: Record<string, string> = {
        Event: "Husschess Analysis",
        Site: "Husschess",
        Date: new Date().toISOString().slice(0, 10).replace(/-/g, "."),
        Round: "-",
        White: "White",
        Black: "Black",
        Result: "*",
        ...headers
    };
    if (startFen !== START_FEN) {
        merged.SetUp = "1";
        merged.FEN = startFen;
    }
    const lines = Object.entries(merged)
        .filter(([, v]) => v !== undefined && v !== "")
        .map(([k, v]) => `[${k} "${String(v).replace(/"/g, '\\"')}"]`);
    const body: string[] = [];
    let moveNo = 1;
    let needNumber = startFen !== START_FEN ? sideToMove(startFen) === "w" : true;
    if (startFen !== START_FEN) {
        const parts = startFen.split(/\s+/);
        moveNo = parseInt(parts[5] || "1", 10) || 1;
    }
    const startSide = sideToMove(startFen);
    let side = startSide;
    for (const move of moves) {
        if (side === "w") {
            body.push(`${moveNo}. ${move.san}`);
        } else {
            if (!body.length || needNumber) {
                body.push(`${moveNo}... ${move.san}`);
            } else {
                body.push(move.san);
            }
        }
        needNumber = false;
        if (side === "w") {
            side = "b";
        } else {
            side = "w";
            moveNo++;
        }
    }
    body.push(merged.Result && merged.Result !== "*" ? merged.Result : "*");
    return lines.join("\n") + "\n\n" + body.join(" ") + "\n";
}

/** Build a GameData by replaying a list of {from,to,promotion} moves. */
export function replayMoves(startFen: string, list: { from: string; to: string; promotion?: string }[]): { moves: GameMove[]; chess: Chess } {
    const chess = new Chess(startFen);
    const moves: GameMove[] = [];
    let i = 0;
    for (const m of list) {
        const before = chess.fen();
        const applied = chess.move({ from: m.from, to: m.to, promotion: m.promotion });
        if (!applied) break;
        i++;
        moves.push({
            san: applied.san,
            from: applied.from,
            to: applied.to,
            promotion: applied.promotion,
            color: applied.color as Color,
            piece: applied.piece,
            captured: applied.captured,
            flags: applied.flags,
            fenBefore: before,
            fenAfter: chess.fen(),
            moveNumber: Math.floor((i - 1) / 2) + 1,
            isCheck: chess.isCheck(),
            isMate: chess.isCheckmate()
        });
    }
    return { moves, chess };
}

export function legalMovesFrom(fen: string): { from: string; to: string; promotion?: string; san: string; captured?: string }[] {
    const chess = new Chess(fen);
    return chess.moves({ verbose: true }).map((m) => ({
        from: m.from,
        to: m.to,
        promotion: m.promotion,
        san: m.san,
        captured: m.captured
    }));
}

export function kingSquare(fen: string, color: Color): string | null {
    const board = boardFromFen(fen);
    for (let rank = 0; rank < 8; rank++) {
        for (let file = 0; file < 8; file++) {
            const p = board[rank][file];
            if (p && p.type === "k" && p.color === color) {
                return squareName(file, 7 - rank);
            }
        }
    }
    return null;
}

export function pieceAt(fen: string, sq: string): { type: string; color: Color } | null {
    const board = boardFromFen(fen);
    const file = sq.charCodeAt(0) - 97;
    const rank = 8 - parseInt(sq[1], 10);
    if (file < 0 || file > 7 || rank < 0 || rank > 7) return null;
    return board[rank][file];
}

export function capturedList(fen: string): { w: string[]; b: string[] } {
    const board = boardFromFen(fen);
    const counts: Record<string, number> = {};
    for (const row of board) {
        for (const p of row) {
            if (!p) continue;
            const key = p.color + p.type;
            counts[key] = (counts[key] ?? 0) + 1;
        }
    }
    const initial: Record<string, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 };
    const missing = (color: Color) => {
        const out: string[] = [];
        for (const type of ["q", "r", "b", "n", "p"]) {
            const have = counts[color + type] ?? 0;
            const lost = Math.max(0, initial[type] - have);
            for (let i = 0; i < lost; i++) out.push(type);
        }
        return out;
    };
    return { w: missing("w"), b: missing("b") };
}

export function normalizeFenInput(fen: string): string {
    const trimmed = fen.trim();
    try {
        const chess = new Chess(trimmed);
        return chess.fen();
    } catch {
        throw new Error("That is not a valid FEN position.");
    }
}

/** Build a FEN from an edited board with side to move and castling flags. */
export function buildFenFromBoard(
    board: (null | { type: string; color: Color })[][],
    side: Color,
    castling: { K: boolean; Q: boolean; k: boolean; q: boolean }
): string {
    const rows: string[] = [];
    for (const row of board) {
        let s = "";
        let empty = 0;
        for (const p of row) {
            if (!p) {
                empty++;
            } else {
                if (empty) {
                    s += empty;
                    empty = 0;
                }
                s += p.color === "w" ? p.type.toUpperCase() : p.type;
            }
        }
        if (empty) s += empty;
        rows.push(s);
    }
    const castle = `${castling.K ? "K" : ""}${castling.Q ? "Q" : ""}${castling.k ? "k" : ""}${castling.q ? "q" : ""}` || "-";
    return `${rows.join("/")} ${side} ${castle} - 0 1`;
}

/** Parse a list of moves to classify the phase or add half-move clocks. */
export function withFullMoveNumbers(fen: string): string {
    return fen;
}
