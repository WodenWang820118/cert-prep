# Audio capture and translation

## Product contract

Audio MP3, WAV and M4A imports go through the pinned Capture Runtime when its
`speech-recognition` requirement is ready. Capture Runtime owns the speech
engine and its installation, audio decoding, time-aligned transcript segments
and unavailable/error states; Cert passes the spoken language (`ja` for
Japanese audio). Cert Prep owns the authenticated proxy, persistence and the
Traditional Chinese translation. Audio is not accepted by the capture review
session; it is imported through the sources upload.

The source text remains canonical. Each persisted audio chunk keeps its
time locator and raw source-language transcript in `source_chunks.raw_text`; the
reviewed or translated value is stored in `source_chunks.text` and the
translation fields. For import and retranslation, Cert converts the whole
translation to Traditional Chinese when the model wrote it in Simplified;
otherwise it corrects single Simplified characters. In a
Simplified translation the parts with kana stay as they are, because they quote
Japanese; a Traditional translation with kana is not changed at all.

## Failure and lifecycle rules

- Invalid codec, signature, size or duration fails before capture creation.
- A missing Capture Runtime or `speech-recognition` requirement fails closed;
  Cert Prep does not download models or retry through a local speech provider.
- Cancel, retry, timeout and runtime failure remain explicit and preserve the
  canonical source when it is safe to retry.
- A structuring failure says that the recording was transcribed and that the
  language model could not structure it.
- A later translation failure does not discard a saved transcript.
- Audio stays in the shared source/chunk and practice pipeline with its time
  locator and source/translation revision semantics.

## Evidence

Backend coordinator tests cover audio routing, raw provenance, cancellation,
retry, timeout, unavailable runtime and translation mapping. A real run must use
the published Capture Runtime and check source-language transcript retention and the
Traditional Chinese translation separately. The installed-app
transcription journey, through the Questions page's source-library import, passed on
2026-12-13 ([record](../../TODOS/packaged-capture-smoke.md)).
