import type { z } from "zod";

export class HttpValidationError extends Error {
  constructor(
    message: string,
    public readonly details: unknown
  ) {
    super(message);
    this.name = "HttpValidationError";
  }
}

export function validateSchema<T extends z.ZodTypeAny>(
  schema: T,
  data: unknown,
  message = "Validation failed"
): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new HttpValidationError(message, result.error.flatten());
  }

  return result.data;
}
