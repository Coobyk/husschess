import {
    BarChart3,
    BookOpen,
    Cpu,
    Loader2,
    ListOrdered,
    Sparkles,
    X
} from "./icons";
import type { Color, EngineLine, GameData, GameReport } from "../types";
import type { EngineInfo } from "../lib/engine";
import { formatEval } from "../lib/chessUtils";
import { EnginePanel } from "./EnginePanel";
import { MoveList } from "./MoveList";
import { ReportPanel } from "./ReportPanel";
import { ExplorerPanel } from "./ExplorerPanel";

export type PanelTab = "engine" | "report" | "moves" | "explorer";

export interface ReviewProgress {
    done: number;
    total: number;
    lastEval?: EngineLine | null;
}

interface Props {
    panelTab: PanelTab;
    onSelectTab: (tab: PanelTab) => void;
    game: GameData;
    openingName: string;
    report: GameReport | null;
    ply: number;
    onSelectPly: (ply: number) => void;
    fen: string;
    lines: EngineLine[];
    searching: boolean;
    engineEnabled: boolean;
    engineDepth: number;
    engineLines: number;
    engineInfo: EngineInfo | null;
    engineError: string | null;
    onToggleEngine: (enabled: boolean) => void;
    onDepthChange: (depth: number) => void;
    onMultiPvChange: (lines: number) => void;
    onPlayUci: (uci: string) => void;
    reviewDepth: number;
    onReviewDepthChange: (depth: number) => void;
    explainBlunders: boolean;
    explainBrilliants: boolean;
    reviewRunning: boolean;
    reviewError: string | null;
    onStartReview: () => void;
    onCancelReview: () => void;
    sideFilter: "both" | Color;
    onSideFilterChange: (side: "both" | Color) => void;
}

export function ReviewProgressBar({ progress, onCancel }: { progress: ReviewProgress; onCancel: () => void }) {
    const pct = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;
    return (
        <div className="review-progress">
            <div className="review-progress-info">
                <span>
                    <Loader2 size={14} className="spin" /> Analysing {progress.done} of {progress.total} positions
                    {progress.lastEval ? (
                        <span className={`progress-eval ${progress.lastEval.whiteScore >= 0 ? "eval-pos" : "eval-neg"}`}>
                            {formatEval(progress.lastEval.whiteType, progress.lastEval.whiteScore)}
                        </span>
                    ) : null}
                </span>
                <span className="review-progress-right">
                    {pct}%
                    <button type="button" onClick={onCancel} title="Cancel review">
                        <X size={14} />
                    </button>
                </span>
            </div>
            <div className="progress-track">
                <div className="progress-fill" style={{ width: `${pct}%` }} />
            </div>
        </div>
    );
}

function DepthSelect({ value, onChange, disabled }: { value: number; onChange: (n: number) => void; disabled: boolean }) {
    return (
        <select className="review-depth-select" value={value} onChange={(e) => onChange(Number(e.target.value))} title="Review depth" disabled={disabled}>
            <option value={10}>Fast · 10</option>
            <option value={12}>Balanced · 12</option>
            <option value={14}>Strong · 14</option>
            <option value={16}>Deep · 16</option>
            <option value={18}>Max · 18</option>
        </select>
    );
}

export function AnalysisPanel(props: Props) {
    const {
        panelTab,
        onSelectTab,
        game,
        openingName,
        report,
        ply,
        onSelectPly,
        fen,
        lines,
        searching,
        engineEnabled,
        engineDepth,
        engineLines,
        engineInfo,
        engineError,
        onToggleEngine,
        onDepthChange,
        onMultiPvChange,
        onPlayUci,
        reviewDepth,
        onReviewDepthChange,
        explainBlunders,
        explainBrilliants,
        reviewRunning,
        reviewError,
        onStartReview,
        onCancelReview,
        sideFilter,
        onSideFilterChange
    } = props;

    const enginePanel = (
        <EnginePanel
            fen={fen}
            lines={lines}
            searching={searching}
            enabled={engineEnabled}
            depth={engineDepth}
            multiPv={engineLines}
            engineInfo={engineInfo}
            error={engineError}
            onToggle={onToggleEngine}
            onDepthChange={onDepthChange}
            onMultiPvChange={onMultiPvChange}
            onPlayUci={onPlayUci}
        />
    );

    const body = (
        <>
            {panelTab === "engine" && enginePanel}
            {panelTab === "report" && (
                <ReportPanel
                    game={game}
                    report={report}
                    currentPly={ply}
                    onSelectPly={onSelectPly}
                    explainBlunders={explainBlunders}
                    explainBrilliants={explainBrilliants}
                    engineName={engineInfo?.name || "Stockfish"}
                    sideFilter={sideFilter}
                    onSideFilterChange={onSideFilterChange}
                />
            )}
            {panelTab === "moves" && <MoveList game={game} ply={ply} report={report} onSelectPly={onSelectPly} />}
            {panelTab === "explorer" && <ExplorerPanel fen={fen} onPlayUci={onPlayUci} />}
        </>
    );

    const eventName = game.headers.Event && game.headers.Event !== "Husschess Analysis" ? game.headers.Event : "Position analysis";

    return (
        <aside className="cc-side">
            <div className="cc-review-card">
                <div className="cc-review-head">
                    <div className="cc-review-title-block">
                        <div className="cc-review-title-row">
                            <span className="cc-review-title">{eventName}</span>
                            {game.headers.Result && game.headers.Result !== "*" && <span className="cc-result-chip">{game.headers.Result}</span>}
                        </div>
                        <div className="cc-review-opening">
                            <BookOpen size={13} />
                            <span>{openingName || "Custom position"}</span>
                        </div>
                    </div>
                </div>
                <div className="cc-review-actions">
                    <DepthSelect value={reviewDepth} onChange={onReviewDepthChange} disabled={reviewRunning} />
                    {reviewRunning ? (
                        <button type="button" className="cc-btn cc-btn-danger" onClick={onCancelReview}>
                            <X size={15} /> Cancel review
                        </button>
                    ) : (
                        <button type="button" className="cc-btn cc-btn-green cc-review-btn" onClick={onStartReview} disabled={!game.moves.length}>
                            <Sparkles size={16} /> {report ? "Re-analyse game" : "Game Review"}
                        </button>
                    )}
                </div>
                {reviewError && <div className="alert alert-error">{reviewError}</div>}
            </div>

            <div className="cc-tabs" role="tablist">
                <button type="button" role="tab" aria-selected={panelTab === "engine"} className={panelTab === "engine" ? "active" : ""} onClick={() => onSelectTab("engine")}>
                    <Cpu size={15} /> Analysis
                </button>
                <button type="button" role="tab" aria-selected={panelTab === "moves"} className={panelTab === "moves" ? "active" : ""} onClick={() => onSelectTab("moves")}>
                    <ListOrdered size={15} /> Moves
                </button>
                <button type="button" role="tab" aria-selected={panelTab === "explorer"} className={panelTab === "explorer" ? "active" : ""} onClick={() => onSelectTab("explorer")}>
                    <BookOpen size={15} /> Explorer
                </button>
                <button type="button" role="tab" aria-selected={panelTab === "report"} className={panelTab === "report" ? "active" : ""} onClick={() => onSelectTab("report")}>
                    <BarChart3 size={15} /> Report
                    {reviewRunning && <span className="tab-dot pulse" />}
                </button>
            </div>
            <div className="cc-panel-body">{body}</div>
        </aside>
    );
}
