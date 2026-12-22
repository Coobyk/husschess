// Copies the Stockfish WASM engine files from node_modules into public/engine
// and writes a small manifest so the app can load the right build at runtime.
import { copyFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = join(root, "node_modules", "stockfish", "src");
const outDir = join(root, "public", "engine");

if (!existsSync(srcDir)) {
    console.error("Stockfish package not found. Run `bun install` first.");
    process.exit(1);
}

mkdirSync(outDir, { recursive: true });

const files = readdirSync(srcDir);
const pick = (re) => files.find((f) => re.test(f));

const multiJs = pick(/^stockfish-17\.1-lite-[0-9a-f]+\.js$/);
const singleJs = pick(/^stockfish-17\.1-lite-single-[0-9a-f]+\.js$/);

if (!multiJs || !singleJs) {
    console.error("Could not find Stockfish lite builds in", srcDir);
    process.exit(1);
}

const toCopy = [multiJs, multiJs.replace(/\.js$/, ".wasm"), singleJs, singleJs.replace(/\.js$/, ".wasm")];

for (const file of toCopy) {
    const from = join(srcDir, file);
    if (!existsSync(from)) {
        console.error("Missing engine file:", from);
        process.exit(1);
    }
    copyFileSync(from, join(outDir, file));
}

// Remove stale engine files from older package versions.
for (const file of readdirSync(outDir)) {
    if (!toCopy.includes(file) && file !== "manifest.json") {
        try { (await import("node:fs")).unlinkSync(join(outDir, file)); } catch {}
    }
}

writeFileSync(
    join(outDir, "manifest.json"),
    JSON.stringify({ multi: `/engine/${multiJs}`, single: `/engine/${singleJs}` }, null, 2)
);

console.log(`Stockfish engine ready: ${multiJs}, ${singleJs}`);
