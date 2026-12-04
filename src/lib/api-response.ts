import { NextResponse } from "next/server";

export interface ApiResponseSuccess<T> {
  success: true;
  message?: string;
  data: T;
}

export interface ApiResponseError {
  success: false;
  message: string;
  error: {
    code: string;
    field?: string | null;
    details?: unknown;
  };
}

export interface ApiResponsePaginated<T> {
  success: true;
  data: T;
  pagination: unknown;
}

export function appendVaryHeader(headers: Headers, token: string): void {
  const existing = headers.get("Vary");
  if (!existing) {
    headers.set("Vary", token);
    return;
  }
  const values = existing.split(",").map((part) => part.trim()).filter(Boolean);
  if (!values.some((value) => value.toLowerCase() === token.toLowerCase())) {
    headers.set("Vary", [...values, token].join(", "));
  }
}

export function applyProtectedApiHeaders<T extends NextResponse>(response: T): T {
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Pragma", "no-cache");
  appendVaryHeader(response.headers, "Authorization");
  if (response.status === 401 && !response.headers.has("WWW-Authenticate")) {
    response.headers.set("WWW-Authenticate", "Bearer");
  }
  return response;
}

export function successResponse<T>(
  data: T,
  message = "Thao tác thành công",
  statusCode = 200
): NextResponse<ApiResponseSuccess<T>> {
  return applyProtectedApiHeaders(
    NextResponse.json(
      {
        success: true,
        message,
        data,
      },
      { status: statusCode }
    )
  );
}

export function paginatedResponse<T>(
  data: T,
  pagination: unknown,
  statusCode = 200
): NextResponse<ApiResponsePaginated<T>> {
  return applyProtectedApiHeaders(
    NextResponse.json(
      {
        success: true,
        data,
        pagination,
      },
      { status: statusCode }
    )
  );
}

export function errorResponse(
  message: string,
  code = "INTERNAL_SERVER_ERROR",
  field: string | null = null,
  details: unknown = null,
  statusCode = 400
): NextResponse<ApiResponseError> {
  return applyProtectedApiHeaders(
    NextResponse.json(
      {
        success: false,
        message,
        error: {
          code,
          field,
          details,
        },
      },
      { status: statusCode }
    )
  );
}

