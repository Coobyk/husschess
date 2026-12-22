import { ArrowLeft, Github, Search, Settings, Upload, User } from "lucide-react";
import type { PanelTab } from "./AnalysisPanel";

interface Props {
    panelTab: PanelTab;
    onSelectTab: (tab: PanelTab) => void;
    onOpenImport: () => void;
    onOpenSettings: () => void;
    onSwitchUi: () => void;
    gameLabel: string;
}

export function ChesscomHeader({ panelTab, onSelectTab, onOpenImport, onOpenSettings, onSwitchUi, gameLabel }: Props) {
    return (
        <>
            <header className="cc-topbar">
                <div className="cc-topbar-inner">
                    <button type="button" className="cc-brand" onClick={() => onSelectTab("engine")} title="Husschess analysis">
                        <img src="/logo-chesscom.svg" alt="" />
                        <span className="cc-brand-word">HUSSCHESS</span>
                    </button>

                    <nav className="cc-nav" aria-label="Main">
                        <button type="button" className={panelTab === "engine" ? "active" : ""} onClick={() => onSelectTab("engine")}>
                            Analysis
                        </button>
                        <button type="button" className={panelTab === "moves" ? "active" : ""} onClick={() => onSelectTab("moves")}>
                            Moves
                        </button>
                        <button type="button" className={panelTab === "explorer" ? "active" : ""} onClick={() => onSelectTab("explorer")}>
                            Explorer
                        </button>
                        <button type="button" className={panelTab === "report" ? "active" : ""} onClick={() => onSelectTab("report")}>
                            Review
                        </button>
                        <button type="button" onClick={onOpenImport}>
                            Import
                        </button>
                    </nav>

                    <div className="cc-topbar-right">
                        <div className="cc-view-switch" role="group" aria-label="Interface style">
                            <button type="button" className="active" onClick={() => onSelectTab(panelTab)}>
                                Chess.com
                            </button>
                            <button type="button" onClick={onSwitchUi}>
                                Lichess
                            </button>
                        </div>
                        <button type="button" className="cc-icon-btn" onClick={onOpenImport} title="Find a game" aria-label="Find a game">
                            <Search size={19} />
                        </button>
                        <button type="button" className="cc-icon-btn" onClick={onOpenSettings} title="Settings" aria-label="Settings">
                            <Settings size={19} />
                        </button>
                        <a className="cc-icon-btn" href="https://github.com/Coobyk/husschess" target="_blank" rel="noreferrer noopener" title="Source on GitHub" aria-label="GitHub repository">
                            <Github size={18} />
                        </a>
                        <span className="cc-avatar" title="Guest">
                            <User size={20} />
                        </span>
                    </div>
                </div>
            </header>

            <div className="cc-subbar">
                <div className="cc-subbar-inner">
                    <button type="button" className="cc-back-btn" onClick={() => onSelectTab("engine")} title="Back to analysis" aria-label="Back to analysis">
                        <ArrowLeft size={20} />
                    </button>
                    <h1>Analysis</h1>
                    <span className="cc-subbar-game" title={gameLabel}>
                        {gameLabel}
                    </span>
                    <div className="cc-subbar-actions">
                        <button type="button" className="cc-btn cc-btn-secondary" onClick={onOpenImport}>
                            <Upload size={15} /> Import game
                        </button>
                        <button type="button" className="cc-btn cc-btn-green" onClick={onOpenImport}>
                            New game
                        </button>
                    </div>
                </div>
            </div>
        </>
    );
}
