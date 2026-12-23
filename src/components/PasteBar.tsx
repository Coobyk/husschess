import { useState } from "react";
import { Clipboard, Link2, Loader2, User } from "./icons";
import type { GameData } from "../types";
import { gameFromPgn, normalizeFenInput } from "../lib/chessUtils";

interface Props {
    onLoadGame: (game: GameData) => void;
    onLoadFen: (fen: string) => void;
}

interface LichessPlayer {
    user?: { name?: string; id?: string };
    rating?: number;
}

interface LichessSearchGame {
    id: string;
    speed?: string;
    rated?: boolean;
    createdAt?: number;
    status?: string;
    winner?: "white" | "black";
    opening?: { eco?: string; name?: string };
    players?: { white?: LichessPlayer; black?: LichessPlayer };
}

const LICHESS_GAME = /lichess\.org\/(?:game\/)?([A-Za-z0-9]{8})/;
const LICHESS_USER = /lichess\.org\/@\/([A-Za-z0-9_-]{2,30})/;
const LOOKS_LIKE_URL = /^https?:\/\//i;
const LOOKS_LIKE_FEN = /(^|\s)[rnbqkRNBQK1-8/]{15,}\s+[wb]\s/;
const BARE_USERNAME = /^@?([A-Za-z0-9_-]{2,30})$/;
const BARE_GAME_ID = /^[A-Za-z0-9]{8}$/;

type Kind = "url" | "fen" | "pgn" | "user" | "gameid";

function detect(raw: string): { kind: Kind; value: string } {
    if (LOOKS_LIKE_URL.test(raw)) {
        const user = raw.match(LICHESS_USER);
        if (user) return { kind: "user", value: user[1] };
        return { kind: "url", value: raw };
    }
    if (LOOKS_LIKE_FEN.test(raw)) return { kind: "fen", value: raw };
    const bare = raw.match(BARE_USERNAME);
    if (bare) {
        if (BARE_GAME_ID.test(bare[1])) return { kind: "gameid", value: bare[1] };
        return { kind: "user", value: bare[1] };
    }
    return { kind: "pgn", value: raw };
}

function resultLabel(game: LichessSearchGame): string {
    if (game.winner === "white") return "1–0";
    if (game.winner === "black") return "0–1";
    if (game.status === "draw" || game.status === "stalemate") return "½–½";
    return game.status === "started" ? "live" : "—";
}

