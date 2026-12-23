import { copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const output = join(root, "dist");
const coreFiles = [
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
];
const appFiles = [
  "index.html",
  "styles.css",
  "app.js",
  "finance.js",
  "reports.js",
  "assistant.js",
  "attachments.js",
  "news.json",
  "manifest.json",
  "sw.js",
  "icon.svg",
];

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
for (const filename of appFiles) {
  await copyFile(join(root, filename), join(output, filename));
}

const vendorFiles = [
  [
    "node_modules/tesseract.js/dist/tesseract.esm.min.js",
    "vendor/tesseract.js/tesseract.esm.min.js",
  ],
  ["node_modules/tesseract.js/dist/worker.min.js", "vendor/tesseract.js/worker.min.js"],
  ...coreFiles.map((filename) => [
    `node_modules/tesseract.js-core/${filename}`,
    `vendor/tesseract.js-core/${filename}`,
  ]),
  [
    "node_modules/@tesseract.js-data/tha/4.0.0_best_int/tha.traineddata.gz",
    "vendor/tessdata/tha.traineddata.gz",
  ],
  [
    "node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
    "vendor/tessdata/eng.traineddata.gz",
  ],
];

for (const [source, relativeDestination] of vendorFiles) {
  const destination = join(output, relativeDestination);
  await mkdir(dirname(destination), { recursive: true });
  await copyFile(join(root, source), destination);
}
await writeFile(join(output, ".nojekyll"), "");
console.log(`GitHub Pages files prepared in ${output}`);
