import { BookOpen, BarChart3, ChevronRight, Sparkles, Target } from "./icons";
import type { GameData, GameReport, Classification, Color } from "../types";
import { CLASSIFICATION_META, CLASSIFICATION_ORDER } from "../lib/classifications";
import { explainMove, getKeyMoments } from "../lib/analysis";
import { ClassificationIcon } from "./ClassificationIcon";
import { EvalGraph } from "./EvalGraph";

interface Props {
    game: GameData;
    report: GameReport | null;
    currentPly: number;
    onSelectPly: (ply: number) => void;
    explainBlunders: boolean;
    explainBrilliants: boolean;
    engineName: string;
    sideFilter: "both" | Color;
    onSideFilterChange: (side: "both" | Color) => void;
}

function accuracyTone(acc: number): string {
    if (acc >= 92) return "acc-great";
    if (acc >= 82) return "acc-good";
    if (acc >= 70) return "acc-ok";
    if (acc >= 55) return "acc-weak";
    return "acc-bad";
}

function playerName(game: GameData, color: "w" | "b"): string {
    const key = color === "w" ? "White" : "Black";
    return game.headers[key] || (color === "w" ? "White" : "Black");
}

function rating(game: GameData, color: "w" | "b"): string {
    const key = color === "w" ? "WhiteElo" : "BlackElo";
    return game.headers[key] ? ` (${game.headers[key]})` : "";
}

