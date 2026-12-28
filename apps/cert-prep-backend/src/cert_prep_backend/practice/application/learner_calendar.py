"""The learner's calendar, as far as the service can know it."""

from __future__ import annotations

from datetime import date, datetime, timezone

from cert_prep_backend.practice.domain.spaced_review import LearnerCalendar


def local_day(moment: str) -> date:
    """The day a stored moment fell on, in the time zone of this computer.

    Attempts are stored in UTC, and a day in UTC changes in the middle of the learner's day (at
    eight in the morning in Taipei). The service runs on the learner's own computer, so the
    computer's time zone is the learner's. Moments are never stored as days: after a change of
    the time zone every attempt is read in the new one, which Windows gives a program when it
    starts, so with the next start of the app.
    """

    parsed = datetime.fromisoformat(moment)
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone().date()


def learner_calendar(now: str) -> LearnerCalendar:
    return LearnerCalendar(today=local_day(now), day_of=local_day)
