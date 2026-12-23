import { useRef, useState } from "react";
import { Link2, Loader2 } from "lucide-react";
import type { GameData } from "../types";
import { gameFromPgn, normalizeFenInput } from "../lib/chessUtils";

interface Props {
    onLoadGame: (game: GameData) => void;
    onLoadFen: (fen: string) => void;
}

const LICHESS_GAME = /lichess\.org\/(?:game\/)?([A-Za-z0-9]{8})/;
const LOOKS_LIKE_URL = /^https?:\/\//i;
const LOOKS_LIKE_FEN = /(^|\s)[rnbqkRNBQK1-8/]{15,}\s+[wb]\s/;

type Kind = "url" | "fen" | "pgn";

function detect(raw: string): Kind {
    if (LOOKS_LIKE_URL.test(raw)) return "url";
    if (LOOKS_LIKE_FEN.test(raw)) return "fen";
    return "pgn";
}

/**
 * One field for everything: a Lichess game link, a PGN, or a FEN. The kind is
 * detected from the pasted text, so there are no tabs or modes to pick.
 */
export function PasteBar({ onLoadGame, onLoadFen }: Props) {
    const [value, setValue] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    const loadPgn = (text: string, source: GameData["source"]) => {
        onLoadGame(gameFromPgn(text, source));
    };

    const loadUrl = async (raw: string) => {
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

    const submit = async (rawValue = value) => {
        const raw = rawValue.trim();
        if (!raw || busy) return;
        setBusy(true);
        setError(null);
        try {
            const kind = detect(raw);
            if (kind === "url") {
                await loadUrl(raw);
            } else if (kind === "fen") {
                onLoadFen(normalizeFenInput(raw));
            } else {
                loadPgn(raw, "pgn");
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
                    ref={inputRef}
                    className="analyze-input"
                    value={value}
                    placeholder="Paste a Lichess game link, a PGN, or a FEN"
                    spellCheck={false}
                    autoComplete="off"
                    onChange={(e) => {
                        setValue(e.target.value);
                        setError(null);
                    }}
                    onPaste={(e) => {
                        const pasted = e.clipboardData.getData("text").trim();
                        if (!pasted) return;
                        e.preventDefault();
                        setValue(pasted);
                        void submit(pasted);
                    }}
                />
                <button type="submit" className="analyze-submit" disabled={busy || !value.trim()}>
                    {busy ? <Loader2 size={16} className="spin" /> : null}
                    {busy ? "Loading…" : "Analyse"}
                </button>
            </form>
            {error && <div className="analyze-error">{error}</div>}
        </div>
    );
}
