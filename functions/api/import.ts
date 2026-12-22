interface PagesContext {
    request: Request;
}

const LICHESS_ID = /lichess\.org\/(?:game\/)?(?:export\/)?([A-Za-z0-9]{8})/i;
const LICHESS_STUDY = /lichess\.org\/study\/([A-Za-z0-9]{8})(?:\/([A-Za-z0-9]{8}))?/i;
const CHESSCOM_GAME = /chess\.com\/(?:analysis\/)?(?:game\/)?(live|daily)\/(\d+)/i;

const BROWSER_HEADERS = {
    "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,text/plain,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9"
};

function json(body: Record<string, unknown>, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "public, max-age=300"
        }
    });
}

function looksLikePgn(text: string): boolean {
    return /\[Event\s+"/.test(text) || /\b1\.\s*[a-hNBO]/.test(text);
}

async function fetchText(url: string, headers: Record<string, string>, timeoutMs = 12000): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetch(url, { headers, signal: controller.signal, redirect: "follow" });
    } finally {
        clearTimeout(timer);
    }
}

async function importLichess(id: string): Promise<{ pgn?: string; error?: string; status?: number }> {
    const headers = {
        Accept: "application/x-chess-pgn, text/plain;q=0.9, */*;q=0.5",
        "User-Agent": "Husschess/1.0 (game import; https://anal.coobyk.com)"
    };
    const urls = [
        `https://lichess.org/game/export/${id}?evals=false&clocks=false&literate=false&tags=true`,
        `https://lichess.org/game/export/${id}.pgn`
    ];
    for (const url of urls) {
        try {
            const res = await fetchText(url, headers);
            if (!res.ok) continue;
            const text = await res.text();
            if (looksLikePgn(text)) return { pgn: text };
        } catch {
            // try next URL
        }
    }
    return { error: "Couldn't find that Lichess game. Check the link and try again.", status: 404 };
}

async function importLichessStudy(studyId: string, chapterId?: string): Promise<{ pgn?: string; error?: string; status?: number }> {
    const headers = {
        Accept: "application/x-chess-pgn, text/plain;q=0.9, */*;q=0.5",
        "User-Agent": "Husschess/1.0 (game import; https://anal.coobyk.com)"
    };
    const urls = chapterId
        ? [
              `https://lichess.org/api/study/${studyId}/${chapterId}.pgn?clocks=false&comments=true`,
              `https://lichess.org/api/study/${studyId}.pgn?clocks=false`
          ]
        : [`https://lichess.org/api/study/${studyId}.pgn?clocks=false`];
    for (const url of urls) {
        try {
            const res = await fetchText(url, headers);
            if (!res.ok) continue;
            const text = await res.text();
            if (looksLikePgn(text)) return { pgn: text };
        } catch {
            // try next URL
        }
    }
    return { error: "Couldn't load that Lichess study. Make sure it is public.", status: 404 };
}

async function importChessCom(type: string, id: string): Promise<{ pgn?: string; error?: string; status?: number }> {
    const candidates =
        type === "daily"
            ? [
                  `https://www.chess.com/callback/daily/game/${id}`,
                  `https://www.chess.com/game/daily/${id}/download`,
                  `https://www.chess.com/callback/live/game/${id}`
              ]
            : [
                  `https://www.chess.com/callback/live/game/${id}`,
                  `https://www.chess.com/game/live/${id}/download`,
                  `https://www.chess.com/callback/daily/game/${id}`
              ];

    for (const url of candidates) {
        try {
            const res = await fetchText(url, BROWSER_HEADERS);
            if (!res.ok) continue;
            const text = await res.text();
            if (looksLikePgn(text)) {
                // Some download endpoints prepend headers or HTML; trim to the PGN body.
                const start = text.search(/\[Event\s+"/);
                return { pgn: start > 0 ? text.slice(start) : text };
            }
            // Callback endpoints return JSON with a `pgn` field.
            if (text.trim().startsWith("{")) {
                try {
                    const data = JSON.parse(text);
                    const pgn =
                        (typeof data?.pgn === "string" && data.pgn) ||
                        (typeof data?.game?.pgn === "string" && data.game.pgn) ||
                        (typeof data?.data?.pgn === "string" && data.data.pgn) ||
                        null;
                    if (pgn && looksLikePgn(pgn)) return { pgn };
                } catch {
                    // ignore malformed JSON
                }
            }
        } catch {
            // try next candidate
        }
    }
    return {
        error: "Chess.com blocks automated game downloads. Open the game on Chess.com, use Share → PGN / Download, and paste the PGN in the PGN tab.",
        status: 502
    };
}

export async function onRequest({ request }: PagesContext): Promise<Response> {
    if (request.method !== "GET" && request.method !== "HEAD") {
        return json({ error: "Method not allowed." }, 405);
    }
    const url = new URL(request.url);
    const target = (url.searchParams.get("url") || "").trim();
    if (!target) return json({ error: "Missing game URL." }, 400);

    let normalized = target;
    if (!/^https?:\/\//i.test(normalized)) normalized = `https://${normalized}`;

    let parsed: URL;
    try {
        parsed = new URL(normalized);
    } catch {
        return json({ error: "That doesn't look like a valid URL." }, 400);
    }

    const host = parsed.hostname.replace(/^www\./i, "");
    if (host === "lichess.org" || host.endsWith(".lichess.org")) {
        const study = normalized.match(LICHESS_STUDY);
        if (study) {
            const result = await importLichessStudy(study[1], study[2]);
            return json(result, result.error ? result.status ?? 404 : 200);
        }
        const game = normalized.match(LICHESS_ID);
        if (!game) {
            return json({ error: "Paste a direct Lichess game link, e.g. https://lichess.org/abcdefgh." }, 400);
        }
        const result = await importLichess(game[1]);
        return json(result, result.error ? result.status ?? 404 : 200);
    }

    if (host === "chess.com" || host.endsWith(".chess.com")) {
        const game = normalized.match(CHESSCOM_GAME);
        if (!game) {
            return json(
                { error: "Paste a direct Chess.com game link, e.g. https://www.chess.com/game/live/123456789." },
                400
            );
        }
        const result = await importChessCom(game[1].toLowerCase(), game[2]);
        return json(result, result.error ? result.status ?? 502 : 200);
    }

    return json(
        {
            error: "Only Lichess and Chess.com links are supported. Paste the PGN directly for other sites."
        },
        400
    );
}
