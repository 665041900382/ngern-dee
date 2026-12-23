import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fetchNewsFeed } from "./news-feed.js";

const outputFlag = process.argv.indexOf("--output");
const outputPath = resolve(outputFlag >= 0 ? process.argv[outputFlag + 1] || "news.json" : "news.json");
const news = await fetchNewsFeed();
await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, `${JSON.stringify(news, null, 2)}\n`, "utf8");
console.log(`Fetched ${news.items.length} articles from public feeds into ${outputPath}`);
