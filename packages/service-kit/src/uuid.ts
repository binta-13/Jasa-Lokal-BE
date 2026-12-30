export class ValidationError extends Error {
  readonly statusCode = 400;
  readonly code = "VALIDATION_ERROR";
  constructor(
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ValidationError";
  }
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

export function assertUuid(value: string, field = "id"): string {
  if (!isUuid(value)) {
    throw new ValidationError(`${field} harus berupa UUID yang valid`);
  }
  return value;
}
