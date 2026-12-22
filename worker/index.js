// Serves anal.coobyk.com by proxying to the Cloudflare Pages deployment.
//
// Cloudflare Pages custom domains added through the REST API do not create the
// DNS record, and the Pages OAuth scopes do not include DNS edit. A Worker
// custom domain does create its DNS record automatically, so this Worker owns
// the hostname and forwards requests (including /api/import) to Pages.
const ORIGIN = "https://husschess.pages.dev";

export default {
    async fetch(request) {
        const incoming = new URL(request.url);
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
