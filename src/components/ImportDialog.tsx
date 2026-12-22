import { useEffect, useRef, useState } from "react";
import { ClipboardPaste, FileText, Globe, Link2, Loader2, Upload, X } from "lucide-react";
import type { GameData } from "../types";
import { gameFromPgn, normalizeFenInput } from "../lib/chessUtils";
import { EXAMPLE_GAMES } from "../data/examples";

interface Props {
    open: boolean;
    onClose: () => void;
    onLoadGame: (game: GameData) => void;
    onLoadFen: (fen: string) => void;
}

type Tab = "pgn" | "url" | "fen" | "examples";

export function ImportDialog({ open, onClose, onLoadGame, onLoadFen }: Props) {
    const [tab, setTab] = useState<Tab>("pgn");
    const [pgnText, setPgnText] = useState("");
    const [url, setUrl] = useState("");
    const [fen, setFen] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [fileName, setFileName] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const fileRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (open) {
            setError(null);
            setNotice(null);
            setBusy(false);
        }
    }, [open]);

    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") onClose();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [open, onClose]);

    if (!open) return null;

    const loadPgn = (text: string, source: GameData["source"] = "pgn") => {
        try {
            const game = gameFromPgn(text, source);
            onLoadGame(game);
            onClose();
        } catch (err) {
            setError((err as Error).message || "Couldn't parse that PGN.");
        }
    };

    const handleFile = (file: File) => {
        if (file.size > 5 * 1024 * 1024) {
            setError("That file is too large (max 5 MB).");
            return;
        }
        setFileName(file.name);
        const reader = new FileReader();
        reader.onload = () => {
            const text = String(reader.result ?? "");
            setPgnText(text);
            setTab("pgn");
            setError(null);
            setNotice(`Loaded ${file.name} — review it and press “Analyze this game”.`);
        };
        reader.onerror = () => setError("Couldn't read that file.");
        reader.readAsText(file);
    };

    const importUrl = async () => {
        const raw = url.trim();
        if (!raw) {
            setError("Paste a Lichess or Chess.com game link first.");
            return;
        }
        // If someone pasted a PGN into the link box, just use it.
        if (/\[Event\s+"/.test(raw) || /\b1\.\s*[a-hNBO]/.test(raw)) {
            loadPgn(raw, "url");
            return;
        }
        setBusy(true);
        setError(null);
        try {
            let pgn: string | null = null;
            const lichessMatch = raw.match(/lichess\.org\/(?:game\/)?([A-Za-z0-9]{8})/);
            if (lichessMatch) {
                const res = await fetch(
                    `https://lichess.org/game/export/${lichessMatch[1]}?evals=false&clocks=false&literate=false`
                );
                if (res.ok) pgn = await res.text();
            }
            if (!pgn) {
                const res = await fetch(`/api/import?url=${encodeURIComponent(raw)}`);
                let payload: { pgn?: string; error?: string } | null = null;
                try {
                    payload = await res.json();
                } catch {
                    payload = null;
                }
                if (res.ok && payload?.pgn) {
                    pgn = payload.pgn;
                } else if (payload?.error) {
                    throw new Error(payload.error);
                } else if (res.status === 404 || res.headers.get("content-type")?.includes("text/html")) {
                    throw new Error(
                        "Game import needs the deployed site's /api/import endpoint. Paste the PGN instead, or open the game on Lichess and use its link."
                    );
                } else {
                    throw new Error(`Couldn't import that link (HTTP ${res.status}).`);
                }
            }
            if (!pgn) throw new Error("Couldn't find a game at that link.");
            loadPgn(pgn, "url");
        } catch (err) {
            const msg = (err as Error).message || "Import failed.";
            setError(
                /chess\.com/i.test(raw) && /fetch|block|challenge|HTTP|import/i.test(msg)
                    ? "Chess.com blocks automated game downloads. Open the game on Chess.com, choose Share → PGN / Download, then paste the PGN in the PGN tab."
                    : msg
            );
        } finally {
            setBusy(false);
        }
    };

    const loadFen = () => {
        try {
            const normalized = normalizeFenInput(fen);
            onLoadFen(normalized);
            onClose();
        } catch (err) {
            setError((err as Error).message);
        }
    };

    return (
        <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
            <div className="modal import-modal" role="dialog" aria-modal="true" aria-label="Import a game">
                <div className="modal-head">
                    <div>
                        <h2>Import a game</h2>
                        <p className="muted small">Load a PGN, fetch a game link, or set up a position from FEN.</p>
                    </div>
                    <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
                        <X size={20} />
                    </button>
                </div>

                <div className="modal-tabs">
                    <button type="button" className={tab === "pgn" ? "active" : ""} onClick={() => { setTab("pgn"); setError(null); }}>
                        <ClipboardPaste size={15} /> PGN
                    </button>
                    <button type="button" className={tab === "url" ? "active" : ""} onClick={() => { setTab("url"); setError(null); }}>
                        <Link2 size={15} /> Game link
                    </button>
                    <button type="button" className={tab === "fen" ? "active" : ""} onClick={() => { setTab("fen"); setError(null); }}>
                        <FileText size={15} /> Position (FEN)
                    </button>
                    <button type="button" className={tab === "examples" ? "active" : ""} onClick={() => { setTab("examples"); setError(null); }}>
                        <Globe size={15} /> Famous games
                    </button>
                </div>

                <div className="modal-body">
                    {tab === "pgn" && (
                        <div className="import-tab">
                            <textarea
                                className="pgn-textarea"
                                placeholder={'[White "Player 1"]\n[Black "Player 2"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 …'}
                                value={pgnText}
                                onChange={(e) => {
                                    setPgnText(e.target.value);
                                    setError(null);
                                }}
                                spellCheck={false}
                            />
                            <div className="import-pgn-actions">
                                <button
                                    type="button"
                                    className="btn btn-secondary"
                                    onClick={() => fileRef.current?.click()}
                                >
                                    <Upload size={16} /> Upload PGN file
                                </button>
                                <input
                                    ref={fileRef}
                                    type="file"
                                    accept=".pgn,.txt,text/plain,application/x-chess-pgn"
                                    hidden
                                    onChange={(e) => {
                                        const file = e.target.files?.[0];
                                        if (file) handleFile(file);
                                        e.target.value = "";
                                    }}
                                />
                                {fileName && <span className="muted small">{fileName}</span>}
                                <button
                                    type="button"
                                    className="btn btn-primary import-submit"
                                    disabled={!pgnText.trim()}
                                    onClick={() => loadPgn(pgnText)}
                                >
                                    Analyze this game
                                </button>
                            </div>
                            <p className="muted small import-hint">
                                Supports standard PGN with headers, comments and variations. If the file contains several
                                games, the first one is loaded.
                            </p>
                        </div>
                    )}

                    {tab === "url" && (
                        <div className="import-tab">
                            <label className="field-label" htmlFor="import-url">
                                Game URL
                            </label>
                            <div className="input-row">
                                <input
                                    id="import-url"
                                    className="text-input"
                                    placeholder="https://lichess.org/abcdefgh or https://www.chess.com/game/live/…"
                                    value={url}
                                    onChange={(e) => {
                                        setUrl(e.target.value);
                                        setError(null);
                                    }}
                                    onKeyDown={(e) => e.key === "Enter" && !busy && importUrl()}
                                    spellCheck={false}
                                />
                                <button type="button" className="btn btn-primary" disabled={busy || !url.trim()} onClick={importUrl}>
                                    {busy ? <Loader2 size={16} className="spin" /> : <Link2 size={16} />}
                                    {busy ? "Fetching…" : "Import"}
                                </button>
                            </div>
                            <div className="import-note-card">
                                <strong>Lichess links</strong> work directly from the game URL. For <strong>Chess.com</strong>,
                                download the PGN from the game menu and paste it in the PGN tab if automatic import is blocked.
                            </div>
                        </div>
                    )}

                    {tab === "fen" && (
                        <div className="import-tab">
                            <label className="field-label" htmlFor="import-fen">
                                FEN position
                            </label>
                            <div className="input-row">
                                <input
                                    id="import-fen"
                                    className="text-input mono"
                                    placeholder="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
                                    value={fen}
                                    onChange={(e) => {
                                        setFen(e.target.value);
                                        setError(null);
                                    }}
                                    onKeyDown={(e) => e.key === "Enter" && loadFen()}
                                    spellCheck={false}
                                />
                                <button type="button" className="btn btn-primary" disabled={!fen.trim()} onClick={loadFen}>
                                    Load position
                                </button>
                            </div>
                            <p className="muted small import-hint">
                                Load any position, then play moves on the board to explore it with the engine. You can also
                                build a position visually in the <strong>Editor</strong> tab.
                            </p>
                        </div>
                    )}

                    {tab === "examples" && (
                        <div className="example-list">
                            {EXAMPLE_GAMES.map((ex) => (
                                <button
                                    type="button"
                                    key={ex.id}
                                    className="example-item"
                                    onClick={() => loadPgn(ex.pgn, "example")}
                                >
                                    <span className="example-title">{ex.title}</span>
                                    <span className="example-subtitle">{ex.subtitle}</span>
                                </button>
                            ))}
                        </div>
                    )}

                    {notice && <div className="alert alert-soft">{notice}</div>}
                    {error && <div className="alert alert-error">{error}</div>}
                </div>
            </div>
        </div>
    );
}
