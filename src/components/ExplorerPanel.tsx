import { useCallback, useEffect, useState } from "react";
import { BookOpen, ExternalLink, Loader2, RefreshCw } from "lucide-react";
import { sideToMove } from "../lib/chessUtils";

interface ExplorerMove {
    uci: string;
    san: string;
    white: number;
    draws: number;
    black: number;
    averageRating?: number;
}

interface ExplorerResponse {
    white: number;
    draws: number;
    black: number;
    moves: ExplorerMove[];
    opening?: { eco: string; name: string } | null;
}

interface Props {
    fen: string;
    onPlayUci: (uci: string) => void;
}

function formatCount(n: number): string {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 10_000) return `${(n / 1_000).toFixed(0)}k`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
    return String(n);
}

export function ExplorerPanel({ fen, onPlayUci }: Props) {
    const [db, setDb] = useState<"masters" | "lichess">("lichess");
    const [data, setData] = useState<ExplorerResponse | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [reloadKey, setReloadKey] = useState(0);

    useEffect(() => {
        const controller = new AbortController();
        const timer = setTimeout(async () => {
            setLoading(true);
            setError(null);
            try {
                const url = `https://explorer.lichess.ovh/${db}?fen=${encodeURIComponent(fen)}&moves=12&topGames=0&recentGames=0`;
                const res = await fetch(url, { signal: controller.signal });
                if (!res.ok) throw new Error(`Explorer returned ${res.status}`);
                const json: ExplorerResponse = await res.json();
                setData(json);
            } catch (err) {
                if ((err as Error).name === "AbortError") return;
                if (!controller.signal.aborted && db === "lichess") {
                    setDb("masters");
                    return;
                }
                setError("Opening explorer is unavailable right now.");
                setData(null);
            } finally {
                if (!controller.signal.aborted) setLoading(false);
            }
        }, 180);
        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [fen, db, reloadKey]);

    const refresh = useCallback(() => setReloadKey((k) => k + 1), []);
    const total = data ? data.white + data.draws + data.black : 0;
    const turns = sideToMove(fen);

    return (
        <div className="explorer-panel">
            <div className="explorer-head">
                <div className="segmented">
                    <button type="button" className={db === "masters" ? "active" : ""} onClick={() => setDb("masters")}>
                        Masters
                    </button>
                    <button type="button" className={db === "lichess" ? "active" : ""} onClick={() => setDb("lichess")}>
                        Lichess
                    </button>
                </div>
                <button type="button" className="icon-btn" onClick={refresh} title="Refresh explorer">
                    <RefreshCw size={15} className={loading ? "spin" : ""} />
                </button>
            </div>

            {data?.opening && (
                <div className="explorer-opening">
                    <BookOpen size={15} />
                    <span>
                        {data.opening.eco} · {data.opening.name}
                    </span>
                </div>
            )}

            {loading && !data && (
                <div className="explorer-loading">
                    <Loader2 size={18} className="spin" /> Loading opening database…
                </div>
            )}

            {error && (
                <div className="alert alert-soft">
                    {error}
                    <button type="button" className="link-btn" onClick={refresh}>
                        Retry
                    </button>
                </div>
            )}

            {data && !error && (
                <>
                    <div className="explorer-summary">
                        <span className="muted small">{formatCount(total)} games from this position</span>
                        <div className="wdl-legend">
                            <span>
                                <i className="wdl-dot wdl-white" /> White {total ? Math.round((data.white / total) * 100) : 0}%
                            </span>
                            <span>
                                <i className="wdl-dot wdl-draw" /> Draw {total ? Math.round((data.draws / total) * 100) : 0}%
                            </span>
                            <span>
                                <i className="wdl-dot wdl-black" /> Black {total ? Math.round((data.black / total) * 100) : 0}%
                            </span>
                        </div>
                    </div>

                    {data.moves.length === 0 ? (
                        <p className="muted small explorer-empty">
                            No games found in this database for this position. Try the other database or play a move.
                        </p>
                    ) : (
                        <div className="explorer-table">
                            <div className="explorer-row explorer-row-head">
                                <span>Move</span>
                                <span>Games</span>
                                <span className="explorer-bar-head">
                                    {turns === "w" ? "White / Draw / Black" : "White / Draw / Black"}
                                </span>
                            </div>
                            {data.moves.map((move) => {
                                const moveTotal = move.white + move.draws + move.black || 1;
                                const wp = (move.white / moveTotal) * 100;
                                const dp = (move.draws / moveTotal) * 100;
                                const bp = (move.black / moveTotal) * 100;
                                return (
                                    <button
                                        type="button"
                                        key={move.uci}
                                        className="explorer-row explorer-row-btn"
                                        onClick={() => onPlayUci(move.uci)}
                                        title={`Play ${move.san}`}
                                    >
                                        <span className="explorer-move-san">{move.san}</span>
                                        <span className="explorer-games">{formatCount(moveTotal)}</span>
                                        <span className="explorer-bar-cell">
                                            <span className="wdl-bar">
                                                <span className="wdl-white" style={{ width: `${wp}%` }} />
                                                <span className="wdl-draw" style={{ width: `${dp}%` }} />
                                                <span className="wdl-black" style={{ width: `${bp}%` }} />
                                            </span>
                                            <span className="wdl-numbers">
                                                {Math.round(wp)}% · {Math.round(dp)}% · {Math.round(bp)}%
                                            </span>
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    )}
                    <div className="explorer-footnote muted small">
                        <a href="https://lichess.org/analysis" target="_blank" rel="noreferrer noopener">
                            Opening data from Lichess <ExternalLink size={11} />
                        </a>
                    </div>
                </>
            )}
        </div>
    );
}
