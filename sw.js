/* Service Worker: App startet wie eine echte App, auch bei schlechtem Netz.
   Eigene Dateien: erst Netz (immer aktuell), sonst Zwischenspeicher.
   Daten (Supabase, Gemini) werden nie zwischengespeichert. */
const VERSION = "badplaner-v3";
const KERN = ["./", "index.html", "app.css", "plan3d.js", "kunde-pdf.js", "logo.jpg", "manifest.webmanifest",
  "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png", "icons/favicon-32.png"];
const FREMD = /^https:\/\/(cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)\//;

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(KERN)).catch(() => {}));
});
self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSION) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener("message", e => { if (e.data === "aktivieren") self.skipWaiting(); });

self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET") return;
  const url = new URL(r.url);
  if (url.origin === location.origin) {
    if (url.pathname.endsWith("/kunde.html")) return;          // Kundenseite normal laden
    e.respondWith(netzZuerst(r, url.pathname.endsWith("/") || r.mode === "navigate"));
  } else if (FREMD.test(r.url)) {
    e.respondWith(speicherZuerst(r));                            // Bibliotheken und Schriften
  }
});

async function netzZuerst(r, seite) {
  const c = await caches.open(VERSION);
  try {
    const antwort = await fetch(r, { cache: "no-cache" });
    if (antwort.ok) c.put(seite ? "index.html" : r, antwort.clone());
    return antwort;
  } catch (_) {
    const alt = await c.match(seite ? "index.html" : r, { ignoreSearch: true });
    return alt || new Response("Keine Verbindung.", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
}
async function speicherZuerst(r) {
  const c = await caches.open(VERSION);
  const alt = await c.match(r);
  if (alt) return alt;
  const antwort = await fetch(r);
  if (antwort.ok || antwort.type === "opaque") c.put(r, antwort.clone());
  return antwort;
}
