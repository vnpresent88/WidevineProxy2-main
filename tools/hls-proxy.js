// Local HLS proxy that removes ad-break markers (EXT-X-DATERANGE interstitials,
// EXT-X-DISCONTINUITY and repeated EXT-X-MAP) from playlists so that downloaders
// such as N_m3u8DL-RE don't stop at the first ad break.
//
// Usage:
//   node tools/hls-proxy.js [port]
// Then replace "https://HOST" in the manifest URL with "http://127.0.0.1:PORT/HOST",
// e.g. https://live-espn-ftc.../dvt3=.../x.m3u8  ->  http://127.0.0.1:8787/live-espn-ftc.../dvt3=.../x.m3u8
// Keep the same headers (-H) and --key from the extension command.
const http = require("http");
const https = require("https");

const PORT = Number(process.argv[2] || 8787);

function fixPlaylist(text) {
    const out = [];
    let seenMap = false;
    for (const line of text.split(/\r?\n/)) {
        if (line.startsWith("#EXT-X-DISCONTINUITY")) continue; // also matches -SEQUENCE
        if (line.startsWith("#EXT-X-DATERANGE") && line.includes("interstitial")) continue;
        if (line.startsWith("#EXT-X-MAP")) {
            if (seenMap) continue;
            seenMap = true;
        }
        out.push(line);
    }
    return out.join("\n");
}

http.createServer((req, res) => {
    const m = req.url.match(/^\/([^\/]+)(\/.*)$/);
    if (!m) { res.writeHead(400); return res.end("bad url"); }
    const [, host, path] = m;

    const headers = { ...req.headers, host };
    delete headers["accept-encoding"];

    const up = https.request({ host, path, method: req.method, headers }, (ur) => {
        const isPlaylist = /\.m3u8(\?|$)/.test(path) ||
            String(ur.headers["content-type"] || "").includes("mpegurl");
        if (!isPlaylist || ur.statusCode !== 200) {
            res.writeHead(ur.statusCode, ur.headers);
            return ur.pipe(res);
        }
        const chunks = [];
        ur.on("data", c => chunks.push(c));
        ur.on("end", () => {
            const body = Buffer.from(fixPlaylist(Buffer.concat(chunks).toString("utf8")));
            const h = { ...ur.headers, "content-length": body.length };
            delete h["content-encoding"];
            res.writeHead(200, h);
            res.end(body);
        });
    });
    up.on("error", (e) => { res.writeHead(502); res.end(String(e)); });
    req.pipe(up);
}).listen(PORT, "127.0.0.1", () => console.log("HLS proxy on http://127.0.0.1:" + PORT));
