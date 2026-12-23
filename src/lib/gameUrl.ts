import type { GameData } from "../types";
import { gameFromPgn } from "./chessUtils";

const PGN_PARAM = "pgn";
const PLY_PARAM = "ply";
const GZIP_PREFIX = "g.";
const RAW_PREFIX = "r.";

function toBase64Url(bytes: Uint8Array): string {
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array {
    const padded = value.replace(/-/g, "+").replace(/_/g, "/");
    const binary = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
}

async function gzip(text: string): Promise<Uint8Array | null> {
    if (typeof CompressionStream === "undefined") return null;
    try {
        const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
        return new Uint8Array(await new Response(stream).arrayBuffer());
    } catch {
        return null;
    }
}

async function gunzip(bytes: Uint8Array): Promise<string | null> {
    if (typeof DecompressionStream === "undefined") return null;
    try {
        const stream = new Blob([bytes.slice()]).stream().pipeThrough(new DecompressionStream("gzip"));
        return await new Response(stream).text();
    } catch {
        return null;
    }
}

/** Read a game (and the ply to show) back out of the current URL. */
export async function readGameFromUrl(): Promise<{ game: GameData; ply: number } | null> {
    if (typeof window === "undefined") return null;
    const params = new URLSearchParams(window.location.search);
    const raw = params.get(PGN_PARAM);
    if (!raw) return null;

    let pgn: string | null = null;
    if (raw.startsWith(GZIP_PREFIX)) pgn = await gunzip(fromBase64Url(raw.slice(GZIP_PREFIX.length)));
    else if (raw.startsWith(RAW_PREFIX)) pgn = raw.slice(RAW_PREFIX.length);
    else pgn = raw;
    if (!pgn || !pgn.trim()) return null;

    try {
        const game = gameFromPgn(pgn, "pgn");
        const plyRaw = Number(params.get(PLY_PARAM));
        const ply = Number.isFinite(plyRaw) ? Math.max(0, Math.min(game.moves.length, Math.round(plyRaw))) : 0;
        return { game, ply };
    } catch {
        return null;
    }
}

/** Keep the address bar in step with the game on screen so a refresh restores it. */
export async function syncGameUrl(game: GameData | null, ply: number): Promise<void> {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    const previous = url.searchParams.get(PGN_PARAM);

    if (!game) {
        if (!previous) return;
        url.searchParams.delete(PGN_PARAM);
        url.searchParams.delete(PLY_PARAM);
        window.history.replaceState(null, "", url.toString());
        return;
    }

    const compressed = await gzip(game.pgn);
    const next = compressed ? `${GZIP_PREFIX}${toBase64Url(compressed)}` : `${RAW_PREFIX}${game.pgn}`;
    if (previous !== next) url.searchParams.set(PGN_PARAM, next);
    if (ply > 0) url.searchParams.set(PLY_PARAM, String(ply));
    else url.searchParams.delete(PLY_PARAM);
    window.history.replaceState(null, "", url.toString());
}
