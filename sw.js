const CACHE_NAME = "ngern-dee-shell-v15";
const APP_SHELL = [
  "./", "./index.html", "./styles.css", "./app.js", "./finance.js", "./reports.js", "./assistant.js",
  "./attachments.js", "./news.json", "./manifest.json", "./icon.svg", "./vendor/tesseract.js/tesseract.esm.min.js",
  "./vendor/tesseract.js/worker.min.js",
].map((path) => new URL(path, self.registration.scope).href);

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const requestUrl = new URL(event.request.url);
  if (requestUrl.origin !== self.location.origin) return;
  if (requestUrl.pathname === new URL("./news.json", self.registration.scope).pathname) {
    event.respondWith(fetch(event.request)
      .then((response) => {
        if (!response.ok) throw new Error(`News request failed with HTTP ${response.status}`);
        const copy = response.clone();
        event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy)));
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(event.request);
        if (cached) return cached;
        return new Response(JSON.stringify({ items: [], warnings: ["ไม่มีข้อมูลข่าวออฟไลน์"] }), {
          status: 503,
          headers: { "content-type": "application/json; charset=utf-8" },
        });
      }));
    return;
  }
  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request).then((response) => {
      if (response.ok && requestUrl.pathname !== "/") {
        const copy = response.clone();
        event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy)));
      }
      return response;
    })),
  );
});
