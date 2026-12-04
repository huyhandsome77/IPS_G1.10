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
  const html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Asset Management API &bull; REST Reference &bull; Google Cloud Style</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Google+Sans:wght@400;500;700&family=Roboto:wght@400;500;700&family=Roboto+Mono:wght@400;500&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5.11.0/swagger-ui.css" />
  <style>
    :root {
      --gc-blue: #1a73e8;
      --gc-blue-hover: #1557b0;
      --gc-blue-bg: #e8f0fe;
      --gc-green: #137333;
      --gc-green-bg: #e6f4ea;
      --gc-amber: #b06000;
      --gc-amber-bg: #fef7e0;
      --gc-red: #c5221f;
      --gc-red-bg: #fce8e6;
      --gc-gray-50: #f8f9fa;
      --gc-gray-100: #f1f3f4;
      --gc-gray-200: #e8eaed;
      --gc-gray-300: #dadce0;
      --gc-gray-500: #9aa0a6;
      --gc-gray-700: #5f6368;
      --gc-gray-900: #202124;
      --gc-sidebar-width: 280px;
    }

    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }

    body {
      background-color: #ffffff;
      color: var(--gc-gray-900);
      font-family: 'Roboto', -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif;
      font-size: 14px;
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
    }

    /* Google Cloud Header */
    .gc-header {
      position: sticky;
      top: 0;
      z-index: 1000;
      height: 56px;
      background: #ffffff;
      border-bottom: 1px solid var(--gc-gray-300);
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 24px;
    }

    .gc-header-left {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .gc-cloud-logo {
      display: flex;
      align-items: center;
      gap: 8px;
      text-decoration: none;
      color: var(--gc-gray-900);
      font-family: 'Google Sans', 'Roboto', sans-serif;
      font-weight: 500;
      font-size: 18px;
    }

    .gc-cloud-icon {
      width: 24px;
      height: 24px;
      display: inline-block;
    }

    .gc-divider {
      width: 1px;
      height: 20px;
      background: var(--gc-gray-300);
    }

    .gc-doc-title {
      font-family: 'Google Sans', sans-serif;
      font-size: 14px;
      font-weight: 500;
      color: var(--gc-gray-700);
    }

    .gc-badge-version {
      background: var(--gc-gray-100);
      color: var(--gc-gray-700);
      border: 1px solid var(--gc-gray-300);
      font-size: 11px;
      font-weight: 500;
      padding: 2px 6px;
      border-radius: 4px;
      font-family: 'Roboto Mono', monospace;
    }

    .gc-header-right {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .gc-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 34px;
      padding: 0 14px;
      border-radius: 4px;
      font-size: 13px;
      font-weight: 500;
      font-family: 'Google Sans', 'Roboto', sans-serif;
      cursor: pointer;
      text-decoration: none;
      transition: background-color 0.15s, border-color 0.15s;
    }

    .gc-btn-secondary {
      background: #ffffff;
      color: var(--gc-blue);
      border: 1px solid var(--gc-gray-300);
    }

    .gc-btn-secondary:hover {
      background: var(--gc-blue-bg);
      border-color: #bad0f7;
    }

    .gc-btn-primary {
      background: var(--gc-blue);
      color: #ffffff;
      border: 1px solid transparent;
    }

    .gc-btn-primary:hover {
      background: var(--gc-blue-hover);
    }

    /* Layout: Sidebar + Main Content */
    .gc-layout {
      display: flex;
      min-height: calc(100vh - 56px);
    }

    /* Left Sidebar */
    .gc-sidebar {
      width: var(--gc-sidebar-width);
      min-width: var(--gc-sidebar-width);
      border-right: 1px solid var(--gc-gray-300);
      background: #ffffff;
      padding: 20px 0;
      position: sticky;
      top: 56px;
      height: calc(100vh - 56px);
      overflow-y: auto;
    }

    .gc-sidebar-section {
      margin-bottom: 24px;
    }

    .gc-sidebar-title {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--gc-gray-700);
      padding: 0 20px;
      margin-bottom: 8px;
    }

    .gc-sidebar-link {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 7px 20px;
      color: var(--gc-gray-900);
      text-decoration: none;
      font-size: 13px;
      border-left: 3px solid transparent;
      transition: all 0.1s ease;
    }

    .gc-sidebar-link:hover {
      background: var(--gc-gray-50);
      color: var(--gc-blue);
    }

    .gc-sidebar-link.active {
      background: var(--gc-blue-bg);
      color: var(--gc-blue);
      border-left-color: var(--gc-blue);
      font-weight: 500;
    }

    .gc-method-pill {
      font-family: 'Roboto Mono', monospace;
      font-size: 10px;
      font-weight: 700;
      padding: 1px 4px;
      border-radius: 3px;
    }

    .gc-pill-post {
      background: var(--gc-green-bg);
      color: var(--gc-green);
    }

    .gc-pill-get {
      background: var(--gc-blue-bg);
      color: var(--gc-blue);
    }

    .gc-pill-patch {
      background: #fef7e0;
      color: #b06000;
    }

    .gc-pill-delete {
      background: #fce8e6;
      color: #c5221f;
    }

    /* Main Content Area */
    .gc-main {
      flex: 1;
      padding: 32px 48px;
      max-width: 1100px;
    }

    .gc-page-header {
      margin-bottom: 28px;
      border-bottom: 1px solid var(--gc-gray-200);
      padding-bottom: 20px;
    }

    .gc-breadcrumb {
      font-size: 12px;
      color: var(--gc-gray-700);
      margin-bottom: 8px;
    }

    .gc-h1 {
      font-family: 'Google Sans', sans-serif;
      font-size: 28px;
      font-weight: 400;
      color: var(--gc-gray-900);
      margin-bottom: 8px;
    }

    .gc-lead {
      color: var(--gc-gray-700);
      font-size: 14px;
      line-height: 1.6;
    }

    /* Reference Card Callouts */
    .gc-card {
      background: #ffffff;
      border: 1px solid var(--gc-gray-300);
      border-radius: 8px;
      padding: 18px 20px;
      margin-bottom: 28px;
    }

    .gc-card-title {
      font-family: 'Google Sans', sans-serif;
      font-size: 15px;
      font-weight: 500;
      color: var(--gc-gray-900);
      margin-bottom: 12px;
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .gc-code-inline {
      font-family: 'Roboto Mono', monospace;
      font-size: 12.5px;
      background: var(--gc-gray-100);
      color: var(--gc-gray-900);
      padding: 2px 6px;
      border-radius: 4px;
      border: 1px solid var(--gc-gray-300);
    }

    .gc-grid-2 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 16px;
    }

    @media (max-width: 800px) {
      .gc-grid-2 { grid-template-columns: 1fr; }
      .gc-sidebar { display: none; }
      .gc-main { padding: 20px; }
    }

    .gc-info-box {
      background: var(--gc-gray-50);
      border: 1px solid var(--gc-gray-200);
      border-radius: 6px;
      padding: 12px 14px;
      font-size: 13px;
    }

    .gc-info-box-title {
      font-weight: 500;
      color: var(--gc-gray-900);
      margin-bottom: 6px;
    }

    /* Swagger UI Overrides into Google Cloud Style */
    .swagger-ui {
      font-family: 'Roboto', sans-serif !important;
      color: var(--gc-gray-900) !important;
    }

    .swagger-ui .topbar {
      display: none !important;
    }

    .swagger-ui .info {
      margin: 10px 0 24px 0 !important;
    }

    .swagger-ui .info .title {
      display: none !important;
    }

    .swagger-ui .wrapper {
      padding: 0 !important;
      max-width: 100% !important;
    }

    .swagger-ui .opblock-tag-section {
      margin-bottom: 24px;
    }

    .swagger-ui .opblock-tag {
      font-family: 'Google Sans', sans-serif !important;
      font-size: 18px !important;
      font-weight: 500 !important;
      color: var(--gc-gray-900) !important;
      border-bottom: 1px solid var(--gc-gray-300) !important;
      padding: 10px 0 !important;
    }

    .swagger-ui .opblock {
      background: #ffffff !important;
      border: 1px solid var(--gc-gray-300) !important;
      border-radius: 8px !important;
      box-shadow: none !important;
      margin-bottom: 12px !important;
      transition: border-color 0.15s ease;
    }

    .swagger-ui .opblock:hover {
      border-color: var(--gc-gray-500) !important;
    }

    .swagger-ui .opblock .opblock-summary {
      padding: 10px 16px !important;
    }

    .swagger-ui .opblock .opblock-summary-method {
      font-family: 'Roboto Mono', monospace !important;
      font-size: 12px !important;
      font-weight: 700 !important;
      padding: 4px 10px !important;
      border-radius: 4px !important;
      min-width: 64px !important;
      text-align: center !important;
      box-shadow: none !important;
    }

    .swagger-ui .opblock.opblock-post {
      border-left: 4px solid var(--gc-green) !important;
    }

    .swagger-ui .opblock.opblock-post .opblock-summary-method {
      background: var(--gc-green-bg) !important;
      color: var(--gc-green) !important;
      border: 1px solid #b7e1cd !important;
    }

    .swagger-ui .opblock.opblock-get {
      border-left: 4px solid var(--gc-blue) !important;
    }

    .swagger-ui .opblock.opblock-get .opblock-summary-method {
      background: var(--gc-blue-bg) !important;
      color: var(--gc-blue) !important;
      border: 1px solid #bad0f7 !important;
    }

    .swagger-ui .opblock .opblock-summary-path {
      font-family: 'Roboto Mono', monospace !important;
      font-size: 13.5px !important;
      font-weight: 500 !important;
      color: var(--gc-gray-900) !important;
    }

    .swagger-ui .opblock .opblock-summary-description {
      font-size: 13px !important;
      color: var(--gc-gray-700) !important;
    }

    .swagger-ui .opblock-body {
      background: #ffffff !important;
      border-top: 1px solid var(--gc-gray-200) !important;
      padding: 16px 20px !important;
    }

    .swagger-ui .btn.try-out__btn {
      font-family: 'Google Sans', sans-serif !important;
      font-size: 12px !important;
      font-weight: 500 !important;
      color: var(--gc-blue) !important;
      border: 1px solid var(--gc-gray-300) !important;
      background: #ffffff !important;
      border-radius: 4px !important;
      padding: 5px 14px !important;
    }

    .swagger-ui .btn.try-out__btn:hover {
      background: var(--gc-blue-bg) !important;
    }

    .swagger-ui .btn.execute {
      font-family: 'Google Sans', sans-serif !important;
      font-size: 13px !important;
      font-weight: 500 !important;
      background-color: var(--gc-blue) !important;
      border-color: var(--gc-blue) !important;
      color: #ffffff !important;
      border-radius: 4px !important;
      padding: 8px 32px !important;
      box-shadow: none !important;
    }

    .swagger-ui .btn.execute:hover {
      background-color: var(--gc-blue-hover) !important;
    }

    .swagger-ui table.parameters {
      font-size: 13px !important;
    }

    .swagger-ui table.parameters thead tr th {
      font-family: 'Google Sans', sans-serif !important;
      font-weight: 500 !important;
      color: var(--gc-gray-700) !important;
      border-bottom: 1px solid var(--gc-gray-300) !important;
    }

    .swagger-ui table.parameters tbody tr td {
      border-bottom: 1px solid var(--gc-gray-200) !important;
    }

    .swagger-ui input[type="text"] {
      border: 1px solid var(--gc-gray-300) !important;
      border-radius: 4px !important;
      padding: 6px 10px !important;
      font-family: 'Roboto Mono', monospace !important;
      font-size: 12.5px !important;
    }

    .swagger-ui input[type="text"]:focus {
      border-color: var(--gc-blue) !important;
      outline: 1px solid var(--gc-blue) !important;
    }

    .swagger-ui .responses-inner h4,
    .swagger-ui .responses-inner h5 {
      font-family: 'Google Sans', sans-serif !important;
      font-weight: 500 !important;
      color: var(--gc-gray-900) !important;
    }

    .swagger-ui .response-col_status {
      font-family: 'Roboto Mono', monospace !important;
      font-weight: 500 !important;
    }

    .swagger-ui highlight-code pre {
      background: var(--gc-gray-50) !important;
      border: 1px solid var(--gc-gray-200) !important;
      border-radius: 6px !important;
      font-family: 'Roboto Mono', monospace !important;
      font-size: 12.5px !important;
    }

    /* Toast */
    #gc-toast {
      visibility: hidden;
      min-width: 200px;
      background: var(--gc-gray-900);
      color: #ffffff;
      text-align: center;
      border-radius: 4px;
      padding: 10px 16px;
      position: fixed;
      z-index: 2000;
      bottom: 24px;
      right: 24px;
      font-size: 13px;
      box-shadow: 0 4px 6px rgba(0,0,0,0.15);
      opacity: 0;
      transition: opacity 0.2s, visibility 0.2s;
    }

    #gc-toast.show {
      visibility: visible;
      opacity: 1;
    }
  </style>
