import { Injectable, signal } from '@angular/core';

const STORAGE_KEY = 'certPrepRemovedChoices';

/** The choices taken away in one practice, by question. */
interface RemovedInSession {
  readonly sessionId: string;
  readonly choices: Readonly<Record<string, string>>;
}

/** A project has one practice at a time, so the next one replaces the last. */
type RemovedByProject = Readonly<Record<string, RemovedInSession>>;

interface SessionKey {
  readonly id: string;
  readonly project_id: string;
}

/**
 * Which choice was taken away from an open question. The service learns of it
 * with the answer; until then it is kept on this computer, so that the choice
 * stays away when the learner leaves the practice, or the app, and comes back.
 */
@Injectable({ providedIn: 'root' })
export class RemovedChoicesService {
  private readonly removed = signal<RemovedByProject>(read());

  from(session: SessionKey, questionId: string): string | null {
    return this.inSession(session)[questionId] ?? null;
  }

  remember(session: SessionKey, questionId: string, choice: string): void {
    this.keep(session, { ...this.inSession(session), [questionId]: choice });
  }

  /** Once the question has its answer, the attempt says that it was removed. */
  forget(session: SessionKey, questionId: string): void {
    const { [questionId]: known, ...others } = this.inSession(session);
    if (known !== undefined) {
      this.keep(session, others);
    }
  }

  private inSession(session: SessionKey): Readonly<Record<string, string>> {
    const removed = this.removed()[session.project_id];
    return removed?.sessionId === session.id ? removed.choices : {};
  }

  private keep(
    session: SessionKey,
    choices: Readonly<Record<string, string>>,
  ): void {
    const removed: RemovedByProject = {
      ...this.removed(),
      [session.project_id]: { sessionId: session.id, choices },
    };
    this.removed.set(removed);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(removed));
    } catch (error) {
      console.warn('Unable to keep the removed choice.', error);
    }
  }
}

function read(): RemovedByProject {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    return isRemovedByProject(saved) ? saved : {};
  } catch {
    return {};
  }
}

function isRemovedByProject(value: unknown): value is RemovedByProject {
  return (
    isRecord(value) &&
    Object.values(value).every(
      (session) =>
        isRecord(session) &&
        typeof session['sessionId'] === 'string' &&
        isRecord(session['choices']),
    )
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
