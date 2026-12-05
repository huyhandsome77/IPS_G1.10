import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

export async function GET(request: NextRequest) {
  const format = request.nextUrl.searchParams.get("format");
  const accept = request.headers.get("accept") || "";

  // Locate openapi.yaml in the docs/api directory relative to process.cwd()
  const yamlPath = path.join(process.cwd(), "docs", "api", "openapi.yaml");
  let yamlContent = "";
  try {
    yamlContent = fs.readFileSync(yamlPath, "utf-8");
  } catch (err) {
    console.error("Failed to read openapi.yaml:", err);
    return NextResponse.json(
      { error: "OpenAPI specification file not found." },
      { status: 500 }
    );
  }

  // The same fingerprint identifies the YAML used by this HTML response.
  // A changed specification gets a new Swagger fetch URL; neither variant is cached.
  const specHash = createHash("sha256").update(yamlContent).digest("hex");
  const headers = {
    "Cache-Control": "no-store, max-age=0",
    "Vary": "Accept",
    "X-OpenAPI-SHA256": specHash,
    "X-Content-Type-Options": "nosniff",
  };

  // Return raw YAML if requested explicitly via query param or Accept header
  if (
    format === "yaml" ||
    format === "yml" ||
    accept.includes("text/yaml") ||
    accept.includes("application/yaml")
  ) {
    return new NextResponse(yamlContent, {
      status: 200,
      headers: {
        ...headers,
        "Content-Type": "text/yaml; charset=utf-8",
      },
    });
  }

  // Return Google Cloud / Google Developers themed API Documentation
  const uiHash = createHash("sha256")
    .update(fs.readFileSync(path.join(process.cwd(), "public", "api-docs.js")))
    .update(fs.readFileSync(path.join(process.cwd(), "public", "api-docs.css")))
    .digest("hex").slice(0, 16);
  // SHA-384 SRI hashes independently verified against unpkg.com and cdn.jsdelivr.net for swagger-ui-dist@5.11.0.
  const swaggerCssSri = "sha384-+yyzNgM3K92sROwsXxYCxaiLWxWJ0G+v/9A+qIZ2rgefKgkdcmJI+L601cqPD/Ut";
  const swaggerBundleSri = "sha384-qn5tagrAjZi8cSmvZ+k3zk4+eDEEUcP9myuR2J6V+/H6rne++v6ChO7EeHAEzqxQ";
  const swaggerPresetSri = "sha384-SiLF+uYBf9lVQW98s/XUYP14enXJN31bn0zu3BS1WFqr5hvnMF+w132WkE/v0uJw";
  const csp = [
    "default-src 'self'",
    "script-src 'self' https://unpkg.com",
    "style-src 'self' 'unsafe-inline' https://unpkg.com https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: https:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'",
  ].join("; ");
  const html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>IPS_G1.10 — API Reference</title>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Roboto:wght@400;500;600;700&amp;family=Roboto+Mono:wght@400;500&amp;display=swap" referrerpolicy="no-referrer" />
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5.11.0/swagger-ui.css" integrity="${swaggerCssSri}" crossorigin="anonymous" referrerpolicy="no-referrer" />
  <link rel="stylesheet" href="/api-docs.css?v=${uiHash}" />
</head>
<body>
  <header class="gc-header">
    <div class="gc-header-left">
      <button type="button" id="docs-nav-toggle" class="gc-btn" aria-controls="docs-sidebar" aria-expanded="false" aria-label="Mở danh mục API">Menu</button>
      <a class="gc-cloud-logo" href="/api/docs">IPS_G1.10</a>
      <span class="gc-doc-title">API Reference</span>
    </div>
    <div class="gc-header-right">
      <button type="button" id="copy-base-url" class="gc-btn">Copy Base URL</button>
      <a class="gc-btn" href="/api/docs?format=yaml" download="openapi.yaml">OpenAPI</a>
    </div>
  </header>
  <div class="gc-layout">
    <aside class="gc-sidebar" id="docs-sidebar" aria-label="Danh mục API">
      <label class="docs-search-label" for="docs-search">Tìm API</label>
      <input id="docs-search" type="search" placeholder="Tên, method hoặc path…" autocomplete="off" />
      <nav id="docs-nav" aria-label="Module và endpoint">Đang tải danh mục…</nav>
    </aside>
    <main class="gc-main">
      <div class="gc-page-header">
        <h1>API Reference</h1>
        <p class="gc-lead">Chọn endpoint để xem request, response và lỗi nghiệp vụ. Các ví dụ sử dụng dữ liệu minh họa.</p>
      </div>
      <details id="docs-workflow" class="docs-workflow"><summary>Quy trình tích hợp</summary></details>
      <p id="docs-status" role="status" aria-live="polite"></p>
      <div id="swagger-ui" data-spec-url="/api/docs?format=yaml&amp;v=${specHash}"></div>
      <noscript>Bật JavaScript để xem API Docs hoặc tải file OpenAPI ở đầu trang.</noscript>
    </main>
  </div>
  <div id="gc-toast" role="status" aria-live="polite"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5.11.0/swagger-ui-bundle.js" integrity="${swaggerBundleSri}" crossorigin="anonymous" referrerpolicy="no-referrer"></script>
  <script src="https://unpkg.com/swagger-ui-dist@5.11.0/swagger-ui-standalone-preset.js" integrity="${swaggerPresetSri}" crossorigin="anonymous" referrerpolicy="no-referrer"></script>
  <script src="/api-docs.js?v=${uiHash}"></script>
</body>
</html>`;

  return new NextResponse(html, {
    status: 200,
    headers: {
      ...headers,
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": csp,
      "Referrer-Policy": "no-referrer",
      "X-Frame-Options": "DENY",
    },
  });
}