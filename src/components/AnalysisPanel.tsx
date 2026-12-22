import {
    BarChart3,
    BookOpen,
    Cpu,
    Loader2,
    ListOrdered,
    Sparkles,
    X
} from "lucide-react";
import type { EngineLine, GameData, GameReport } from "../types";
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
    variant: "chesscom" | "lichess";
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
    reviewRunning: boolean;
    reviewProgress: ReviewProgress | null;
    reviewError: string | null;
    onStartReview: () => void;
    onCancelReview: () => void;
}

function ReviewProgressBar({ progress, onCancel }: { progress: ReviewProgress; onCancel: () => void }) {
    const pct = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;
    return (
        <div className="review-progress">
            <div className="review-progress-info">
                <span>
                    <Loader2 size={14} className="spin" /> Analysing position {progress.done} of {progress.total}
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
            <option value={12}>Quick · 12</option>
            <option value={14}>Balanced · 14</option>
            <option value={16}>Strong · 16</option>
            <option value={18}>Deep · 18</option>
        </select>
    );
}

export function AnalysisPanel(props: Props) {
    const {
        variant,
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
        reviewRunning,
        reviewProgress,
        reviewError,
        onStartReview,
        onCancelReview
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
            {panelTab === "report" && <ReportPanel game={game} report={report} currentPly={ply} onSelectPly={onSelectPly} />}
            {panelTab === "moves" && <MoveList game={game} ply={ply} report={report} onSelectPly={onSelectPly} compact={variant === "lichess"} />}
            {panelTab === "explorer" && <ExplorerPanel fen={fen} onPlayUci={onPlayUci} />}
        </>
    );

    const eventName = game.headers.Event && game.headers.Event !== "Husschess Analysis" ? game.headers.Event : "Position analysis";

    if (variant === "lichess") {
        return (
            <aside className="li-tools">
                <div className="li-review-strip">
                    <div className="li-review-copy">
                        <span className="li-review-title">Game review</span>
                        <span className="li-review-sub">
                            {report ? `Depth ${report.depth} · analysed` : "Accuracy, classifications and key moments"}
                        </span>
                    </div>
                    <DepthSelect value={reviewDepth} onChange={onReviewDepthChange} disabled={reviewRunning} />
                    {reviewRunning ? (
                        <button type="button" className="li-btn li-btn-red" onClick={onCancelReview}>
                            <X size={14} /> Cancel
                        </button>
                    ) : (
                        <button type="button" className="li-btn li-btn-green" onClick={onStartReview} disabled={!game.moves.length}>
                            <Sparkles size={14} /> {report ? "Re-analyse" : "Review"}
                        </button>
                    )}
                </div>
                {reviewRunning && reviewProgress && <ReviewProgressBar progress={reviewProgress} onCancel={onCancelReview} />}
                {reviewError && <div className="alert alert-error">{reviewError}</div>}

                <div className="li-tabs" role="tablist">
                    <button type="button" role="tab" aria-selected={panelTab === "engine"} className={panelTab === "engine" ? "active" : ""} onClick={() => onSelectTab("engine")}>
                        Analysis
                    </button>
                    <button type="button" role="tab" aria-selected={panelTab === "moves"} className={panelTab === "moves" ? "active" : ""} onClick={() => onSelectTab("moves")}>
                        Moves
                    </button>
                    <button type="button" role="tab" aria-selected={panelTab === "explorer"} className={panelTab === "explorer" ? "active" : ""} onClick={() => onSelectTab("explorer")}>
                        Explorer
                    </button>
                    <button type="button" role="tab" aria-selected={panelTab === "report"} className={panelTab === "report" ? "active" : ""} onClick={() => onSelectTab("report")}>
                        Report
                        {reviewRunning && <span className="tab-dot pulse" />}
                    </button>
                </div>

                <div className="li-opening-line">
                    <BookOpen size={14} />
                    <span>{openingName || "Custom position"}</span>
                    <span className="li-opening-game">{eventName}</span>
                </div>

                <div className="li-panel-body">{body}</div>
            </aside>
        );
    }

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
                {reviewRunning && reviewProgress && <ReviewProgressBar progress={reviewProgress} onCancel={onCancelReview} />}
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
