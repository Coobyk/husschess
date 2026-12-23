import { useEffect } from "react";
import { X } from "./icons";

interface Props {
    open: boolean;
    onClose: () => void;
}

const SHORTCUTS: { keys: string[]; label: string }[] = [
    { keys: ["←"], label: "Previous move" },
    { keys: ["→"], label: "Next move" },
    { keys: ["Home"], label: "Start of game" },
    { keys: ["End"], label: "End of game" },
    { keys: ["["], label: "Previous key moment" },
    { keys: ["]"], label: "Next key moment" },
    { keys: ["Space"], label: "Play / pause replay" },
    { keys: ["F"], label: "Flip board" },
    { keys: ["C"], label: "Copy FEN" },
    { keys: ["Shift", "C"], label: "Copy PGN" },
    { keys: ["?"], label: "Show this help" }
];

export function ShortcutsDialog({ open, onClose }: Props) {
    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape" || e.key === "?") onClose();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [open, onClose]);

    if (!open) return null;

    return (
        <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
            <div className="modal shortcuts-modal" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts">
                <div className="modal-head">
                    <div>
                        <h2>Keyboard shortcuts</h2>
                        <p className="muted small">Everything you can do without reaching for the mouse.</p>
                    </div>
                    <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
                        <X size={20} />
                    </button>
                </div>
                <div className="settings-body">
                    <div className="shortcut-list">
                        {SHORTCUTS.map((row) => (
                            <div className="shortcut-row" key={row.label}>
                                <span className="shortcut-keys">
                                    {row.keys.map((key) => (
                                        <kbd key={key}>{key}</kbd>
                                    ))}
                                </span>
                                <span className="shortcut-label">{row.label}</span>
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        </div>
    );
}
