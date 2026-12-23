import type { Classification } from "../types";

export interface ClassificationMeta {
    label: string;
    short: string;
    color: string;
    textColor: string;
    description: string;
}

export const CLASSIFICATION_META: Record<Classification, ClassificationMeta> = {
    brilliant: {
        label: "Brilliant",
        short: "!!",
        color: "#14b8a6",
        textColor: "#042f2e",
        description: "A sound sacrifice or tactical idea that keeps a winning advantage."
    },
    great: {
        label: "Great",
        short: "!",
        color: "#4b91d1",
        textColor: "#eff6ff",
        description: "A critical move: the only good move, or one that changes the outcome."
    },
    best: {
        label: "Best",
        short: "★",
        color: "#6bab3a",
        textColor: "#f7fee7",
        description: "The engine's top choice."
    },
    excellent: {
        label: "Excellent",
        short: "✓",
        color: "#8ebf4d",
        textColor: "#1a2e05",
        description: "Nearly as good as the best move."
    },
    good: {
        label: "Good",
        short: "✓",
        color: "#9fb086",
        textColor: "#1a2410",
        description: "A reasonable move that keeps the position playable."
    },
    inaccuracy: {
        label: "Inaccuracy",
        short: "?!",
        color: "#efb73e",
        textColor: "#3b2800",
        description: "A slightly imprecise move that gives away some advantage."
    },
    mistake: {
        label: "Mistake",
        short: "?",
        color: "#e2822a",
        textColor: "#2b1300",
        description: "A clear error that noticeably worsens the position."
    },
    blunder: {
        label: "Blunder",
        short: "??",
        color: "#d34848",
        textColor: "#fff1f1",
        description: "A serious error that can change the result of the game."
    },
    book: {
        label: "Book",
        short: "BK",
        color: "#a5835f",
        textColor: "#fff7ed",
        description: "A known opening move from theory."
    },
    forced: {
        label: "Forced",
        short: "→",
        color: "#8193a6",
        textColor: "#0f172a",
        description: "The only legal move available."
    }
};

export const CLASSIFICATION_ORDER: Classification[] = [
    "brilliant",
    "great",
    "best",
    "excellent",
    "good",
    "inaccuracy",
    "mistake",
    "blunder",
    "book",
    "forced"
];

export function emptyCounts(): Record<Classification, number> {
    const counts = {} as Record<Classification, number>;
    for (const key of CLASSIFICATION_ORDER) counts[key] = 0;
    return counts;
}
