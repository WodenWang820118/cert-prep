"""Moves the clock of the Cert Prep service by whole days, for a learner who practises over weeks.

Python loads this file by itself when its folder is on PYTHONPATH, which only `first-use.mts
--serve` does; the shipped code has no such switch. The service reads every "now" from
`platform.database.utc_now`, so that function is replaced as soon as its module is loaded, before
another module can take it. `FIRST_USE_CLOCK_FILE` holds the number of days; a change counts from
the next request on.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from importlib.abc import MetaPathFinder
from importlib.util import find_spec
import os
from pathlib import Path
import sys

CLOCK_MODULE = "cert_prep_backend.platform.database"


class ClockFinder(MetaPathFinder):
    """Finds the module as usual and replaces its clock right after it has run."""

    def __init__(self, clock: Path) -> None:
        self._clock = clock

    def find_spec(self, fullname, path=None, target=None):
        if fullname != CLOCK_MODULE:
            return None
        sys.meta_path.remove(self)
        spec = find_spec(fullname)
        if spec is None or spec.loader is None:
            return spec
        run_module = spec.loader.exec_module

        def run_and_replace(module) -> None:
            run_module(module)
            module.utc_now = self._moved_now

        spec.loader.exec_module = run_and_replace
        return spec

    def _moved_now(self) -> str:
        days = int(self._clock.read_text(encoding="utf-8").strip() or 0)
        return (datetime.now(timezone.utc) + timedelta(days=days)).isoformat()


if os.environ.get("FIRST_USE_CLOCK_FILE"):
    sys.meta_path.insert(0, ClockFinder(Path(os.environ["FIRST_USE_CLOCK_FILE"])))