function CountGrid({
    counts,
    label,
    color
}: {
    counts: Record<Classification, number>;
    label: string;
    color: "w" | "b";
}) {
    const entries = CLASSIFICATION_ORDER.filter((k) => counts[k] > 0 && k !== "book" && k !== "forced");
    const extras = CLASSIFICATION_ORDER.filter((k) => counts[k] > 0 && (k === "book" || k === "forced"));
    const all = [...entries, ...extras];
    return (
        <div className="count-card">
            <div className="count-card-header">
                <span className={`color-dot color-dot-${color}`} />
                {label}
            </div>
            {all.length === 0 ? (
                <p className="muted small">No classified moves yet.</p>
            ) : (
                <div className="count-list">
                    {all.map((key) => (
                        <div className="count-item" key={key} title={CLASSIFICATION_META[key].description}>
                            <ClassificationIcon type={key} size={22} withTitle={false} />
                            <span className="count-label">{CLASSIFICATION_META[key].label}</span>
                            <span className="count-number">{counts[key]}</span>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

export function ReportPanel({
    game,
    report,
    currentPly,
    onSelectPly,
    explainBlunders,
    explainBrilliants,
    engineName,
    sideFilter,
    onSideFilterChange
}: Props) {
    if (!report) {
        return (
            <div className="report-empty">
                <div className="report-empty-icon">
                    <BarChart3 size={30} />
                </div>
                <h3>Game report</h3>
                <p>
                    Run a full-game analysis to see accuracy scores, move classifications, an evaluation graph and the
                    key turning points of the game.
                </p>
                <p className="muted small">Press the game review button above to start.</p>
            </div>
        );
    }

    const keyMoments = getKeyMoments(report, sideFilter === "both" ? undefined : sideFilter);
    const whiteAcc = report.accuracy.white;
    const blackAcc = report.accuracy.black;
    const totalMoves = game.moves.length;

    return (
        <div className="report-panel">
            <div className="accuracy-card">
                <div className="accuracy-head">
                    <span className="section-eyebrow">
                        <Target size={14} /> Accuracy
                    </span>
                    <span className="muted small">Depth {report.depth}</span>
                </div>
                <div className="accuracy-grid">
                    <div className="accuracy-side">
                        <div className="accuracy-player">
                            <span className="color-dot color-dot-w" />
                            <span className="accuracy-name" title={playerName(game, "w")}>
                                {playerName(game, "w")}
                                <span className="muted">{rating(game, "w")}</span>
                            </span>
                        </div>
                        <div className={`accuracy-value ${accuracyTone(whiteAcc)}`}>{whiteAcc.toFixed(1)}%</div>
                    </div>
                    <div className="accuracy-divider" />
                    <div className="accuracy-side accuracy-side-black">
                        <div className="accuracy-player">
                            <span className="color-dot color-dot-b" />
                            <span className="accuracy-name" title={playerName(game, "b")}>
                                {playerName(game, "b")}
                                <span className="muted">{rating(game, "b")}</span>
                            </span>
                        </div>
                        <div className={`accuracy-value ${accuracyTone(blackAcc)}`}>{blackAcc.toFixed(1)}%</div>
                    </div>
                </div>
                <div className="accuracy-split-bar" aria-hidden="true">
                    <div className="accuracy-split-white" style={{ width: `${Math.max(8, Math.min(92, (whiteAcc / (whiteAcc + blackAcc || 1)) * 100))}%` }} />
                    <div className="accuracy-split-black" style={{ flex: 1 }} />
                </div>
            </div>

            <div className="report-side-filter">
                <span className="muted small">Show moves for</span>
                <div className="segmented">
                    <button type="button" className={sideFilter === "both" ? "active" : ""} onClick={() => onSideFilterChange("both")}>
                        Both
                    </button>
                    <button
                        type="button"
                        className={sideFilter === "w" ? "active" : ""}
                        onClick={() => onSideFilterChange("w")}
                        title={playerName(game, "w")}
                    >
                        {playerName(game, "w")}
                    </button>
                    <button
                        type="button"
                        className={sideFilter === "b" ? "active" : ""}
                        onClick={() => onSideFilterChange("b")}
                        title={playerName(game, "b")}
                    >
                        {playerName(game, "b")}
                    </button>
                </div>
            </div>

            {report.opening && (
                <div className="opening-card">
                    <div className="opening-icon">
                        <BookOpen size={18} />
                    </div>
                    <div>
                        <div className="section-eyebrow">Opening</div>
                        <div className="opening-name">{report.opening}</div>
                    </div>
                </div>
            )}

            <div className="panel-section">
                <div className="section-title">
                    <Sparkles size={15} /> Move classification
                </div>
                <div className="count-grid">
                    {sideFilter !== "b" && (
                        <CountGrid counts={report.counts.white} label={playerName(game, "w")} color="w" />
                    )}
                    {sideFilter !== "w" && (
                        <CountGrid counts={report.counts.black} label={playerName(game, "b")} color="b" />
                    )}
                </div>
            </div>

            <div className="panel-section">
                <div className="section-title">
                    <BarChart3 size={15} /> Evaluation graph
                </div>
                <EvalGraph game={game} report={report} currentPly={currentPly} onSelectPly={onSelectPly} />
            </div>

            <div className="panel-section">
                <div className="section-title">
                    <Target size={15} /> Key moments
                </div>
                {keyMoments.length === 0 ? (
                    <p className="muted small key-moments-empty">No major mistakes found — a very clean game!</p>
                ) : (
                    <div className="key-moments">
                        {keyMoments.map((m) => {
                            const move = game.moves[m.moveIndex];
                            const moveLabel = `${move.moveNumber}${move.color === "w" ? "." : "…"} ${m.playedSan}`;
                            const allow =
                                m.classification === "brilliant"
                                    ? explainBrilliants
                                    : m.classification === "blunder" || m.classification === "mistake"
                                      ? explainBlunders
                                      : false;
                            const why = allow ? explainMove(game, m) : null;
                            return (
                                <button
                                    type="button"
                                    key={m.moveIndex}
                                    className="key-moment"
                                    onClick={() => onSelectPly(m.moveIndex + 1)}
                                >
                                    <ClassificationIcon type={m.classification} size={22} withTitle={false} />
                                    <span className="key-moment-main">
                                        <span className="key-moment-move">{moveLabel}</span>
                                        <span className="key-moment-detail">
                                            {CLASSIFICATION_META[m.classification].label}
                                            {m.classification === "brilliant"
                                                ? why
                                                    ? ""
                                                    : " · sound sacrifice"
                                                : ` · −${m.loss.toFixed(1)}% win probability lost`}
                                            {!why && m.bestSan && m.bestSan !== m.playedSan ? ` · best was ${m.bestSan}` : ""}
                                        </span>
                                        {why && (
                                            <span className="key-moment-why">
                                                <span className="why-headline">{why.headline}</span>
                                                {why.facts.length > 0 && (
                                                    <span className="why-facts">
                                                        {why.facts.map((fact) => (
                                                            <span className="why-fact" key={fact.label}>
                                                                <em>{fact.label}</em> {fact.value}
                                                            </span>
                                                        ))}
                                                    </span>
                                                )}
                                                {why.steps?.length ? (
                                                    <span className="why-steps">
                                                        {why.steps.map((step, index) => (
                                                            <span className="why-step" key={step}>
                                                                <span className="why-step-num">{index + 1}</span>
                                                                {step}
                                                            </span>
                                                        ))}
                                                    </span>
                                                ) : null}
                                            </span>
                                        )}
                                    </span>
                                    <ChevronRight size={16} className="key-moment-arrow" />
                                </button>
                            );
                        })}
                    </div>
                )}
            </div>
            <div className="report-footnote muted small">
                {totalMoves} plies analysed with {engineName} at depth {report.depth}. Accuracy is based on expected
                win-probability loss per move.
            </div>
        </div>
    );
}
