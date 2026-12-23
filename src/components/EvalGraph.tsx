import { useCallback, useMemo, useRef, useState } from "react";
import type { GameReport, GameData, MoveAnalysis } from "../types";
import { formatEval, winPercentWhite } from "../lib/chessUtils";
import { positionKey } from "../lib/analysis";
import { ClassificationIcon } from "./ClassificationIcon";

interface Props {
    game: GameData;
    report: GameReport;
    currentPly: number;
    onSelectPly: (ply: number) => void;
}

interface GraphPoint {
    ply: number;
    x: number;
    y: number;
    whitePct: number;
    label: string;
    classification?: MoveAnalysis["classification"];
    moveLabel: string;
}

const W = 640;
const H = 168;
const PAD_X = 10;
const PAD_TOP = 14;
const PAD_BOTTOM = 20;

/**
 * Straight segments through the exact evaluations. No spline or smoothing, so the
 * line never claims a value that the engine did not actually return.
 */
function evalPath(points: { x: number; y: number }[]): string {
    return points.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(" ");
}

export function EvalGraph({ game, report, currentPly, onSelectPly }: Props) {
    const svgRef = useRef<SVGSVGElement>(null);
    const [hoverPly, setHoverPly] = useState<number | null>(null);

    const points = useMemo<GraphPoint[]>(() => {
        const fens = [game.startFen, ...game.moves.map((m) => m.fenAfter)];
        const total = Math.max(1, fens.length - 1);
        return fens.map((fen, ply) => {
            const pos = report.positions[positionKey(fen)];
            const line = pos?.lines[0];
            const whitePct = line ? winPercentWhite(line.whiteType, line.whiteScore) : 50;
            const label = line ? formatEval(line.whiteType, line.whiteScore) : "0.00";
            const x = PAD_X + (ply / total) * (W - PAD_X * 2);
            const y = PAD_TOP + (1 - whitePct / 100) * (H - PAD_TOP - PAD_BOTTOM);
            let moveLabel = "Start";
            let classification: MoveAnalysis["classification"] | undefined;
            if (ply > 0) {
                const m = game.moves[ply - 1];
                moveLabel = `${m.moveNumber}${m.color === "w" ? "." : "..."} ${m.san}`;
                classification = report.moves[ply - 1]?.classification;
            }
            return { ply, x, y, whitePct, label, classification, moveLabel };
        });
    }, [game, report]);

    const linePath = useMemo(() => evalPath(points), [points]);
    const areaPath = useMemo(() => {
        if (points.length < 2) return "";
        const base = PAD_TOP + 0.5 * (H - PAD_TOP - PAD_BOTTOM);
        return `${linePath} L ${points[points.length - 1].x.toFixed(2)} ${base.toFixed(2)} L ${points[0].x.toFixed(2)} ${base.toFixed(2)} Z`;
    }, [points, linePath]);

    const handlePointer = useCallback(
        (clientX: number) => {
            const el = svgRef.current;
            if (!el) return;
            const rect = el.getBoundingClientRect();
            const rel = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
            const usableX = PAD_X + rel * (W - PAD_X * 2);
            let best = 0;
            let bestDist = Infinity;
            for (const p of points) {
                const d = Math.abs(p.x - usableX);
                if (d < bestDist) {
                    bestDist = d;
                    best = p.ply;
                }
            }
            setHoverPly(best);
        },
        [points]
    );

    const activePly = hoverPly ?? currentPly;
    const active = points[activePly] ?? points[0];
    const midY = PAD_TOP + 0.5 * (H - PAD_TOP - PAD_BOTTOM);
    const current = points[currentPly] ?? points[0];

    return (
        <div className="eval-graph-wrap">
            <div className="eval-graph-tooltip-row">
                <span className="graph-active-label">{active.moveLabel}</span>
                {active.classification && <ClassificationIcon type={active.classification} size={18} withTitle={false} />}
                <span className={`graph-active-eval ${active.whitePct >= 50 ? "eval-pos" : "eval-neg"}`}>{active.label}</span>
            </div>
            <svg
                ref={svgRef}
                viewBox={`0 0 ${W} ${H}`}
                className="eval-graph"
                preserveAspectRatio="none"
                onPointerMove={(e) => handlePointer(e.clientX)}
                onPointerLeave={() => setHoverPly(null)}
                onPointerDown={(e) => {
                    handlePointer(e.clientX);
                    const el = svgRef.current;
                    if (!el) return;
                    const rect = el.getBoundingClientRect();
                    const rel = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                    const usableX = PAD_X + rel * (W - PAD_X * 2);
                    let best = 0;
                    let bestDist = Infinity;
                    for (const p of points) {
                        const d = Math.abs(p.x - usableX);
                        if (d < bestDist) {
                            bestDist = d;
                            best = p.ply;
                        }
                    }
                    onSelectPly(best);
                    setHoverPly(null);
                }}
            >
                <defs>
                    <linearGradient id="graphWhiteFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#f4f6fb" stopOpacity="0.42" />
                        <stop offset="100%" stopColor="#f4f6fb" stopOpacity="0.08" />
                    </linearGradient>
                    <linearGradient id="graphBlackFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#0b1220" stopOpacity="0.15" />
                        <stop offset="100%" stopColor="#050a14" stopOpacity="0.62" />
                    </linearGradient>
                </defs>
                <rect x="0" y="0" width={W} height={H} rx="10" fill="#111a27" />
                <rect x="0" y={PAD_TOP} width={W} height={midY - PAD_TOP} fill="url(#graphWhiteFill)" />
                <rect x="0" y={midY} width={W} height={H - PAD_BOTTOM - midY} fill="url(#graphBlackFill)" />
                <line x1={PAD_X} x2={W - PAD_X} y1={midY} y2={midY} stroke="rgba(255,255,255,0.16)" strokeWidth="1" strokeDasharray="4 5" />
                <path d={areaPath} fill="none" />
                <path
                    d={linePath}
                    fill="none"
                    stroke="#e6edf6"
                    strokeWidth="2"
                    strokeLinejoin="miter"
                    strokeLinecap="butt"
                    vectorEffect="non-scaling-stroke"
                />
                {points.map((p) =>
                    p.ply === currentPly ? null : (
                        <circle
                            key={p.ply}
                            cx={p.x}
                            cy={p.y}
                            r="1.9"
                            fill="#e6edf6"
                            opacity={0.7}
                        />
                    )
                )}
                {hoverPly !== null && active && (
                    <line
                        x1={active.x}
                        x2={active.x}
                        y1={PAD_TOP}
                        y2={H - PAD_BOTTOM}
                        stroke="rgba(255,255,255,0.28)"
                        strokeWidth="1"
                        vectorEffect="non-scaling-stroke"
                    />
                )}
                {current && (
                    <g>
                        <circle cx={current.x} cy={current.y} r="5" fill="#d946ef" stroke="#fff" strokeWidth="1.8" vectorEffect="non-scaling-stroke" />
                    </g>
                )}
            </svg>
            <div className="eval-graph-legend">
                <span>Start</span>
                <span>Move {Math.ceil(game.moves.length / 2)}</span>
            </div>
        </div>
    );
}
