import { ChevronRight, Cpu, Loader2, Power, SlidersHorizontal } from "lucide-react";
import type { EngineLine } from "../types";
import type { EngineInfo } from "../lib/engine";
import { formatEval, uciPvToSan } from "../lib/chessUtils";

interface Props {
    fen: string;
    lines: EngineLine[];
    searching: boolean;
    enabled: boolean;
    depth: number;
    multiPv: number;
    engineInfo: EngineInfo | null;
    error: string | null;
    onToggle: (enabled: boolean) => void;
    onDepthChange: (depth: number) => void;
    onMultiPvChange: (lines: number) => void;
    onPlayUci: (uci: string) => void;
}

function formatNodes(nodes?: number): string | null {
    if (!nodes) return null;
    if (nodes >= 1_000_000_000) return `${(nodes / 1_000_000_000).toFixed(2)}G`;
    if (nodes >= 1_000_000) return `${(nodes / 1_000_000).toFixed(2)}M`;
    if (nodes >= 1_000) return `${(nodes / 1_000).toFixed(1)}k`;
    return String(nodes);
}

export function formatPvWithNumbers(fen: string, sans: string[]): { text: string; first: boolean }[] {
    const out: { text: string; first: boolean }[] = [];
    if (!sans.length) return out;
    const parts = fen.trim().split(/\s+/);
    let side = parts[1] === "b" ? "b" : "w";
    let moveNo = parseInt(parts[5] || "1", 10) || 1;
    if (side === "b") out.push({ text: `${moveNo}…`, first: false });
    sans.forEach((san, idx) => {
        if (side === "w") {
            out.push({ text: `${moveNo}.`, first: false });
        } else if (idx === 0) {
            out.push({ text: `${moveNo}…`, first: false });
        }
        out.push({ text: san, first: idx === 0 });
        if (side === "w") {
            side = "b";
        } else {
            side = "w";
            moveNo++;
        }
    });
    return out;
}

export function EnginePanel({
    fen,
    lines,
    searching,
    enabled,
    depth,
    multiPv,
    engineInfo,
    error,
    onToggle,
    onDepthChange,
    onMultiPvChange,
    onPlayUci
}: Props) {
    const topLine = lines[0];
    const topDepth = lines.reduce((max, l) => Math.max(max, l.depth), 0);
    const topNodes = topLine?.nodes;
    const topNps = topLine?.nps;

    return (
        <div className="engine-panel">
            <div className="engine-status-row">
                <div className="engine-name">
                    <span className={`engine-status-dot ${enabled ? (searching ? "pulse" : "on") : "off"}`} />
                    <Cpu size={16} />
                    <span>{engineInfo?.name || "Stockfish"}</span>
                    <span className="engine-badge">
                        {engineInfo
                            ? `VPS · ${engineInfo.poolSize}×${engineInfo.reviewThreads ?? engineInfo.threads}`
                            : "VPS"}
                    </span>
                </div>
                <button
                    type="button"
                    className={`toggle ${enabled ? "toggle-on" : ""}`}
                    onClick={() => onToggle(!enabled)}
                    aria-label="Toggle live analysis"
                    title={enabled ? "Pause live analysis" : "Enable live analysis"}
                >
                    <span className="toggle-knob" />
                </button>
            </div>

            {error && <div className="alert alert-error">Engine error: {error}</div>}

            {!enabled ? (
                <div className="engine-disabled">
                    <Power size={26} />
                    <p>Live analysis is paused.</p>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => onToggle(true)}>
                        Turn engine back on
                    </button>
                </div>
            ) : (
                <>
                    <div className="engine-meta-row">
                        <span className="engine-meta-pill">
                            {searching ? (
                                <>
                                    <Loader2 size={13} className="spin" /> Searching
                                </>
                            ) : (
                                "Ready"
                            )}
                        </span>
                        <span className="engine-meta-pill">Depth {topDepth || "—"}</span>
                        {topLine?.source === "cloud" && (
                            <span
                                className="engine-meta-pill"
                                title="Instant result from the public Lichess cloud evaluation cache"
                            >
                                Cloud cache
                            </span>
                        )}
                        {topNps ? (
                            <span className="engine-meta-pill" title="Nodes per second">
                                {(topNps / 1_000_000).toFixed(2)}M nps
                            </span>
                        ) : null}
                        {topNodes ? (
                            <span className="engine-meta-pill" title="Nodes searched">
                                {formatNodes(topNodes)} nodes
                            </span>
                        ) : null}
                    </div>

                    <div className="engine-lines">
                        {lines.length === 0 && (
                            <div className="engine-empty">
                                {searching ? (
                                    <>
                                        <div className="skeleton-line" />
                                        <div className="skeleton-line" />
                                        <div className="skeleton-line short" />
                                    </>
                                ) : (
                                    <p>Loading engine lines…</p>
                                )}
                            </div>
                        )}
                        {lines.map((line) => {
                            const sans = uciPvToSan(fen, line.pv, 12);
                            const tokens = formatPvWithNumbers(fen, sans);
                            const evalText = formatEval(line.whiteType, line.whiteScore);
                            const positive = line.whiteScore >= 0;
                            const firstUci = line.pv[0];
                            return (
                                <button
                                    type="button"
                                    key={line.multipv}
                                    className={`engine-line ${line.multipv === 1 ? "engine-line-first" : ""}`}
                                    onClick={() => firstUci && onPlayUci(firstUci)}
                                    title={firstUci ? `Play ${sans[0] ?? firstUci}` : undefined}
                                >
                                    <span className={`eval-pill ${positive ? "eval-pos" : "eval-neg"}`}>{evalText}</span>
                                    <span className="engine-pv">
                                        {tokens.map((token, i) => (
                                            <span key={i} className={token.first ? "pv-first" : "pv-rest"}>
                                                {token.text}{" "}
                                            </span>
                                        ))}
                                    </span>
                                    <span className="engine-line-depth">d{line.depth}</span>
                                    <ChevronRight size={14} className="engine-line-arrow" />
                                </button>
                            );
                        })}
                    </div>
                </>
            )}

            <div className="engine-settings">
                <div className="engine-setting-title">
                    <SlidersHorizontal size={14} /> Live settings
                </div>
                <div className="engine-setting-row">
                    <label htmlFor="live-depth">Depth</label>
                    <input
                        id="live-depth"
                        type="range"
                        min={8}
                        max={22}
                        step={1}
                        value={depth}
                        onChange={(e) => onDepthChange(Number(e.target.value))}
                    />
                    <span className="setting-value">{depth}</span>
                </div>
                <div className="engine-setting-row">
                    <label>Lines</label>
                    <div className="segmented">
                        {[1, 2, 3].map((n) => (
                            <button
                                type="button"
                                key={n}
                                className={multiPv === n ? "active" : ""}
                                onClick={() => onMultiPvChange(n)}
                            >
                                {n}
                            </button>
                        ))}
                    </div>
                </div>
            </div>
        </div>
    );
}
