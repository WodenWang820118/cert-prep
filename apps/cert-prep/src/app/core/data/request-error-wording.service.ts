import { Injectable } from '@angular/core';
import {
  CORE_TEXTS,
  injectTexts,
  requestErrorCode,
  requestErrorDetails,
  requestErrorMessage,
} from '../domain';

/** Words a failed request to the local service in the language on screen. */
@Injectable({ providedIn: 'root' })
export class RequestErrorWording {
  private readonly texts = injectTexts(CORE_TEXTS);

  /**
   * The text of the service's error code where this language has one, else that
   * the service could not be reached, else its own message, else `fallback`.
   */
  message(error: unknown, fallback: () => string): () => string {
    return () => {
      const { requestErrors, noConnection } = this.texts();
      const code = requestErrorCode(error);
      if (code !== null && code in requestErrors) {
        const text = requestErrors[code];
        return typeof text === 'string' ? text : text(requestErrorDetails(error));
      }
      return isWithoutAnswer(error)
        ? noConnection
        : requestErrorMessage(error, fallback());
    };
  }
}

function isWithoutAnswer(error: unknown): boolean {
  return (error as { status?: unknown } | null)?.status === 0;
}
