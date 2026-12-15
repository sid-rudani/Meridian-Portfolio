import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { Prisma } from "@prisma/client";

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(message: string, statusCode = 400, code = "BAD_REQUEST", details?: unknown) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Authentication required") {
    super(message, 401, "UNAUTHORIZED");
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "You do not have permission to perform this action") {
    super(message, 403, "FORBIDDEN");
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Resource not found") {
    super(message, 404, "NOT_FOUND");
  }
}

export class ValidationError extends AppError {
  constructor(message = "Validation failed", details?: unknown) {
    super(message, 400, "VALIDATION_ERROR", details);
  }
}

export class ConflictError extends AppError {
  constructor(message = "Conflict or duplicate request") {
    super(message, 409, "CONFLICT");
  }
}

export class InsufficientFundsError extends AppError {
  constructor(message = "Insufficient wallet cash balance") {
    super(message, 422, "INSUFFICIENT_FUNDS");
  }
}

export class InsufficientHoldingsError extends AppError {
  constructor(message = "Insufficient stock quantity held") {
    super(message, 422, "INSUFFICIENT_HOLDINGS");
  }
}

export class RateLimitError extends AppError {
  constructor(message = "Too many attempts. Please try again later.") {
    super(message, 429, "RATE_LIMITED");
  }
}

export function handleApiError(error: unknown): NextResponse {
  if (error instanceof AppError) {
    return NextResponse.json(
      {
        error: {
          code: error.code,
          message: error.message,
          ...(error.details ? { details: error.details } : {}),
        },
      },
      { status: error.statusCode }
    );
  }

  if (error instanceof ZodError) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: error.errors.map((e) => `${e.path.join(".")}: ${e.message}`).join("; "),
          details: error.errors,
        },
      },
      { status: 400 }
    );
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      return NextResponse.json(
        {
          error: {
            code: "CONFLICT",
            message: "A record with this unique identifier or idempotency key already exists.",
          },
        },
        { status: 409 }
      );
    }
    if (error.code === "P2003") {
      return NextResponse.json(
        {
          error: {
            code: "INVALID_REFERENCE",
            message: "Referenced entity does not exist.",
          },
        },
        { status: 400 }
      );
    }
  }

  console.error("[API_ERROR]", error);
  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_SERVER_ERROR",
        message: "An unexpected internal error occurred.",
      },
    },
    { status: 500 }
  );
}
