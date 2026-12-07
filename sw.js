/* Offline support: network first, falling back to the last cached copy, so
   updates show up immediately when online and the course still opens offline.
   On a weak connection the network gets a few seconds; after that the cached
   copy is used and the network's answer, when it comes, goes into the cache
   for next time.
   Installing caches the page and every file it loads, so this already works
   after the first visit (the page's own first requests come before the worker). */
const CACHE = "nihon-v22";
const WAIT = 3000; // ms the network gets before the cached copy is used

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then(async (cache) => {
        const page = await fetch("./", { cache: "no-cache" });
        if (!page.ok) return;
        const html = await page.clone().text();
        await cache.put("./", page);
        // Same-origin files the page references: scripts, stylesheet, icon, manifest.
        const files = Array.from(html.matchAll(/(?:src|href)="([^"#:]+)"/g), (m) => m[1]);
        await Promise.all(files.map((f) => cache.add(new Request(f, { cache: "no-cache" })).catch(() => {})));
      })
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Only this site's own files (the fonts included); anything else goes straight to the network.
  if (url.origin !== self.location.origin) return;
  const net = fetch(req).then((res) => {
    if (res && (res.ok || res.type === "opaque")) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy));
    }
    return res;
  });
  const cached = () => caches.match(req).then((hit) => hit || (req.mode === "navigate" ? caches.match("./") : undefined));
  // The version check (sw.js) always waits for the network: it is tiny, and a cached answer would hide an update.
  const slow = url.pathname.endsWith("/sw.js")
    ? null
    : new Promise((resolve) => setTimeout(() => cached().then((hit) => hit && resolve(hit)), WAIT));
  event.waitUntil(net.catch(() => {}));
  event.respondWith(Promise.race(slow ? [net, slow] : [net]).catch(() => cached()));
});
