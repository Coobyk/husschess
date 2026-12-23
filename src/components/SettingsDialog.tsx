import { useEffect } from "react";
import { Cpu, Eye, Settings as SettingsIcon, Volume2, X } from "./icons";
import type { Settings } from "../types";
import type { EngineInfo } from "../lib/engine";

interface Props {
    open: boolean;
    settings: Settings;
    engineInfo: EngineInfo | null;
    onChange: (patch: Partial<Settings>) => void;
    onClose: () => void;
}

function ToggleRow({
    label,
    description,
    checked,
    onChange,
    icon
}: {
    label: string;
    description?: string;
    checked: boolean;
    onChange: (v: boolean) => void;
    icon?: React.ReactNode;
}) {
    return (
        <label className="settings-toggle-row">
            <span className="settings-toggle-text">
                <span className="settings-toggle-label">
                    {icon}
                    {label}
                </span>
                {description && <span className="muted small">{description}</span>}
            </span>
            <button
                type="button"
                role="switch"
                aria-checked={checked}
                className={`toggle ${checked ? "toggle-on" : ""}`}
                onClick={() => onChange(!checked)}
            >
                <span className="toggle-knob" />
            </button>
        </label>
    );
}

export function SettingsDialog({ open, settings, engineInfo, onChange, onClose }: Props) {
    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") onClose();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [open, onClose]);

    if (!open) return null;

    return (
        <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
            <div className="modal settings-modal" role="dialog" aria-modal="true" aria-label="Settings">
                <div className="modal-head">
                    <div>
                        <h2>Settings</h2>
                        <p className="muted small">Saved automatically in your browser.</p>
                    </div>
                    <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
                        <X size={20} />
                    </button>
                </div>
                <div className="settings-body">
                    <section className="settings-section">
                        <h3>
                            <Eye size={16} /> Board &amp; feedback
                        </h3>
                        <ToggleRow
                            label="Show coordinates"
                            checked={settings.showCoords}
                            onChange={(v) => onChange({ showCoords: v })}
                        />
                        <ToggleRow
                            label="Show legal moves"
                            description="Highlight destinations when a piece is selected"
                            checked={settings.showLegal}
                            onChange={(v) => onChange({ showLegal: v })}
                        />
                        <ToggleRow
                            label="Piece animations"
                            checked={settings.animation}
                            onChange={(v) => onChange({ animation: v })}
                        />
                        <ToggleRow
                            label="Evaluation bar"
                            description="Show the white/black advantage bar beside the board"
                            checked={settings.showEvalBar}
                            onChange={(v) => onChange({ showEvalBar: v })}
                        />
                        <ToggleRow
                            label="Best-move arrow"
                            description="Draw the engine's top move on the board"
                            checked={settings.showBestArrow}
                            onChange={(v) => onChange({ showBestArrow: v })}
                        />
                        <ToggleRow
                            label="Move badges"
                            description="Show the classification badge on the destination square"
                            checked={settings.showMoveBadges}
                            onChange={(v) => onChange({ showMoveBadges: v })}
                        />
                        <ToggleRow
                            label="Sound effects"
                            icon={<Volume2 size={14} />}
                            checked={settings.sound}
                            onChange={(v) => onChange({ sound: v })}
                        />
                    </section>

                    <section className="settings-section">
                        <h3>
                            <Cpu size={16} /> Engine
                        </h3>
                        <div className="settings-row">
                            <span className="settings-label">Live analysis depth</span>
                            <div className="range-with-value">
                                <input
                                    type="range"
                                    min={8}
                                    max={22}
                                    step={1}
                                    value={settings.engineDepth}
                                    onChange={(e) => onChange({ engineDepth: Number(e.target.value) })}
                                />
                                <span className="setting-value">{settings.engineDepth}</span>
                            </div>
                        </div>
                        <div className="settings-row">
                            <span className="settings-label">Engine lines</span>
                            <div className="segmented">
                                {[1, 2, 3].map((n) => (
                                    <button
                                        type="button"
                                        key={n}
                                        className={settings.engineLines === n ? "active" : ""}
                                        onClick={() => onChange({ engineLines: n })}
                                    >
                                        {n}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <div className="settings-row">
                            <span className="settings-label">Game review depth</span>
                            <div className="segmented">
                                {[10, 12, 14, 16, 18, 20].map((n) => (
                                    <button
                                        type="button"
                                        key={n}
                                        className={settings.reviewDepth === n ? "active" : ""}
                                        onClick={() => onChange({ reviewDepth: n })}
                                    >
                                        {n}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <div className="engine-info-card">
                            <SettingsIcon size={15} />
                            <span>
                                {engineInfo
                                    ? `${engineInfo.name} runs on the VPS with a pool of ${engineInfo.poolSize} engine${engineInfo.poolSize === 1 ? "" : "s"}; live analysis uses ${engineInfo.threads} thread${engineInfo.threads === 1 ? "" : "s"}, game review spreads the game across the whole pool.`
                                    : "Connecting to Stockfish on the VPS…"}{" "}
                                Positions are sent to the analysis service only; games are not stored.
                            </span>
                        </div>
                    </section>

                    <section className="settings-section">
                        <h3>
                            <Eye size={16} /> Explanations
                        </h3>
                        <ToggleRow
                            label="Explain blunders & mistakes"
                            description="Show the eval swing, the pawns given away and the reply it allows"
                            checked={settings.explainBlunders}
                            onChange={(v) => onChange({ explainBlunders: v })}
                        />
                        <ToggleRow
                            label="Explain brilliant moves"
                            description="Show why the sacrifice holds, with the engine's follow-up line"
                            checked={settings.explainBrilliants}
                            onChange={(v) => onChange({ explainBrilliants: v })}
                        />
                    </section>
                </div>
            </div>
        </div>
    );
}
