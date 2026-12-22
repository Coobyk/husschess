import { Bot, User } from "lucide-react";
import type { Color } from "../types";

interface Props {
    name: string;
    rating?: string;
    color: Color;
    captured: string[];
    materialAdvantage: number;
    isBot?: boolean;
    isActive?: boolean;
    rightSlot?: React.ReactNode;
}

export function PlayerBar({ name, rating, color, captured, materialAdvantage, isBot = false, isActive = false, rightSlot }: Props) {
    const enemyColor: Color = color === "w" ? "b" : "w";
    return (
        <div className={`player-bar ${isActive ? "player-bar-active" : ""}`}>
            <div className="player-identity">
                <span className={`player-avatar player-avatar-${color}`}>
                    {isBot ? <Bot size={18} /> : <User size={18} />}
                </span>
                <div className="player-text">
                    <div className="player-name-row">
                        <span className="player-name">{name}</span>
                        {rating && <span className="player-rating">{rating}</span>}
                        <span className={`color-dot color-dot-${color}`} title={color === "w" ? "White" : "Black"} />
                    </div>
                    <div className="captured-row">
                        {captured.map((p, i) => (
                            <img
                                key={`${p}${i}`}
                                className="captured-piece"
                                src={`/pieces/${enemyColor}${p.toUpperCase()}.svg`}
                                alt=""
                                draggable={false}
                            />
                        ))}
                        {materialAdvantage > 0 && <span className="material-adv">+{materialAdvantage}</span>}
                    </div>
                </div>
            </div>
            {rightSlot}
        </div>
    );
}
