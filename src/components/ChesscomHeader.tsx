import { Github, Settings, User } from "./icons";
import type { PanelTab } from "./AnalysisPanel";

interface Props {
    panelTab: PanelTab;
    onSelectTab: (tab: PanelTab) => void;
    onOpenSettings: () => void;
    onHome: () => void;
    minimal?: boolean;
}

export function ChesscomHeader({ panelTab, onSelectTab, onOpenSettings, onHome, minimal = false }: Props) {
    return (
        <>
            <header className="cc-topbar">
                <div className="cc-topbar-inner">
                    <button type="button" className="cc-brand" onClick={onHome} title="Husschess — start a new analysis">
                        <img src="/logo-chesscom.svg" alt="" />
                        <span className="cc-brand-word">HUSSCHESS</span>
                    </button>

                    {!minimal && (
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
                    </nav>
                    )}

                    <div className="cc-topbar-right">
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
        </>
    );
}