function formatDate(createdAt?: number): string {
    if (!createdAt) return "";
    return new Date(createdAt).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/**
 * One field for everything: a Lichess game link, a Lichess username, a PGN or a
 * FEN. The kind is detected from the text, so there are no tabs or modes.
 */
export function PasteBar({ onLoadGame, onLoadFen }: Props) {
    const [value, setValue] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [results, setResults] = useState<{ user: string; games: LichessSearchGame[] } | null>(null);

    const loadPgn = (text: string, source: GameData["source"]) => {
        onLoadGame(gameFromPgn(text, source));
    };

    const loadLink = async (raw: string) => {
        const lichess = raw.match(LICHESS_GAME);
        let pgn: string | null = null;
        if (lichess) {
            const res = await fetch(`https://lichess.org/game/export/${lichess[1]}?evals=false&clocks=false&literate=false`);
            if (res.ok) pgn = await res.text();
        }
        if (!pgn) {
            const res = await fetch(`/api/import?url=${encodeURIComponent(raw)}`);
            const payload = (await res.json().catch(() => null)) as { pgn?: string; error?: string } | null;
            if (res.ok && payload?.pgn) pgn = payload.pgn;
            else if (payload?.error) throw new Error(payload.error);
            else if (!res.ok) throw new Error(`Couldn't fetch that game (HTTP ${res.status}).`);
        }
        if (!pgn) throw new Error("Couldn't find a game at that link.");
        loadPgn(pgn, "url");
    };

    const loadGameId = async (id: string) => {
        const res = await fetch(`https://lichess.org/game/export/${id}?evals=false&clocks=false&literate=false`);
        if (!res.ok) throw new Error(`Couldn't fetch that game (HTTP ${res.status}).`);
        loadPgn(await res.text(), "url");
    };

    const searchUser = async (name: string) => {
        const res = await fetch(
            `https://lichess.org/api/games/user/${encodeURIComponent(name)}?max=20&moves=false&clocks=false&evals=false&opening=true&sort=dateDesc`,
            { headers: { Accept: "application/x-ndjson" } }
        );
        if (res.status === 429) throw new Error("Lichess is rate limiting searches — wait a minute and try again.");
        if (!res.ok) throw new Error(`Couldn't load games for “${name}” (HTTP ${res.status}).`);
        const text = await res.text();
        if (text.trimStart().startsWith("<")) throw new Error(`Couldn't load games for “${name}”.`);
        const games: LichessSearchGame[] = text
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean)
            .map((line) => {
                try {
                    return JSON.parse(line) as LichessSearchGame;
                } catch {
                    return null;
                }
            })
            .filter((g): g is LichessSearchGame => !!g && typeof g.id === "string");
        if (!games.length) throw new Error(`No finished games found for “${name}”.`);
        setResults({ user: name, games });
    };

    const submit = async (rawValue = value) => {
        const raw = rawValue.trim();
        if (!raw || busy) return;
        setBusy(true);
        setError(null);
        setResults(null);
        try {
            const { kind, value: parsed } = detect(raw);
            if (kind === "user") {
                await searchUser(parsed);
                return;
            }
            if (kind === "gameid") {
                // An 8-character token is either a Lichess game id or a username;
                // try the game first and fall back to a username search.
                try {
                    await loadGameId(parsed);
                    setValue("");
                    return;
                } catch {
                    await searchUser(parsed);
                    return;
                }
            }
            if (kind === "url") {
                await loadLink(parsed);
            } else if (kind === "fen") {
                onLoadFen(normalizeFenInput(parsed));
            } else {
                loadPgn(parsed, "pgn");
            }
            setValue("");
        } catch (err) {
            const message = (err as Error).message || "Couldn't load that.";
            setError(
                /chess\.com/i.test(raw) && /fetch|block|challenge|HTTP|import/i.test(message)
                    ? "Chess.com blocks automatic downloads — copy the game's PGN instead."
                    : message
            );
        } finally {
            setBusy(false);
        }
    };

    const pasteFromClipboard = async () => {
        try {
            const text = (await navigator.clipboard.readText()).trim();
            if (!text) {
                setError("Your clipboard is empty.");
                return;
            }
            setValue(text);
            setError(null);
            await submit(text);
        } catch {
            setError("Your browser blocked clipboard access — paste manually instead.");
        }
    };

    return (
        <div className="analyze-bar">
            <form
                className="analyze-form"
                onSubmit={(e) => {
                    e.preventDefault();
                    void submit();
                }}
            >
                <Link2 size={17} className="analyze-icon" />
                <input
                    className="analyze-input"
                    value={value}
                    placeholder="Lichess link, username, PGN or FEN"
                    spellCheck={false}
                    autoComplete="off"
                    onChange={(e) => {
                        setValue(e.target.value);
                        setError(null);
                        setResults(null);
                    }}
                    onPaste={(e) => {
                        const pasted = e.clipboardData.getData("text").trim();
                        if (!pasted) return;
                        e.preventDefault();
                        setValue(pasted);
                        void submit(pasted);
                    }}
                />
                {!value.trim() && !busy && (
                    <button
                        type="button"
                        className="analyze-paste"
                        onClick={() => void pasteFromClipboard()}
                        title="Paste from clipboard"
                        aria-label="Paste from clipboard"
                    >
                        <Clipboard size={16} />
                    </button>
                )}
                <button type="submit" className="analyze-submit" disabled={busy || !value.trim()}>
                    {busy ? <Loader2 size={16} className="spin" /> : null}
                    {busy ? "Loading…" : "Analyse"}
                </button>
            </form>

            {results && (
                <div className="game-results">
                    <div className="game-results-head">
                        <User size={14} />
                        <span>
                            {results.games.length} games by <strong>{results.user}</strong>
                        </span>
                        <button type="button" className="game-results-close" onClick={() => setResults(null)}>
                            Clear
                        </button>
                    </div>
                    <div className="game-results-list">
                        {results.games.map((game) => {
                            const white = game.players?.white;
                            const black = game.players?.black;
                            const meta = [game.speed, formatDate(game.createdAt), game.opening?.eco].filter(Boolean).join(" · ");
                            return (
                                <button
                                    type="button"
                                    key={game.id}
                                    className="game-result"
                                    onClick={() => {
                                        void (async () => {
                                            setBusy(true);
                                            setError(null);
                                            try {
                                                await loadGameId(game.id);
                                                setResults(null);
                                                setValue("");
                                            } catch (err) {
                                                setError((err as Error).message || "Couldn't load that game.");
                                            } finally {
                                                setBusy(false);
                                            }
                                        })();
                                    }}
                                >
                                    <span className="game-result-players">
                                        <span className="game-result-white">
                                            {white?.user?.name ?? "Anonymous"}
                                            {white?.rating ? <em> {white.rating}</em> : null}
                                        </span>
                                        <span className="game-result-vs">vs</span>
                                        <span className="game-result-black">
                                            {black?.user?.name ?? "Anonymous"}
                                            {black?.rating ? <em> {black.rating}</em> : null}
                                        </span>
                                    </span>
                                    <span className="game-result-meta">
                                        <span className="game-result-score">{resultLabel(game)}</span>
                                        {meta}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}

            {error && <div className="analyze-error">{error}</div>}
        </div>
    );
}

