import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const iconSource = path.join(root, "assets", "icon.png");
const iconTarget = path.join(dist, "icon.png");

await fs.copyFile(iconSource, iconTarget);

const manifest = {
  id: "/",
  name: "A Boleia",
  short_name: "A Boleia",
  description: "Partilha boleias com segurança em Angola.",
  lang: "pt-AO",
  start_url: "/",
  scope: "/",
  display: "standalone",
  orientation: "portrait-primary",
  background_color: "#F6F7F6",
  theme_color: "#0F1F1A",
  icons: [
    { src: "/icon.png", sizes: "any", type: "image/png", purpose: "any maskable" },
  ],
  related_applications: [{ platform: "play", id: "ao.aboleia.app" }],
};

await fs.writeFile(path.join(dist, "manifest.webmanifest"), `${JSON.stringify(manifest, null, 2)}\n`);

const serviceWorker = `const CACHE_NAME = "a-boleia-shell-v2";
const APP_SHELL = ["/", "/index.html", "/manifest.webmanifest", "/icon.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/") || url.pathname.startsWith("/uploads/")) return;

  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => caches.match("/index.html")));
    return;
  }

  event.respondWith(caches.match(request).then((cached) => cached || fetch(request).then((response) => {
    if (response.ok) {
      const copy = response.clone();
      void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
    }
    return response;
  })));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const requestedPath = event.notification.data && event.notification.data.url;
  const target = new URL(requestedPath === "/download/android" ? requestedPath : "/download/android", self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
    const appClient = clients.find((client) => new URL(client.url).origin === self.location.origin);
    if (appClient) return appClient.navigate(target).then((client) => client && client.focus());
    return self.clients.openWindow(target);
  }));
});
`;

await fs.writeFile(path.join(dist, "sw.js"), serviceWorker);

const htmlPath = path.join(dist, "index.html");
let html = await fs.readFile(htmlPath, "utf8");
html = html.replace('<html lang="en">', '<html lang="pt-AO">');
html = html.replace(
  'content="width=device-width, initial-scale=1, shrink-to-fit=no"',
  'content="width=device-width, initial-scale=1, viewport-fit=cover"',
);
html = html.replace(
  "<title>A Boleia</title>",
  `<title>A Boleia</title>
    <meta name="theme-color" content="#0F1F1A" />
    <meta name="description" content="Partilha boleias com segurança em Angola." />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-title" content="A Boleia" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <link rel="manifest" href="/manifest.webmanifest" />
    <link rel="apple-touch-icon" href="/icon.png" />`,
);
html = html.replace(
  "</style>",
  `
      /* Keep the app clear of the iPhone notch and home indicator in standalone mode. */
      #root {
        box-sizing: border-box;
        padding-top: env(safe-area-inset-top, 0px);
        padding-bottom: env(safe-area-inset-bottom, 0px);
        background: #F6F7F6;
      }
      body { overscroll-behavior: none; }
    </style>`,
);
html = html.replace(
  "</body>",
  `  <script>
    if ("serviceWorker" in navigator) {
      window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
    }
  </script>
</body>`,
);
await fs.writeFile(htmlPath, html);

console.log("Web install metadata and offline app shell prepared in dist/.");
