/**
 * Shared HTTP helpers: the error shape every route returns, request body
 * validation with zod, and list paging.
 *
 * Errors look like `{ "error": { "code", "message", "fields"? } }`.
 */

import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { z } from "zod";

export class ApiError extends Error {
  readonly status: ContentfulStatusCode;
  readonly code: string;
  readonly fields: Record<string, string> | undefined;

  constructor(
    status: ContentfulStatusCode,
    code: string,
    message: string,
    fields?: Record<string, string>,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }

  toJSON() {
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.fields && { fields: this.fields }),
      },
    };
  }
}

export const notFound = (what: string) =>
  new ApiError(404, "not_found", `${what} not found.`);

/** Turns zod issues into `{ field: message }`, one message per field. */
function fieldErrors(error: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const field = issue.path.join(".") || "body";
    fields[field] ??= issue.message;
  }
  return fields;
}

/** Validates `input` with `schema`, or throws a 422 with per-field messages. */
export function validate<T extends z.ZodType>(
  schema: T,
  input: unknown,
): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new ApiError(
      422,
      "validation_failed",
      "Some fields are invalid.",
      fieldErrors(result.error),
    );
  }
  return result.data;
}

/** Reads the JSON body (400 if it isn't JSON) and validates it (422). */
export async function readBody<T extends z.ZodType>(
  c: Context,
  schema: T,
): Promise<z.infer<T>> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw new ApiError(400, "invalid_json", "The request body must be JSON.");
  }
  return validate(schema, body);
}

/** `?search=&limit=&offset=`, shared by every list route. */
export const listQuerySchema = z.object({
  search: z.string().trim().optional(),
  // Out-of-range limits are clamped rather than rejected.
  limit: z.coerce
    .number()
    .int()
    .default(50)
    .transform((n) => Math.min(Math.max(n, 1), 200)),
  offset: z.coerce.number().int().min(0).default(0),
});

export type ListQuery = z.infer<typeof listQuerySchema>;

export interface ListResult<T> {
  data: T[];
  total: number;
  limit: number;
  offset: number;
}

/** `"%term%"` for SQL LIKE, with LIKE's wildcards escaped. */
export function likePattern(search: string): string {
  return `%${search.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}
