let ctx: AudioContext | null = null;

function getContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    try {
        if (!ctx) {
            const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
            if (!Ctor) return null;
            ctx = new Ctor();
        }
        if (ctx.state === "suspended") void ctx.resume();
        return ctx;
    } catch {
        return null;
    }
}

type SoundKind = "move" | "capture" | "check" | "castle" | "start" | "end" | "notify";

/** Small synthesized sound set — no external audio files needed. */
export function playSound(kind: SoundKind, enabled: boolean) {
    if (!enabled) return;
    const context = getContext();
    if (!context) return;

    const now = context.currentTime;
    const makeTone = (freq: number, start: number, duration: number, gainValue: number, type: OscillatorType = "sine", endFreq?: number) => {
        const osc = context.createOscillator();
        const gain = context.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, start);
        if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, start + duration);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(gainValue, start + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
        osc.connect(gain).connect(context.destination);
        osc.start(start);
        osc.stop(start + duration + 0.02);
    };

    switch (kind) {
        case "move":
            makeTone(260, now, 0.07, 0.08, "triangle", 170);
            break;
        case "capture":
            makeTone(180, now, 0.09, 0.11, "triangle", 110);
            makeTone(90, now, 0.12, 0.08, "sine", 60);
            break;
        case "castle":
            makeTone(230, now, 0.06, 0.07, "triangle", 170);
            makeTone(280, now + 0.07, 0.06, 0.07, "triangle", 200);
            break;
        case "check":
            makeTone(720, now, 0.1, 0.07, "sine", 880);
            makeTone(960, now + 0.1, 0.12, 0.06, "sine", 960);
            break;
        case "start":
            makeTone(392, now, 0.12, 0.06, "sine");
            makeTone(523, now + 0.1, 0.16, 0.06, "sine");
            break;
        case "end":
            makeTone(523, now, 0.15, 0.07, "sine");
            makeTone(392, now + 0.14, 0.2, 0.06, "sine");
            break;
        case "notify":
            makeTone(660, now, 0.07, 0.04, "sine");
            break;
    }
}
