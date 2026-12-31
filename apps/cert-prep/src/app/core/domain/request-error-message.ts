import type { Message } from './texts';

export type RequestErrorDetails = Readonly<Record<string, unknown>>;

/** The `code` of the API's error body, which stays the same in every language. */
export function requestErrorCode(error: unknown): string | null {
  const code = errorBody(error)['code'];
  return typeof code === 'string' ? code : null;
}

/** What a text needs beside the code, such as a limit. */
export function requestErrorDetails(error: unknown): RequestErrorDetails {
  return recordOf(errorBody(error)['details']);
}

function errorBody(error: unknown): RequestErrorDetails {
  return recordOf((error as { error?: unknown } | null)?.error);
}

function recordOf(value: unknown): RequestErrorDetails {
  return typeof value === 'object' && value !== null
    ? (value as RequestErrorDetails)
    : {};
}

/**
 * Pick the most specific user-facing text from an HTTP-style error: the API
 * body's message, then a plain-string body, then the error's own message.
 */
export function requestErrorMessage(error: unknown, fallback: string): string {
  const httpError = error as { error?: unknown; message?: unknown };
  if (hasMessage(httpError.error)) {
    return httpError.error.message;
  }

  if (typeof httpError.error === 'string' && httpError.error.length > 0) {
    return httpError.error;
  }

  if (typeof httpError.message === 'string' && httpError.message.length > 0) {
    return httpError.message;
  }

  return fallback;
}

function hasMessage(value: unknown): value is { message: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'message' in value &&
    typeof (value as { message?: unknown }).message === 'string'
  );
}

/** The message a thrown `Error` carries, else a text of the app. */
export function thrownErrorMessage(error: unknown, fallback: Message): Message {
  return error instanceof Error && error.message.trim().length > 0
    ? () => error.message
    : fallback;
}
