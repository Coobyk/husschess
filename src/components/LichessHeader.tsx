import { Github, Search, Settings, Upload } from "lucide-react";
import type { PanelTab } from "./AnalysisPanel";

interface Props {
    panelTab: PanelTab;
    onSelectTab: (tab: PanelTab) => void;
    onOpenImport: () => void;
    onOpenSettings: () => void;
    onSwitchUi: () => void;
}

export function LichessHeader({ panelTab, onSelectTab, onOpenImport, onOpenSettings, onSwitchUi }: Props) {
    return (
        <>
            <header className="li-topbar">
                <div className="li-topbar-inner">
                    <button type="button" className="li-brand" onClick={() => onSelectTab("engine")} title="anal.coobyk.com analysis">
                        <img src="/pieces/bN.svg" alt="" />
                        <span className="li-brand-word">
                            anal<span className="li-brand-org">.coobyk.com</span>
                        </span>
                    </button>

                    <nav className="li-nav" aria-label="Main">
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
                        <button type="button" onClick={onOpenSettings}>
                            Tools
                        </button>
                    </nav>

                    <div className="li-topbar-right">
                        <button type="button" className="li-view-switch" onClick={onSwitchUi} title="Switch to the Chess.com-style interface">
                            Chess.com view
                        </button>
                        <button type="button" className="li-icon-btn" onClick={onOpenImport} title="Search games" aria-label="Search games">
                            <Search size={18} />
                        </button>
                        <button type="button" className="li-header-btn" onClick={onOpenSettings}>
                            <Settings size={15} /> Settings
                        </button>
                        <button type="button" className="li-header-btn li-header-btn-green" onClick={onOpenImport}>
                            <Upload size={15} /> Import
                        </button>
                    </div>
                </div>
            </header>

            <div className="li-page-head">
                <div className="li-page-head-inner">
                    <h1>Analysis board</h1>
                    <span className="li-page-head-sub">Stockfish 19 · 5 threads</span>
                    <div className="li-page-head-actions">
                        <a className="li-header-btn" href="https://github.com/Coobyk/husschess" target="_blank" rel="noreferrer noopener">
                            <Github size={15} /> Source
                        </a>
                        <button type="button" className="li-header-btn" onClick={onOpenSettings}>
                            <Settings size={15} /> Board settings
                        </button>
                    </div>
                </div>
            </div>
        </>
    );
}
