import { ArrowRight, BookOpen } from "lucide-react";
import type { Classification } from "../types";
import { CLASSIFICATION_META } from "../lib/classifications";

interface Props {
    type: Classification;
    size?: number;
    withTitle?: boolean;
    className?: string;
}

export function ClassificationIcon({ type, size = 22, withTitle = true, className = "" }: Props) {
    const meta = CLASSIFICATION_META[type];
    const iconSize = Math.round(size * 0.68);
    // Every glyph is drawn on the same 24px grid with a 2.2px stroke so the marks
    // share one look and stay crisp at any badge size.
    const glyph = (children: React.ReactNode) => (
        <svg
            width={iconSize}
            height={iconSize}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            {children}
        </svg>
    );
    let content: React.ReactNode;
    switch (type) {
        case "book":
            content = <BookOpen size={iconSize} strokeWidth={2.2} />;
            break;
        case "forced":
            content = <ArrowRight size={iconSize} strokeWidth={2.4} />;
            break;
        case "best":
            content = (
                <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true">
                    <path d="M12 3.4l2.75 5.57 6.15.9-4.45 4.33 1.05 6.12L12 17.43l-5.5 2.89 1.05-6.12L3.1 9.87l6.15-.9z" />
                </svg>
            );
            break;
        case "excellent":
        case "good":
            content = glyph(<path d="M4.6 12.6l4.6 4.6L19.4 6.9" />);
            break;
        case "brilliant":
            content = (
                <span className="class-icon-text" style={{ fontSize: Math.max(10, size * 0.46) }}>
                    {meta.short}
                </span>
            );
            break;
        default:
            content = (
                <span
                    className="class-icon-text"
                    style={{ fontSize: Math.max(10, size * (type === "blunder" ? 0.48 : 0.56)) }}
                >
                    {meta.short}
                </span>
            );
    }
    return (
        <span
            className={`class-icon ${className}`}
            title={withTitle ? `${meta.label} — ${meta.description}` : undefined}
            style={{
                width: size,
                height: size,
                background: meta.color,
                color: meta.textColor
            }}
        >
            {content}
        </span>
    );
}
