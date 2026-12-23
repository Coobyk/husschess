# Husschess

Free chess game analysis powered by Stockfish running on a VPS. Paste a Lichess link,
a PGN or a FEN and the review starts by itself. No account and no analysis quota.

**Live site:** https://anal.coobyk.com

## Features

- **Game review** — analyse every position with Stockfish and get accuracy scores, move classifications
  (Brilliant, Great, Best, Excellent, Good, Inaccuracy, Mistake, Blunder, Book, Forced), an evaluation graph and
  key moments. Blunders and mistakes explain themselves (eval swing, pawns given away, the reply it allows) and
  so do brilliants (why the sacrifice holds, with the engine's follow-up line) — both explanations can be turned
  off in Settings.
- **Live engine** — the VPS Stockfish pool evaluates the current position with MultiPV (1–3 lines), adjustable
  depth, principal variations and a best-move arrow. Live updates stream over Server-Sent Events.
- **Board interaction** — drag or click pieces, legal-move highlights, promotion picker, board flip, keyboard
  navigation (`←`/`→`, `F`, `[`/`]` for the next key moment, `?` for the shortcut sheet), captured pieces and
  material count.
- **One input** — a single field at the top of the page takes a Lichess game link, a Lichess username, a PGN or a
  FEN; the kind is detected from what you paste and the game review starts automatically.
- **Usernames & side filter** — type a Lichess username to list that player's recent games and open any of them
  straight into a review; the report can then be filtered to show only one player's moves and key moments.
- **Opening explorer** — local opening-book naming for positions (Lichess `chess-openings` dataset) plus live
  Lichess Masters and Lichess community explorer lookups.
- **Usable anywhere** — touch-sized controls, safe-area padding and a PWA manifest so the site can be installed
  on a phone or iPad.
- **Settings** — coordinates, legal moves, piece animation, sound, board visuals (eval bar, best-move arrow,
  move badges), explanations and engine defaults. Settings and the last loaded game persist in `localStorage`.
- **Shareable state** — the loaded game and current move live in the URL (`?pgn=` gzipped, `&ply=`, or `?fen=`
  for a bare position), so a refresh restores the board, the move you were on and the review.
- **Caching** — evaluations are cached on the VPS (file-backed, survives restarts) and finished reports are kept
  in the browser's IndexedDB, so re-opening a game is instant.
- **Annotated PGN** — downloading a PGN after a review includes `[%eval]` scores, classifications and the short
  explanation for key moves.

## Tech stack

- React 18 + TypeScript + Vite
- [`chess.js`](https://github.com/jhlywa/chess.js) for move generation and PGN parsing
- [LunIcons](https://lunicons.app/) icons
- Cloudflare Pages static hosting + Pages Functions (`/api/import`)
- Cloudflare Worker (`husschess-proxy`) serving `anal.coobyk.com` and proxying `/engine-api/*` to the VPS
- Stockfish service (`server/engine.mjs`) on the VPS, exposed through Tailscale Funnel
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

Live analysis calls `/engine-api/*` on the same origin. During `bun run dev` you can point Vite at the VPS
service with a proxy, or test against the deployed site at https://anal.coobyk.com.

### Engine service (VPS)

`server/engine.mjs` is a small dependency-free Node HTTP service that keeps Stockfish processes
(`/home/servitrum/.local/share/husschess/stockfish` + NNUE) and exposes:

- `GET /health` — engine name, pool size and threads per engine
- `GET /analyze?fen=…&depth=…&multipv=…` — plain JSON evaluation
- `GET /analyze?fen=…&depth=…&multipv=…&stream=1` — Server-Sent Events (`lines` updates, then `final`)
- `GET /analyze-batch?fen=…&fen=…&depth=…&multipv=…` — Server-Sent Events (`result` per position as it
  finishes, then `done`); up to 96 positions per request

The service runs a pool of six engines (`POOL_SIZE=6`), one per vCPU. Live analysis gets a single engine with
five search threads (`THREADS=5`) for depth as fast as possible; batched game review spreads the positions
across the whole pool with one thread per engine, because six parallel searches finish a game far sooner than
one engine searching move by move. Both values can be overridden through the environment. Searches have a 30s
watchdog (`SEARCH_TIMEOUT_MS`) that sends `stop` if no `bestmove` arrives, and each request is logged with its
start, completion or early close.

Because both the engine and the Fishnet client run as systemd user services, their cgroup CPU weights matter more
than process nice values. The engine unit sets `CPUWeight=500` and a drop-in for `fishnet.service`
(`server/fishnet-low-cpu.conf`, installed at `~/.config/systemd/user/fishnet.service.d/10-low-cpu.conf` with
`CPUWeight=20`) keeps Fishnet from taking half the VPS CPU during local searches.

Live analysis and game review first check Lichess's public `cloud-eval` database through a memoized
bounded-concurrency client (`src/lib/cloudEval.ts`, 4 requests in flight, 25ms start spacing, 2s request
timeout) and race it against the VPS stream. Live-position lookups jump ahead of review prefetching.
Cloud hits satisfying the requested depth and line count return instantly and cancel the VPS search; misses,
shallow results, timeouts and errors fall back to the VPS Stockfish engine. A 429 from Lichess starts a 4s
fail-fast cooldown instead of retrying in a loop, and game review stops cloud prefetching at the first
miss/rate-limit/error so the remaining positions go straight to the VPS. Review defaults to depth 16 to
match live analysis, now that the pool gets through a whole game in seconds; shallower depths remain
selectable. Whatever the cloud database does not already know goes out as one streamed
`/engine-api/analyze-batch` request per 24 positions, so a full review no longer pays an HTTP round trip
per move.

It listens on `127.0.0.1:8787` via the `husschess-engine.service` user systemd unit. Tailscale Funnel publishes it
at `https://vmd214973.tail18bdfc.ts.net:8443/engine`, and the Cloudflare Worker proxies `/engine-api/*` to that URL.

```bash
# on the VPS
systemctl --user status husschess-engine
tailscale funnel status
```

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

Every push to `main` is built and deployed to Cloudflare Pages by
[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml). It needs two repository secrets:

- `CLOUDFLARE_API_TOKEN` — an API token with **Account → Cloudflare Pages → Edit** (create one at
  <https://dash.cloudflare.com/profile/api-tokens>).
- `CLOUDFLARE_ACCOUNT_ID` — the Cloudflare account id that owns the `husschess` Pages project.

To deploy by hand, the site is project `husschess` on Cloudflare Pages with `dist` as the asset directory and
`functions/` as the Pages Functions directory:

```bash
bun run build
wrangler pages deploy dist --project-name husschess --branch=main
```

### Custom domain

`anal.coobyk.com` is served by a small Worker (`worker/index.js`, project `husschess-proxy`) that proxies to
`https://husschess.pages.dev`, passes requests through, and proxies `/engine-api/*` to the VPS engine service. The
Worker owns the custom domain, so Cloudflare creates the DNS record automatically:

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
`husschess.pages.dev` (keeping `/engine-api/*` routed to the VPS some other way).

## License

The application code is released under the [MIT License](LICENSE).

Icons come from [LunIcons](https://lunicons.app) and are used under a personal LunIcons license.

Bundled third-party assets keep their own licenses: the cburnett piece set comes from
[lichess-org/lila](https://github.com/lichess-org/lila) and is GPL-3.0, the opening names come from
[lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) (CC0), and Stockfish, chess.js and
lucide-react are used under their respective licenses.
