# Cert Prep packaged engine smoke TODO

The real OCR journeys on the packaged app run through
`cert-prep-desktop:acceptance-real` ([acceptance spec](../SPECS/cert-prep-pdf-image-acceptance.md)).
The standalone packaged Capture Workbench smoke
([spec](../SPECS/packaged-capture-workbench-smoke.md)) is behind it.

The smoke's order (native Start success, dependency-negative cases before the
OCR install, preflight refresh before the picker) passed on an installed app
on 2026-11-25.

A packaged transcription through the Questions page's source-library import
passed on an installed app on 2026-12-13 (Capture Runtime 0.13.0): a synthetic
dialogue reached `ready` with its transcript, player and translation, recognized
by `tea-asr-1.1` on `cuda`. The speech engine's files were already in place, so
that run did not download or install it.

Open work: none.
