"""How far a request for questions is, in pages."""

from __future__ import annotations

from collections import Counter
from collections.abc import Callable, Iterable


class PageProgress:
    """Counts the work of a request by the page it is on: the answer to a question that was read
    and the search of a page by a model, because pages are what a learner knows of a source.

    Only planned work counts. A page is done with its last piece of work; one that the model did
    not answer stays undone. The segments of a recording have no page and are not counted.
    """

    def __init__(self, report: Callable[[int, int], None] | None) -> None:
        self._report = report
        self._undone: Counter[int] = Counter()
        self._reported: tuple[int, int] = (0, 0)

    def plan(self, pages: Iterable[int | None]) -> None:
        self._undone.update(page for page in pages if page is not None)
        self._tell()

    def finish(self, pages: Iterable[int | None]) -> None:
        self._undone.subtract(page for page in pages if page is not None)
        self._tell()

    def _tell(self) -> None:
        now = (sum(left <= 0 for left in self._undone.values()), len(self._undone))
        if now != self._reported and self._report is not None:
            self._report(*now)
        self._reported = now
