import { ArrowRight, BookOpen, Check, Star } from "lucide-react";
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
    const iconSize = Math.round(size * 0.62);
    let content: React.ReactNode;
    switch (type) {
        case "book":
            content = <BookOpen size={iconSize} strokeWidth={2.4} />;
            break;
        case "forced":
            content = <ArrowRight size={iconSize} strokeWidth={2.6} />;
            break;
        case "best":
            content = <Star size={iconSize} strokeWidth={2} fill="currentColor" />;
            break;
        case "excellent":
        case "good":
            content = <Check size={iconSize} strokeWidth={3} />;
            break;
        default:
            content = (
                <span className="class-icon-text" style={{ fontSize: Math.max(9, size * (type === "brilliant" || type === "blunder" ? 0.44 : 0.56)) }}>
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
