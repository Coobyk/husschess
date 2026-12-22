// Serves anal.coobyk.com by proxying to the Cloudflare Pages deployment.
//
// Cloudflare Pages custom domains added through the REST API do not create the
// DNS record, and the Pages OAuth scopes do not include DNS edit. A Worker
// custom domain does create its DNS record automatically, so this Worker owns
// the hostname and forwards requests (including /api/import) to Pages.
const ORIGIN = "https://husschess.pages.dev";
const ENGINE_ORIGIN = "https://vmd214973.tail18bdfc.ts.net:8443/engine";

export default {
    async fetch(request) {
        const incoming = new URL(request.url);

        // Same-origin proxy to the Stockfish analysis service running on the VPS.
        if (incoming.pathname === "/engine-api" || incoming.pathname.startsWith("/engine-api/")) {
            if (request.method !== "GET" && request.method !== "HEAD") {
                return new Response(JSON.stringify({ error: "Method not allowed" }), {
                    status: 405,
                    headers: { "content-type": "application/json; charset=utf-8" }
                });
            }
            const upstream = new URL(ENGINE_ORIGIN + incoming.pathname.slice("/engine-api".length) + incoming.search);
            const engineHeaders = new Headers(request.headers);
            engineHeaders.delete("host");
            engineHeaders.delete("cf-connecting-ip");
            engineHeaders.delete("cf-ipcountry");
            engineHeaders.delete("cf-ray");
            engineHeaders.delete("cf-visitor");
            engineHeaders.delete("x-forwarded-proto");
            engineHeaders.delete("x-real-ip");
            try {
                const upstreamRes = await fetch(upstream.toString(), {
                    method: request.method,
                    headers: engineHeaders
                });
                const out = new Headers(upstreamRes.headers);
                out.delete("set-cookie");
                return new Response(upstreamRes.body, {
                    status: upstreamRes.status,
                    statusText: upstreamRes.statusText,
                    headers: out
                });
            } catch (err) {
                return new Response(JSON.stringify({ error: "Analysis service is unreachable." }), {
                    status: 502,
                    headers: { "content-type": "application/json; charset=utf-8" }
                });
            }
        }

        const target = new URL(ORIGIN);
        target.pathname = incoming.pathname;
        target.search = incoming.search;

        const headers = new Headers(request.headers);
        headers.delete("host");
        headers.delete("cf-connecting-ip");
        headers.delete("cf-ipcountry");
        headers.delete("cf-ray");
        headers.delete("cf-visitor");
        headers.delete("x-forwarded-proto");
        headers.delete("x-real-ip");

        const init = {
            method: request.method,
            headers,
            redirect: "manual"
        };
        if (request.method !== "GET" && request.method !== "HEAD") {
            init.body = request.body;
        }

        const response = await fetch(target.toString(), init);
        const out = new Headers(response.headers);
        out.set("x-served-by", "husschess-proxy");
        return new Response(response.body, {
            status: response.status,
            statusText: response.statusText,
            headers: out
        });
    }
};
