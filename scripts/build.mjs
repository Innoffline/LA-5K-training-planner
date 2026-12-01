import { mkdir, readFile, writeFile } from "node:fs/promises";

const assetTypes = {
  "index.html": "text/html; charset=utf-8",
  "styles.css": "text/css; charset=utf-8",
  "planner.mjs": "text/javascript; charset=utf-8",
  "training.mjs": "text/javascript; charset=utf-8",
  "elysian-run.webp": "image/webp",
};

const root = new URL("../", import.meta.url);
const assets = await Promise.all(Object.entries(assetTypes).map(async ([name, type]) => {
  const binary = name.endsWith(".webp");
  const body = await readFile(new URL(`public/${name}`, root), binary ? "base64" : "utf8");
  return [name === "index.html" ? "/" : `/${name}`, { body, binary, type }];
}));

const training = await readFile(new URL("public/training.mjs", root), "utf8");
const worker = await readFile(new URL("worker/index.mjs", root), "utf8");
const output = new URL("dist/server/", root);
await mkdir(output, { recursive: true });
await writeFile(new URL("index.js", output), `${training}\nconst assets = ${JSON.stringify(Object.fromEntries(assets))};\n${worker}`);
