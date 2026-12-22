import { useEffect } from "react";
import { Cpu, Eye, Moon, Palette, Settings as SettingsIcon, Sun, Volume2, X } from "lucide-react";
import type { Settings } from "../types";

interface Props {
    open: boolean;
    settings: Settings;
    engineInfo: { multi: boolean; threads: number } | null;
    onChange: (patch: Partial<Settings>) => void;
    onClose: () => void;
}

const BOARD_THEMES: { id: Settings["boardTheme"]; label: string; light: string; dark: string }[] = [
    { id: "emerald", label: "Emerald", light: "#eeeed2", dark: "#769656" },
    { id: "walnut", label: "Walnut", light: "#f0d9b5", dark: "#b58863" },
    { id: "ice", label: "Ice", light: "#e2e8f0", dark: "#6b87a8" },
    { id: "violet", label: "Violet", light: "#e9defa", dark: "#7c5cc4" }
];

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
                            <Palette size={16} /> Appearance
                        </h3>
                        <div className="settings-row">
                            <span className="settings-label">Interface theme</span>
                            <div className="segmented">
                                <button
                                    type="button"
                                    className={settings.appTheme === "dark" ? "active" : ""}
                                    onClick={() => onChange({ appTheme: "dark" })}
                                >
                                    <Moon size={14} /> Dark
                                </button>
                                <button
                                    type="button"
                                    className={settings.appTheme === "light" ? "active" : ""}
                                    onClick={() => onChange({ appTheme: "light" })}
                                >
                                    <Sun size={14} /> Light
                                </button>
                            </div>
                        </div>
                        <div className="settings-row settings-row-col">
                            <span className="settings-label">Board theme</span>
                            <div className="theme-grid">
                                {BOARD_THEMES.map((theme) => (
                                    <button
                                        type="button"
                                        key={theme.id}
                                        className={`theme-swatch ${settings.boardTheme === theme.id ? "active" : ""}`}
                                        onClick={() => onChange({ boardTheme: theme.id })}
                                    >
                                        <span className="swatch-board">
                                            <i style={{ background: theme.light }} />
                                            <i style={{ background: theme.dark }} />
                                            <i style={{ background: theme.dark }} />
                                            <i style={{ background: theme.light }} />
                                        </span>
                                        <span>{theme.label}</span>
                                    </button>
                                ))}
                            </div>
                        </div>
                    </section>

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
                                {[10, 12, 14, 16, 18].map((n) => (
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
                                Stockfish 17.1 Lite runs locally in your browser.{" "}
                                {engineInfo?.multi
                                    ? `Multi-threaded mode is active with ${engineInfo.threads} threads.`
                                    : "Single-threaded WASM mode is active."}{" "}
                                No games or positions are uploaded to a server.
                            </span>
                        </div>
                    </section>
                </div>
            </div>
        </div>
    );
}
