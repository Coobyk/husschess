# Husschess

Free, in-browser chess game analysis, inspired by WintrChess. Everything runs locally in your browser with
Stockfish 17.1 (WASM), so there is no analysis quota and no account required.

**Live site:** https://anal.coobyk.com

## Features

- **Game review** — analyse every move with Stockfish and get accuracy scores, move classifications
  (Brilliant, Great, Best, Excellent, Good, Inaccuracy, Mistake, Blunder, Book, Forced), an evaluation graph and
  key moments.
- **Live engine** — Stockfish 17.1 running in a Web Worker with MultiPV (1–3 lines), adjustable depth, principal
  variations and best-move arrows. Uses the multi-threaded WASM build when cross-origin isolation is available
  and falls back to the single-threaded build otherwise.
- **Board interaction** — drag or click pieces, legal-move highlights, promotion picker, board flip, keyboard
  navigation (`←`/`→`, `F`), captured pieces and material count.
- **Imports** — paste a PGN, upload a `.pgn` file, load a Lichess or Chess.com game link, load a FEN position, or
  pick one of the built-in famous games.
- **Opening explorer** — local opening-book naming for positions (Lichess `chess-openings` dataset) plus live
  Lichess Masters and Lichess community explorer lookups.
- **Play vs Stockfish** — play games against the engine at several strength levels, with hints, undo, resign and
  one-click hand-off to full game analysis.
- **Board editor** — set up any position visually or via FEN, tune side to move and castling rights, then send it
  straight to analysis.
- **Settings** — dark/light theme, four board themes, coordinates, legal moves, piece animation, sound and engine
  defaults. Settings and the last loaded game persist in `localStorage`.

## Tech stack

- React 18 + TypeScript + Vite
- [`chess.js`](https://github.com/jhlywa/chess.js) for move generation and PGN parsing
- [`stockfish`](https://www.npmjs.com/package/stockfish) 17.1 WASM (lite builds)
- Cloudflare Pages static hosting + Pages Functions (`/api/import`)
- Opening names generated from [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings)
- Piece art: cburnett SVGs from [lichess-org/lila](https://github.com/lichess-org/lila)

## Local development

Requires [Bun](https://bun.sh) (or Node.js with npm) and Node.js 20+.

```bash
bun install
bun run dev       # Vite dev server at http://127.0.0.1:5173
bun run build     # type-check + production build into dist/
bun run preview   # serve the production build locally
```

`prebuild` runs `scripts/copy-engine.mjs`, which copies the Stockfish WASM/JS files and writes
`public/engine/manifest.json` from `node_modules/stockfish`.

### Game URL imports

Lichess game links are fetched directly in the browser (Lichess export CORS is open). Other links, including
Lichess studies and Chess.com links, go through the Pages Function in `functions/api/import.ts`:

```bash
bun run build
wrangler pages dev dist   # tests the static site + /api/import locally
```

Chess.com blocks automated downloads behind a Cloudflare challenge, so the UI falls back to asking for a pasted
PGN when automatic import is unavailable.

## Deployment

The site is deployed to Cloudflare Pages as project `husschess` with `dist` as the asset directory and `functions/`
as the Pages Functions directory:

```bash
bun run build
wrangler pages deploy dist --project-name husschess --branch=main
```

`public/_headers` sets `Cross-Origin-Opener-Policy: same-origin` and
`Cross-Origin-Embedder-Policy: require-corp` so `SharedArrayBuffer` is available for the multi-threaded engine,
plus long-lived caching for engine and asset files.

### Custom domain

`anal.coobyk.com` is served by a small Worker (`worker/index.js`, project `husschess-proxy`) that proxies to
`https://husschess.pages.dev` and passes through the Pages headers, including COOP/COEP. The Worker owns the
custom domain, so Cloudflare creates the DNS record automatically:

```bash
bun run deploy:proxy
# then attach anal.coobyk.com as a Worker custom domain:
# PUT /accounts/{account_id}/workers/domains
# { "zone_id": "...", "hostname": "anal.coobyk.com",
#   "service": "husschess-proxy", "environment": "production" }
```

This workaround is needed because Pages custom domains added through the REST API do not create their DNS
record, and Wrangler's OAuth scopes do not include DNS edit. If a DNS-enabled API token is available, the Worker
can be dropped and `anal.coobyk.com` can instead be added as a Pages custom domain with a CNAME to
`husschess.pages.dev`.
