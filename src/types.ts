export type Color = "w" | "b";

export type Classification =
    | "brilliant"
    | "great"
    | "best"
    | "excellent"
    | "good"
    | "inaccuracy"
    | "mistake"
    | "blunder"
    | "book"
    | "forced";

export interface GameMove {
    san: string;
    from: string;
    to: string;
    promotion?: string;
    color: Color;
    piece: string;
    captured?: string;
    flags: string;
    fenBefore: string;
    fenAfter: string;
    moveNumber: number;
    isCheck: boolean;
    isMate: boolean;
}

export interface GameData {
    id: string;
    startFen: string;
    moves: GameMove[];
    headers: Record<string, string>;
    result?: string;
    pgn: string;
    source: "pgn" | "play" | "editor" | "example" | "url";
}

export interface EngineLine {
    multipv: number;
    depth: number;
    seldepth?: number;
    /** Score from the point of view of the side to move (UCI convention). */
    scoreType: "cp" | "mate";
    score: number;
    /** Score converted to White's point of view. */
    whiteType: "cp" | "mate";
    whiteScore: number;
    pv: string[];
    nodes?: number;
    nps?: number;
    time?: number;
    lowerbound?: boolean;
}

export interface PositionEval {
    fen: string;
    lines: EngineLine[];
    bestMove?: string;
    depth: number;
}

export interface MoveAnalysis {
    moveIndex: number;
    classification: Classification;
    /** Accuracy percentage for the move (0..100). */
    accuracy: number;
    /** Win-probability loss in percentage points (0..100). */
    loss: number;
    playedSan: string;
    bestSan?: string;
    bestUci?: string;
    evalBefore: EngineLine | null;
    evalAfter: EngineLine | null;
}

export interface GameReport {
    depth: number;
    positions: Record<string, PositionEval>;
    moves: MoveAnalysis[];
    accuracy: { white: number; black: number };
    counts: { white: Record<Classification, number>; black: Record<Classification, number> };
    opening?: string;
    createdAt: number;
}

export interface Settings {
    appTheme: "dark" | "light";
    boardTheme: "emerald" | "walnut" | "ice" | "violet";
    showCoords: boolean;
    showLegal: boolean;
    animation: boolean;
    sound: boolean;
    engineEnabled: boolean;
    engineDepth: number;
    engineLines: number;
    reviewDepth: number;
}

export interface SearchOptions {
    depth?: number;
    movetime?: number;
    multipv?: number;
    skill?: number;
    nodes?: number;
}