</head>
<body>

  <!-- Google Cloud Top Navigation Bar -->
  <header class="gc-header">
    <div class="gc-header-left">
      <a href="#" class="gc-cloud-logo">
        <svg class="gc-cloud-icon" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M19.35 10.04C18.67 6.59 15.64 4 12 4C9.11 4 6.6 5.64 5.35 8.04C2.34 8.36 0 10.91 0 14C0 17.31 2.69 20 6 20H19C21.76 20 24 17.76 24 15C24 12.36 21.95 10.22 19.35 10.04Z" fill="#4285F4"/>
        </svg>
        <span>Google Cloud</span>
      </a>
      <span class="gc-divider"></span>
      <span class="gc-doc-title">Asset Management API</span>
      <span class="gc-badge-version">v1 · Sprint 2 &amp; 3</span>
    </div>
    <div class="gc-header-right">
      <button class="gc-btn gc-btn-secondary" onclick="copyBaseUrl()">
        <span>Sao chép Base URL</span>
      </button>
      <a class="gc-btn gc-btn-primary" href="/api/docs?format=yaml" target="_blank" download="openapi.yaml">
        <span>Tải OpenAPI Spec (.yaml)</span>
      </a>
    </div>
  </header>

  <div class="gc-layout">
    <!-- Left Navigation Sidebar -->
    <aside class="gc-sidebar">
      <div class="gc-sidebar-section">
        <div class="gc-sidebar-title">Bắt đầu</div>
        <a href="#quickstart" class="gc-sidebar-link active">Khởi chạy & Môi trường</a>
        <a href="#authentication" class="gc-sidebar-link">Xác thực API (Auth)</a>
      </div>

      <div class="gc-sidebar-section">
        <div class="gc-sidebar-title">Resource: Assets</div>
        <a href="#operations-Assets-createAsset" class="gc-sidebar-link">
          <span class="gc-method-pill gc-pill-post">POST</span>
          <span>assets.create</span>
        </a>
        <a href="#operations-Assets-getAssets" class="gc-sidebar-link">
          <span class="gc-method-pill gc-pill-get">GET</span>
          <span>assets.list</span>
        </a>
        <a href="#operations-Assets-getAssetById" class="gc-sidebar-link">
          <span class="gc-method-pill gc-pill-get">GET</span>
          <span>assets.get</span>
        </a>
        <a href="#operations-Assets-getAssets" class="gc-sidebar-link">
          <span class="gc-method-pill gc-pill-get">GET</span>
          <span>assets.lookupByCode</span>
        </a>
        <a href="#operations-Assets-updateAsset" class="gc-sidebar-link">
          <span class="gc-method-pill gc-pill-patch">PATCH</span>
          <span>assets.update</span>
        </a>
        <a href="#operations-Assets-deleteAsset" class="gc-sidebar-link">
          <span class="gc-method-pill gc-pill-delete">DELETE</span>
          <span>assets.delete</span>
        </a>
      </div>

      <div class="gc-sidebar-section">
        <div class="gc-sidebar-title">Resource: Categories</div>
        <a href="#operations-Categories-getCategories" class="gc-sidebar-link">
          <span class="gc-method-pill gc-pill-get">GET</span>
          <span>categories.list</span>
        </a>
        <a href="#operations-Categories-getCategoryById" class="gc-sidebar-link">
          <span class="gc-method-pill gc-pill-get">GET</span>
          <span>categories.get</span>
        </a>
        <a href="#operations-Categories-createCategory" class="gc-sidebar-link">
          <span class="gc-method-pill gc-pill-post">POST</span>
          <span>categories.create</span>
        </a>
      </div>

      <div class="gc-sidebar-section">
        <div class="gc-sidebar-title">Resource: Models</div>
        <a href="#operations-Models-getModels" class="gc-sidebar-link">
          <span class="gc-method-pill gc-pill-get">GET</span>
          <span>models.list</span>
        </a>
        <a href="#operations-Models-getModelById" class="gc-sidebar-link">
          <span class="gc-method-pill gc-pill-get">GET</span>
          <span>models.get</span>
        </a>
        <a href="#operations-Models-createModel" class="gc-sidebar-link">
          <span class="gc-method-pill gc-pill-post">POST</span>
          <span>models.create</span>
        </a>
      </div>

      <div class="gc-sidebar-section" data-sprint3-group="Asset Allocations">
        <div class="gc-sidebar-title">Asset Allocations — Phân bổ tài sản</div>
        <a href="#/Asset%20Allocations/listEligibleAllocationAssets" class="gc-sidebar-link" title="GET /api/assets/eligible-for-allocation"><span class="gc-method-pill gc-pill-get">GET</span><span>Tài sản đủ điều kiện</span></a>
        <a href="#/Asset%20Allocations/createAssetAllocation" class="gc-sidebar-link" title="POST /api/allocations"><span class="gc-method-pill gc-pill-post">POST</span><span>Tạo phân bổ</span></a>
        <a href="#/Asset%20Allocations/listAssetAllocations" class="gc-sidebar-link" title="GET /api/allocations"><span class="gc-method-pill gc-pill-get">GET</span><span>Danh sách phân bổ</span></a>
        <a href="#/Asset%20Allocations/getAssetAllocation" class="gc-sidebar-link" title="GET /api/allocations/{id}"><span class="gc-method-pill gc-pill-get">GET</span><span>Chi tiết phân bổ</span></a>
        <a href="#/Asset%20Allocations/updateAssetAllocationDraft" class="gc-sidebar-link" title="PATCH /api/allocations/{id}"><span class="gc-method-pill gc-pill-patch">PATCH</span><span>Cập nhật bản nháp</span></a>
      </div>
      <div class="gc-sidebar-section" data-sprint3-group="Asset Handovers">
        <div class="gc-sidebar-title">Asset Handovers — Bàn giao tài sản</div>
        <a href="#/Asset%20Handovers/submitAssetHandover" class="gc-sidebar-link" title="POST /api/handovers"><span class="gc-method-pill gc-pill-post">POST</span><span>Gửi phiếu bàn giao</span></a>
        <a href="#/Asset%20Handovers/listAssetHandovers" class="gc-sidebar-link" title="GET /api/handovers"><span class="gc-method-pill gc-pill-get">GET</span><span>Danh sách bàn giao</span></a>
        <a href="#/Asset%20Handovers/getAssetHandover" class="gc-sidebar-link" title="GET /api/handovers/{id}"><span class="gc-method-pill gc-pill-get">GET</span><span>Chi tiết bàn giao</span></a>
      </div>
      <div class="gc-sidebar-section" data-sprint3-group="Receipt Confirmation">
        <div class="gc-sidebar-title">Receipt Confirmation — Xác nhận tiếp nhận</div>
        <a href="#/Receipt%20Confirmation/confirmAssetHandoverReceipt" class="gc-sidebar-link" title="POST /api/handovers/{id}/receipt"><span class="gc-method-pill gc-pill-post">POST</span><span>Tiếp nhận hoặc từ chối</span></a>
      </div>
      <div class="gc-sidebar-section" data-sprint3-group="Allocation History">
        <div class="gc-sidebar-title">Allocation History — Lịch sử phân bổ</div>
        <a href="#/Allocation%20History/getAssetAllocationHistory" class="gc-sidebar-link" title="GET /api/assets/{assetCode}/allocation-history"><span class="gc-method-pill gc-pill-get">GET</span><span>Lịch sử theo mã tài sản</span></a>
      </div>

      <div class="gc-sidebar-section">
        <div class="gc-sidebar-title">Tài liệu tham khảo</div>
        <a href="/api/docs?format=yaml" target="_blank" class="gc-sidebar-link">OpenAPI 3.1 Specification</a>
      </div>
    </aside>

    <!-- Main Content -->
    <main class="gc-main">
      <div class="gc-page-header">
        <div class="gc-breadcrumb">API &amp; Reference &rsaquo; Asset Management API &rsaquo; Sprint 2 &amp; 3</div>
        <h1 class="gc-h1">Asset Management API Reference</h1>
        <p class="gc-lead">
          Tài liệu hồ sơ tài sản, danh mục và mẫu thiết bị Sprint 2; phân bổ, bàn giao, xác nhận tiếp nhận và lịch sử Sprint 3. GET assets giữ Mode A array/single và Mode B tìm kiếm kết hợp có phân trang.
        </p>
      </div>

      <!-- Quickstart Developer Card -->
      <section id="quickstart" class="gc-card">
        <h2 class="gc-card-title">Hướng dẫn Khởi chạy Máy chủ &amp; Môi trường</h2>
        <div class="gc-grid-2">
          <div class="gc-info-box">
            <div class="gc-info-box-title">Khởi động Backend Development</div>
            <p style="margin-bottom: 6px; color: var(--gc-gray-700);">Di chuyển vào thư mục dự án và chạy Next.js App Router:</p>
            <div style="background: var(--gc-gray-100); padding: 6px 10px; border-radius: 4px; font-family: 'Roboto Mono', monospace; font-size: 12px; margin-bottom: 8px;">
              npm run dev
            </div>
            <p style="font-size: 12px; color: var(--gc-gray-700);">
              Base URL mặc định: <code class="gc-code-inline">http://localhost:3000</code>
            </p>
          </div>
          <div class="gc-info-box" id="authentication">
            <div class="gc-info-box-title">Supabase Bearer — Phụ thuộc shared security</div>
            <p>Dùng Authorize với Supabase access token. Asset GET và API-01–10 yêu cầu authentication, permission và data scope. Thiếu cấu hình hoặc nguồn quyền sẽ fail closed; tài liệu không xác nhận production-ready.</p>
            <p>Legacy profile writers giữ deny guard; x-user-id không phải identity runtime. API-11 hủy phiếu vẫn disabled và không xuất hiện như operation đang hoạt động. Không thử write trên database dùng chung.</p>
          </div>
        </div>
      </section>

      <!-- Swagger UI Mount Point -->
      <div id="swagger-ui"></div>
    </main>
  </div>

  <div id="gc-toast">Đã sao chép Base URL vào clipboard</div>

  <script src="https://unpkg.com/swagger-ui-dist@5.11.0/swagger-ui-bundle.js" crossorigin></script>
  <script src="https://unpkg.com/swagger-ui-dist@5.11.0/swagger-ui-standalone-preset.js" crossorigin></script>
  <script>
    function copyBaseUrl() {
      const url = window.location.origin;
      navigator.clipboard.writeText(url).then(() => {
        const toast = document.getElementById("gc-toast");
        toast.className = "show";
        setTimeout(() => { toast.className = toast.className.replace("show", ""); }, 2200);
      });
    }

    window.onload = function() {
      window.ui = SwaggerUIBundle({
        url: "/api/docs?format=yaml&v=${specHash}",
        dom_id: '#swagger-ui',
        deepLinking: true,
        filter: true,
        presets: [
          SwaggerUIBundle.presets.apis,
          SwaggerUIStandalonePreset
        ],
        plugins: [
          SwaggerUIBundle.plugins.DownloadUrl
        ],
        layout: "StandaloneLayout",
        defaultModelsExpandDepth: 1,
        defaultModelExpandDepth: 1,
        docExpansion: "list",
        displayRequestDuration: true,
        persistAuthorization: false,
        requestSnippetsEnabled: true
      });
    };
  </script>
</body>
</html>`;

  return new NextResponse(html, {
    status: 200,
    headers: {
      ...headers,
      "Content-Type": "text/html; charset=utf-8",
    },
  });
}
