import type { Color } from "../types";
import { formatEval, winPercentWhite } from "../lib/chessUtils";

interface Props {
    type: "cp" | "mate";
    whiteScore: number;
    orientation: Color;
    label?: string;
}

export function EvalBar({ type, whiteScore, orientation, label }: Props) {
    const raw = winPercentWhite(type, whiteScore);
    const whitePct = Math.max(3, Math.min(97, raw));
    const text = label ?? formatEval(type, whiteScore);
    return (
        <div className={`eval-bar-wrap ${orientation === "b" ? "eval-bar-flipped" : ""}`} title={`Evaluation: ${text}`}>
            <div className="eval-bar">
                <div className="eval-bar-white" style={{ height: `${whitePct}%` }} />
                <div className="eval-bar-black" style={{ height: `${100 - whitePct}%` }} />
                <div className="eval-bar-midline" style={{ bottom: `${whitePct}%` }} />
            </div>
            <div className={`eval-bar-label ${whiteScore >= 0 ? "eval-label-white" : "eval-label-black"}`}>{text}</div>
        </div>
    );
}
