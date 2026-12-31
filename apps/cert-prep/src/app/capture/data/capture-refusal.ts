import { inject } from '@angular/core';
import { catchError, throwError, type MonoTypeOperatorFunction } from 'rxjs';
import { RequestErrorWording } from '../../core/data';
import { requestErrorCode } from '../../core/domain';

/**
 * Words the refusal of a file. The workbench shows the message of an `Error`
 * alone; a failure of the service stays as it is, since the workbench tries that
 * request once more.
 */
export function injectRefusalWording(): <T>() => MonoTypeOperatorFunction<T> {
  const wording = inject(RequestErrorWording);
  return () =>
    catchError((error: unknown) =>
      throwError(() =>
        isRefusal(error) ? new Error(wording.message(error, () => '')()) : error,
      ),
    );
}

function isRefusal(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  return (
    requestErrorCode(error) !== null &&
    typeof status === 'number' &&
    status < 500
  );
}
