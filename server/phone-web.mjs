import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const webRoot = path.join(projectRoot, "dist");
const port = Number(process.env.PHONE_PORT || 8080);
const apiOrigin = new URL(process.env.API_ORIGIN || "http://127.0.0.1:4000");

const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json; charset=utf-8",
};

const server = http.createServer(async (request, response) => {
  let requestUrl;
  try {
    requestUrl = new URL(request.url, "http://localhost");
  } catch {
    response.writeHead(400);
    response.end("Pedido inválido.");
    return;
  }

  if (requestUrl.pathname === "/health" || requestUrl.pathname.startsWith("/api/") || requestUrl.pathname.startsWith("/uploads/")) {
    const headers = { ...request.headers, host: apiOrigin.host };
    delete headers.connection;
    const upstream = http.request(
      new URL(requestUrl.pathname + requestUrl.search, apiOrigin),
      { method: request.method, headers },
      (upstreamResponse) => {
        response.writeHead(upstreamResponse.statusCode || 502, upstreamResponse.headers);
        upstreamResponse.pipe(response);
      },
    );
    upstream.on("error", () => {
      if (!response.headersSent) response.writeHead(502, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ error: "A API local não está disponível." }));
    });
    request.pipe(upstream);
    return;
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD" });
    response.end();
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(requestUrl.pathname);
  } catch {
    response.writeHead(400);
    response.end("Pedido inválido.");
    return;
  }

  const relativePath = pathname.replace(/^[/\\]+/, "");
  let filePath = path.resolve(webRoot, relativePath || "index.html");
  if (filePath !== webRoot && !filePath.startsWith(`${webRoot}${path.sep}`)) {
    response.writeHead(403);
    response.end("Acesso negado.");
    return;
  }

  try {
    const stat = await fs.stat(filePath);
    if (stat.isDirectory()) filePath = path.join(filePath, "index.html");
  } catch {
    // Deep links in the exported app should load the app shell.
    if (path.extname(relativePath)) {
      response.writeHead(404);
      response.end("Ficheiro não encontrado.");
      return;
    }
    filePath = path.join(webRoot, "index.html");
  }

  try {
    const data = await fs.readFile(filePath);
    response.writeHead(200, {
      "Content-Type": contentTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream",
      "Content-Length": data.length,
      "Cache-Control": path.basename(filePath) === "index.html" ? "no-cache" : "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    });
    response.end(request.method === "HEAD" ? undefined : data);
  } catch {
    response.writeHead(404);
    response.end("Faz primeiro a exportação web da app.");
  }
});

server.listen(port, "0.0.0.0", () => {
  console.log(`App web disponível na rede local: http://<IP-do-PC>:${port}`);
  console.log(`Ficheiros servidos de: ${webRoot}`);
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
