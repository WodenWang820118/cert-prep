import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { CURRENT_LANGUAGE } from '../domain';
import { RequestErrorWording } from './request-error-wording.service';

describe('RequestErrorWording', () => {
  const conflict = {
    status: 409,
    error: {
      code: 'active_session_exists',
      message: 'An active practice session already exists for this project.',
    },
  };

  it('keeps the English message of the service', () => {
    const message = TestBed.inject(RequestErrorWording).message(
      conflict,
      () => 'fallback',
    );

    expect(message()).toBe(conflict.error.message);
  });

  it('words a known code in the language on screen, also after a switch', () => {
    const message = TestBed.inject(RequestErrorWording).message(
      conflict,
      () => 'fallback',
    );

    TestBed.inject(CURRENT_LANGUAGE).set('zh-Hant');

    expect(message()).toBe('這個專案已經有一次進行中的練習。');
  });

  it('keeps a message whose code has no text of its own', () => {
    TestBed.inject(CURRENT_LANGUAGE).set('zh-Hant');
    const wording = TestBed.inject(RequestErrorWording);

    expect(
      wording.message(
        {
          status: 422,
          error: { code: 'validation_error', message: 'Name is too long.' },
        },
        () => 'fallback',
      )(),
    ).toBe('Name is too long.');
    expect(wording.message({}, () => 'fallback')()).toBe('fallback');
  });

  it('replaces the browser words of a request without an answer', () => {
    const wording = TestBed.inject(RequestErrorWording);
    const message = wording.message(
      new HttpErrorResponse({
        status: 0,
        error: new TypeError('Failed to fetch'),
      }),
      () => 'fallback',
    );

    expect(message()).toBe('The local service could not be reached.');
    TestBed.inject(CURRENT_LANGUAGE).set('zh-Hant');
    expect(message()).toBe('無法連線到本機服務。');
  });
});
