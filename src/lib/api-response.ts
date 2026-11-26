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

export function successResponse<T>(
  data: T,
  message = "Thao tác thành công",
  statusCode = 200
): NextResponse<ApiResponseSuccess<T>> {
  return NextResponse.json(
    {
      success: true,
      message,
      data,
    },
    { status: statusCode }
  );
}

export function errorResponse(
  message: string,
  code = "INTERNAL_SERVER_ERROR",
  field: string | null = null,
  details: unknown = null,
  statusCode = 400
): NextResponse<ApiResponseError> {
  return NextResponse.json(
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
  );
}

