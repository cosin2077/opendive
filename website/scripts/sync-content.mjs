import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const websiteRoot = resolve(__dirname, "..");
const repoRoot = resolve(websiteRoot, "..");
const publicDir = resolve(websiteRoot, "public");

mkdirSync(publicDir, { recursive: true });

const llmsSrc = resolve(repoRoot, "llms.txt");
if (existsSync(llmsSrc)) {
    copyFileSync(llmsSrc, resolve(publicDir, "llms.txt"));
}

console.log("[opendive/website] Synced llms.txt into website/public/");
