import type { FastifyError, FastifyReply, FastifyRequest } from "fastify";
import { ZodError } from "zod";
import { ERROR_CODES, type ApiErrorResponse, type ApiSuccessResponse } from "@edu/types";
import { AppError } from "./errors.js";

export function ok<T>(
  data: T,
  meta?: ApiSuccessResponse<T>["meta"],
): ApiSuccessResponse<T> {
  return meta ? { success: true, data, meta } : { success: true, data };
}

export function errorHandler(
  error: FastifyError | Error,
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const requestId = request.id;

  if (error instanceof AppError) {
    const body: ApiErrorResponse = {
      success: false,
      error: {
        code: error.code,
        message: error.message,
        details: error.details,
        requestId,
      },
    };
    return reply.status(error.statusCode).send(body);
  }

  if (error instanceof ZodError) {
    const body: ApiErrorResponse = {
      success: false,
      error: {
        code: ERROR_CODES.VALIDATION_ERROR,
        message: "Request validation failed",
        details: error.flatten(),
        requestId,
      },
    };
    return reply.status(400).send(body);
  }

  if ("statusCode" in error && typeof error.statusCode === "number" && error.statusCode < 500) {
    const body: ApiErrorResponse = {
      success: false,
      error: {
        code: ERROR_CODES.VALIDATION_ERROR,
        message: error.message,
        requestId,
      },
    };
    return reply.status(error.statusCode).send(body);
  }

  request.log.error({ err: error }, "Unhandled server error");
  const body: ApiErrorResponse = {
    success: false,
    error: {
      code: ERROR_CODES.INTERNAL_ERROR,
      message: "An unexpected internal error occurred",
      requestId,
    },
  };
  return reply.status(500).send(body);
}
