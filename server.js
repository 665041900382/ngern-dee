import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";

const root = new URL(".", import.meta.url);
const files = new Map([
  ["/", "index.html"],
  ["/index.html", "index.html"],
  ["/styles.css", "styles.css"],
  ["/app.js", "app.js"],
  ["/finance.js", "finance.js"],
  ["/reports.js", "reports.js"],
  ["/assistant.js", "assistant.js"],
  ["/news.json", "news.json"],
  ["/manifest.json", "manifest.json"],
  ["/sw.js", "sw.js"],
  ["/icon.svg", "icon.svg"],
  ["/attachments.js", "attachments.js"],
  ["/vendor/tesseract.js/tesseract.esm.min.js", "node_modules/tesseract.js/dist/tesseract.esm.min.js"],
  ["/vendor/tesseract.js/worker.min.js", "node_modules/tesseract.js/dist/worker.min.js"],
  ["/vendor/tessdata/tha.traineddata.gz", "node_modules/@tesseract.js-data/tha/4.0.0_best_int/tha.traineddata.gz"],
  ["/vendor/tessdata/eng.traineddata.gz", "node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz"],
]);
for (const filename of [
  "tesseract-core.wasm.js",
  "tesseract-core.wasm",
  "tesseract-core-simd.wasm.js",
  "tesseract-core-simd.wasm",
  "tesseract-core-lstm.wasm.js",
  "tesseract-core-lstm.wasm",
  "tesseract-core-simd-lstm.wasm.js",
  "tesseract-core-simd-lstm.wasm",
  "tesseract-core-relaxedsimd.wasm.js",
  "tesseract-core-relaxedsimd.wasm",
  "tesseract-core-relaxedsimd-lstm.wasm.js",
  "tesseract-core-relaxedsimd-lstm.wasm",
]) {
  files.set(`/vendor/tesseract.js-core/${filename}`, `node_modules/tesseract.js-core/${filename}`);
}
const contentTypes = new Map([
  [".html", "text/html; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".json", "application/manifest+json; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".wasm", "application/wasm"],
  [".gz", "application/gzip"],
]);
const port = Number(process.env.PORT || 4173);

createServer(async (request, response) => {
  const path = new URL(request.url, `http://${request.headers.host}`).pathname;
  const filename = files.get(path);
  if (!filename) {
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    response.end("Not found");
    return;
  }
  try {
    const body = await readFile(new URL(filename, root));
    response.writeHead(200, {
      "content-type": contentTypes.get(extname(filename)),
      "cache-control": "no-cache",
      "x-content-type-options": "nosniff",
    });
    response.end(body);
  } catch (error) {
    response.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
    response.end("Unable to load app");
    console.error(error);
  }
}).listen(port, "0.0.0.0", () => {
  console.log(`เงินดี is running at http://localhost:${port}`);
});
