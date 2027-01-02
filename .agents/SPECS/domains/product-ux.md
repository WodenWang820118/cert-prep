# Product And UX Domain

## Purpose

Cert Prep is a local-first Windows/Tauri certification-prep app. The core user
journey is: create/select a project, upload a source, capture and
review its extracted text, review editable questions, practise all
questions, one source or the mistakes alone, and clear wrong answers through
correct answers on three days.

The production acceptance path is deterministic/manual first. AI reasoning is
optional enrichment and must not block capture review, manual question creation,
practice, or review flows after a source has been captured.

## Decisions

- Projects own sources, parsed chunks, editable question records,
  practice sessions, and wrong-answer review state.
- A bar at the top holds the project select and the four destinations: Sources,
  Practice, Mistakes and Settings. There is no sidebar, footer or brand line.
- Use spartan-ng components with Angular 22. Their styled layer is copied
  into `libs/ui` (import alias `@spartan-ng/helm/*`) and is this project's own
  code; add more with `pnpm nx g @spartan-ng/cli:ui <name>`. Do not add
  PrimeNG: its releases from version 22 need a commercial licence.
- Draw icons with Lucide through `app-icon`; `core/ui/app-icons.ts` lists the
  icons the app ships.
- Use Tailwind CSS 4 through `@tailwindcss/postcss`. Colours, type sizes, radius
  and fonts are tokens in `apps/cert-prep/src/tokens.css` and nowhere else:
  Tailwind makes the utilities from them and own styles read the same names as
  variables. Tailwind's palette is dropped from the theme. `cert-prep:lint`
  rejects a literal colour and a palette class (ESLint in templates and class
  lists, Stylelint in stylesheets), and `tokens.spec.ts` keeps text at a
  contrast of at least 4.5:1. The app has a light appearance only.
- Green and red mark a graded answer and nothing else. An error, a warning and
  an action that cannot be undone share the `attention` colour, and its words
  say which it is.
- One component per control: `appButton` (main, plain, link, danger; busy),
  `hlmInput`, `hlmTextarea`, `hlmNativeSelect`, `appRadioRow`, `hlmBadge` for a
  status or tag, `hlmAlert` for a message, `hlmEmpty`, `hlmProgress` and
  `app-page-head`. A target to press is at least 38 px high.
- The interface is in Traditional Chinese and English. Each context keeps its
  texts for both languages in one file, `<context>/domain/<context>.texts.ts`,
  built with `defineTexts` of `core/domain`: the English texts set the shape, so
  a key that one language lacks does not compile. `injectTexts` gives them as a
  signal, and a message a store keeps is a function, so what is on screen
  follows a switch without a restart. This is a small catalogue of our own
  because it meets the needs with about sixty lines and no dependency. Angular's
  own localisation builds one app per language and cannot switch while it runs.
  Transloco 8.4.1 and ngx-translate 18.2.0 switch, but look keys up by string
  (a missing key shows only when the text is drawn, unless more tooling checks
  it), usually load their files over HTTP, and add a pipe or service layer
  the app does not need.
- The app uses the language the learner chose, else the system's: `zh-Hant`,
  `zh-TW`, `zh-HK` and `zh-MO` give Chinese, everything else English. The choice
  is kept in the browser storage of this computer (`certPrepLanguage`), and
  `<html lang>` follows it. A source's own text carries the `lang` of the source,
  so Japanese and Chinese glyphs keep their shapes.
- The local service and the desktop host word their messages in English. The
  Chinese interface words them from the error or state code where there is one
  (`requestErrors` in `core.texts.ts`, the state tables in `runtime.texts.ts`
  and `capture.texts.ts`) and shows the original where there is none.
- Keep standalone Angular components and signal stores. Import UI components
  per component instead of centralizing every UI dependency in the root app.
- Use Angular `httpResource` for stable signal-driven reads. The generated
  OpenAPI client keeps its Promise contract for commands and compatibility,
  while a generated typed request factory supplies route-safe requests to the
  authenticated resource client. Resource keys own project/source scope so
  changing selection cancels obsolete reads and cannot write stale data into
  the current workbench.
- Keep non-capture uploads, mutations, Tauri calls, Blob audio, and
  reconciliation on the existing Promise command boundary. The Capture
  Workbench v2 client is the exception: its public lifecycle and progress APIs
  remain RxJS Observables, including cancellation on unsubscribe. Successful
  mutations may update a writable resource immediately and reload when server
  reconciliation is needed; query `load`/`refresh` methods are synchronous
  reload triggers.
- Runtime status is a part of Settings, not a first-screen checklist and not a
  dialog over the page. A page that needs the local service leads there while the
  service is missing.
- Runtime status can be healthy while practice is still blocked by missing
  playable questions. Questions and the start of a practice must say why when
  generated questions exist but cannot be practised.
- Source import uses `language_hint`; `auto` remains the default, while QA uses
  `ja` for the JLPT production PDF.
- Capture Workbench progress uses authenticated replayable SSE with
  `Last-Event-ID`; normal capture progress never polls. Bounded polling remains
  limited to unrelated host-owned readiness and reconciliation workflows.
- The questions panel says how the last request ended, in this order: that the
  progress is not known, why it failed and what to do (install the model, look
  under Settings, retry, ask for fewer questions), that the answers of the model
  were of no use, that there are no more questions and how many the source has, or
  that it has none. The reason stands there alone, not in the strip for the whole
  page, and never with the words of an exception. `Retry` follows from the
  same state as the sentence: something failed that can be tried again, or the
  progress is lost.
- Questions of an import appear without a reload, with `Practice questions` below
  them.
- Manual answer/rationale entry is a production fallback, not a debug-only path.
- A mistake leaves after right answers on three days: 1 day after the last wrong
  answer, then 3 and 7 days after the right answer counted before. A wrong answer
  starts over; a right answer too early or with a choice removed does not count.
  A day on which the answer was shown does not count either, and the question is
  due the next day: after a look at the answer, or after the grade of a right
  answer with a choice removed. The days are the learner's calendar days. The rule is said
  where mistakes are listed, and no date it depends on is hidden.
- Questions about one passage follow each other in a practice, in the order of
  the source, whatever was drawn at random; the service puts them together.
- A practice of all questions or of one source takes playable editable
  questions. The service takes at most 100 into one practice.
- A playable question requires question text, at least two
  nonempty choices, an answer present in the choices, and either a
  citation page or source excerpt. An explanation is left out when there is none.
- What the model wrote may be wrong, so the source comes first. After an answer
  and among the mistakes the source's own words stand above the explanation,
  unless they hold the whole question, which is on the page already
  (`quoteBeyondQuestion`, compared without spaces, line breaks and character
  widths). The source and its page are named in any case. An
  explanation of the dictionary or the learner stays open. One of the model is
  folded under "Explanation written by AI" and closed again for each question.
- Source files, Questions, and the practice of one source share an explicit active source
  selection. Questions defaults to active-source questions and shows active
  counts against the project total.
- Source import accepts PDF, PNG, JPEG/JPG, static WebP, MP3, WAV, and M4A files
  in one queue while preserving the source library. The client uploads two
  files at a time, filters unsupported MIME/extension hints without discarding
  valid selections, and leaves content validation authoritative to the backend. Each settled request immediately
  releases its slot to the next queued file; a slow recording upload or preflight
  must not create a batch barrier for unrelated PDF/image uploads. Users may
  append supported files while network uploads are active without replacing
  existing queued or in-flight items. Selected, queued, uploading, uploaded,
  failed, canceled, and Retry states remain per file; successful uploads are
  partial success when another file fails, and the most recent successful
  source becomes active.
- A file whose content the project already has as a source is not added again
  without a word: its row names that source and offers `Show that source` and
  `Add anyway`. The service compares the SHA-256 when the file arrives, so another
  name does not matter; a source that failed or was canceled does not count. It is
  no failed upload, and the button for all files leaves it out.
- A file that is refused says why and what to do: a password, or the size limit
  in MB.
- Ambiguous transport failures retain the original operation id for status
  reconciliation, and reconciliation consumes an ordinary queue slot. Files are
  uploaded when the learner asks for it; files added while uploads are running
  join them.
- Image cropping is optional client-side preprocessing and defaults off. A
  `Crop images before upload` toggle enables a sequential crop review for each
  selected PNG, JPEG/JPG, or static WebP while PDFs keep their original bytes
  and position in the batch. The user can redraw a rectangular crop, enter
  exact pixel bounds, reset to the full image, apply the crop, or keep the
  original image. Choosing or uploading another batch stays locked only while
  that local crop review is unresolved; this lock does not apply to an active
  network upload queue after crop review is complete.
- Applying a crop creates a supported image file with a visible `-cropped`
  filename suffix and then uses the existing multipart upload flow. The bytes
  sent by the client become the persisted source and SHA-256 identity; the app
  does not retain the uncropped image, crop coordinates, or a re-edit history.
  No endpoint, DTO, database, OCR-provider, Retry, concurrency, partial-success,
  or active-source contract changes for this feature.
- The AI explains one mistake on request, below its answer, with three parts: the
  words of the question that decide the answer (left out when the model misquotes
  them), why the answer is right, and what to look at next time. It is offered
  only when the question's own explanation came from the dictionary or the
  learner: the model may not lean on words it wrote itself. It is offered in the
  Chinese interface alone, because more of the measured English explanations
  were wrong than is acceptable; the interface decides this (`aiCanExplain`) and
  says nothing about it. An answer that arrives after a switch of the project is
  dropped. A failure shows its reason once, beside the button of its question and
  not in the strip for the whole app, with nothing in its place, and must not
  block the review or the correction of an answer.
- Practice sessions persist the selected playable question fields at session
  creation. Attempts and wrong-answer review grade/read from that session-time
  snapshot, with a live-question fallback only for older sessions.
- A review of the mistakes is a `review_retry` practice: "Start review" takes the
  mistakes that are due today, "Review only this one" the chosen one, due or not.
  Both open the practice page and use session-time question snapshots. "Mistakes
  due today" on the practice page starts the same review as "Start review".
- "Show the answer" tells the service first and shows the answer only once it
  knows (`AnswerLookStore`). While the question is due, one line at the button
  says before the press that a right answer today does not count any more. Then the
  question stays chosen with its new day, the answer stays open and the focus
  stays on the button. A failure is said beside the button and shows nothing.
  Each question keeps its own state: a failure that comes after another question
  was chosen is said once the learner returns to its question.
  An answer that is still open when its question becomes due again is closed,
  because nobody told the service about the look of that day. The focus, if it
  stood in the answer, goes to "Show the answer".
- "Today" is said where the day of the press or of the look at the page is meant:
  in the top bar, on the start page, among the mistakes, and at "Show the
  answer". The list of mistakes behind it is asked for again when the window is
  looked at again on another day, or the practice page is opened then
  (`refreshOnAnotherDay`); nothing polls. A list still on its way when an answer
  or a look changes it is dropped.
- In such a practice one wrong choice can be taken away before the answer: never
  the right one, never the last wrong answer, once for a question, and only
  while two others are left. Which one goes follows from the practice and the
  question, not from the order of the choices, which would give the answer away.
  The page says beforehand that a right answer then does not count. The service
  learns of it with the answer. Until then the interface keeps it on this
  computer, with the practice and the question, so that leaving the page or the
  app neither brings the choice back nor takes a second one. It is offered for
  mistakes alone: a question that is none has no review day to lose.
- What an answer did to the review comes from the service with the answer. The
  interface words it, with the date and never with "today", which would become
  wrong on a page left open. When the question comes back is said as it is now:
  the loaded mistakes decide whether it is due and since when, because a review
  can take several days. A list that is older than the answer does not count;
  the answer's own date holds until the list is loaded again.
- "Another question on this passage", "One more from the same page" or "One more
  from this part of the recording" puts a question about the same passage, else
  one that cites the same place, right after the graded one. The service says
  whether the passage is the same, which can go on over several pages. It is an
  ordinary question of the practice, and is only offered when the service has one.
- The mistakes have one page. It shows no statistics: the counts of cleared
  questions and repeated misses and the grouping by chosen answer are gone, since
  none of them says what to do next. How often a question and its page were
  missed is said beside them.
- The learner can correct the answer key of any mistake whose question still
  exists. The texts say "answer key" (標準答案), since "correct the answer" reads
  as changing one's own. An explanation of the dictionary or the model goes with
  the answer it argued for, and the form says so; the learner's own stays. An AI
  explanation asked for before goes, too. How a correction ends, also that it
  failed, is said once, with
  its own question.
- Wrong-answer responses carry `source_id` for per-source grouping. Filenames
  remain client-derived from loaded sources instead of duplicating filename
  metadata on the wrong-answer DTO.
- A project has one practice at a time. An unfinished one is offered on the
  practice page with the question it stopped at; another can start after it is
  continued to its end or abandoned. A running one can be abandoned at the head
  of its question, in the same two steps, until its last answer. The answers
  given so far stay, with their mistakes.
- `Mark for review` is removed from the practice runner until there is a real
  persisted user flag.

## Workbench Screen Contract

| Address             | Page                                                                                  |
| ------------------- | ------------------------------------------------------------------------------------- |
| `/sources`          | Source files and their questions, side by side                                        |
| `/sources/capture`  | Capture Workbench                                                                     |
| `/practice`         | Practice: the choice of the questions, then the running practice; also the start page |
| `/mistakes`         | Mistakes: what is due today, all mistakes, and the chosen one                         |
| `/settings`         | Language, the local service and its devices, the version and the documents            |

An unknown address opens `/practice`; the app has no bookmarks, so a removed
address is not redirected.

The bar at the top stays in view:

- The project select stands first and lists projects only, so the arrow keys
  never open a form. The button "New project" beside it opens the form in a small
  dialog. The focus returns to the button when the dialog closes, and goes to the
  page when a project was created.
- Sources carries the number of sources, Mistakes the number of mistakes that are
  due today, which its accessible name says in words ("Mistakes, 2 to review
  today"). All mistakes are counted on their page alone. A number of zero is not
  shown: at Mistakes it would read as no mistakes left. `aria-current="page"` marks the destination, also
  on its second page and while a practice runs.
- A destination with two pages links them in its page head, by the name of the
  other page.
- At 720 px and below, the destinations wrap under the select when they do not
  fit beside it, and every target is at least 44 px high.

Without a project the page holds the form for the first one and nothing else.
Without the local service, Sources, Practice and Mistakes lead to Settings, which
needs neither the service nor a project.

Shared workbench rules:

- Use the system fonts, neutral surfaces, blue primary actions, flat 1px rules,
  a 6px radius, and a 4px spacing rhythm, all from the tokens.
- Keep the application as a workbench: compact controls, dense readable zones,
  no gradients, no decorative shadows, and no nested decorative card shells.
- Reserve global strips for blocking errors or active work. Routine ready or
  success states stay inside the relevant panel or are omitted.
- Preserve current product behavior and stores during UI alignment passes.

Page requirements:

- Sources: show the workspace banner and the two-column Source files / Questions
  workbench.
- Practice, before the start: the unfinished practice, "Questions from" (All
  questions with their number, One source with its select, Mistakes due today) and
  `Start practice`, with how many questions this practice will have beside it.
  That number follows the field "Number of questions" while the learner types and
  is hidden while the entry is empty or impossible; the field itself is put right
  only when the learner leaves it. A choice without questions cannot be chosen and
  says why; for the mistakes it tells "none due today" from "none" and from a list
  that could not be loaded, and says nothing while the list loads. That one
  practice takes at most 100 is said only where the choice has more.
  While no choice has questions, one sentence stands in place of the choices:
  there are no questions, or no questions and no mistakes due before a day, each
  with the way to Sources; or the mistakes could not be loaded, with `Load again`.
- Practice, one question at a time: the question stays after `Submit answer` and
  shows the grade in words and colour, the source with its page or time range and
  excerpt, and the explanation. What is missing, or an excerpt that repeats the
  question, is left out without a word.
  `Next question` goes on, after the last one `See the result`.
- `Abandon` stands at the head of the question, away from the main action.
  The confirmation says that the practice cannot be continued and that the answers
  given are kept. `Keep it` returns the focus to it; `Abandon practice` leads to
  the start of a
  practice with the focus on the choices. An answer on its way is waited for, and
  a failed request leaves the practice as it was.
- A question about a passage shows it before the question (`app-passage`). From
  1,100 px on the passage stands at the left and the question at the right; the
  page is as high as the window and each of the two scrolls by itself, so that
  the choices and the text are seen together. Below that the passage stands above
  the question in a box of 45 % of the window. It stays after the answer. Questions
  that follow each other on one passage keep the box and its place; another
  passage starts at its top, and a narrow page scrolls back to it.
- The passage is stored with the line breaks of the page, about forty characters
  apart. The interface joins them to the printed paragraphs
  (`passageParagraphs`), so that the text fits any width: words in Latin letters
  with a space, Japanese and Chinese without one, and after a hyphen at the end
  of a line without one and with the hyphen, since nothing tells whether it
  belongs to the word. An empty line always ends a paragraph. The mark of a note
  goes back to the text it stands at, and each note keeps its own line.
- The rows of a notice stay rows (`rowsAmong`): items of a list, labels, times and
  prices, and lines with columns. A number opens an item only when a line with the
  number before or after it is there, too, because a text also numbers its blanks
  and its underlined parts. In doubt there is a line too many.
- The box is a region named "Passage" and one stop of the Tab key; the arrow keys
  scroll it while 1 to 9 and Enter stay with the question. The heading of the
  question tells a screen reader that there is a passage and does not read it;
  the words for that are nowhere else on the page. When the passage was not read,
  the heading refers to the sentence that everybody sees.
  The question beside it is such a stop, too, while it does not fit
  (`appScrollStop`): a graded question has nothing else that takes the focus.
  The box scrolls by plain overflow: `hlm-scroll-area` needs one more library and
  adds nothing for the keyboard or a screen reader.
- A question whose passage was not read says so, with its source and page. The
  practice keeps no reason, so the question as it is stored now decides: one
  `about_a_text` without a passage, or a `grouped_question` without one whose group
  instruction speaks of a text. The kind of the latter alone is not enough, because the single sentences of a grammar section
  are grouped, too, and have no passage.
- A question whose blanks were not read (`blanks_not_read`) says so between its words
  and its choices, with its source and page; the heading refers to that sentence.
  An order question whose row was read, and which still has no answer, says in that
  same place that the model does not answer this kind reliably, and then how to put
  the answer in. No practice asks either before the learner has put in the answer.
  On the page of the questions those without an answer come first, below a line that
  only counts them. Practice and mistakes show the unread-blanks sentence only when
  `blanks_not_read` is true.
- A cloze question is stored with its number alone. It is called "Blank 41"
  wherever its question would stand, and on the answer sheet.
- The answer sheet along the lower edge has a column for each question and a
  bubble for each choice: grey for the chosen one, green or red once graded. It
  opens graded questions and the next open one, never a later one.
- The result keeps the sheet and leads to the mistakes and to the next practice.
- A practice of mistakes adds, before the answer, `Remove one wrong choice` with
  what it costs; the choice stays in its place, struck out and marked "Removed",
  and no key, click or screen reader chooses it. After the answer it adds, from
  the top: what the answer did and the next date, said with the grade; after a
  right answer the last wrong answer beside the right one (after a wrong one the
  choices show both); below the explanation `Ask the AI to explain` and one more
  question on the same passage or from the same page, each only where there is
  one. Its end lists every
  question with its next day or that it has left the mistakes, and leads back to
  them. An ordinary practice shows none of this.
- Practice by keyboard: 1 to 9 choose, Enter submits and goes on, except in a
  field, a list or a dialog and with a modifier key. A held Enter does nothing,
  and Enter on a button, such as the folded explanation, is that button's.
  The focus follows: to `Next question` after the grade, then to the question.
- Leaving the page keeps the question and the chosen answer. Session numbers and
  metrics are not shown.
- The parts for a question are shared and hold no store: `practice/ui` (passage, choices,
  grade, source quote, explanation by its origin, last wrong answer beside the
  right one, answer sheet, keys) and `app-action-bar` in
  `core/ui`.
- Settings: the language select, Manage runtime with the Python Backend, LLM
  Runtime and Reasoning Model rows and their install, refresh and cancel
  controls, and the version with its notes and the packaged documents. Capture
  Workbench owns Capture Runtime setup.
- Mistakes, the head: how many are due today, the rule in one line and
  `Start review`, which takes those alone. With none due it names the next day
  and has no such button. Without a mistake there is one sentence and the way to
  Practice. While a practice is unfinished, `Continue practice` stands in place of
  `Start review`, with the reason. The list is loaded again when the page opens
  and when the learner comes back to the window, because the day may have changed.
  A failure to load it stands alone, never beside "There are no mistakes", and
  stays with its button until a load succeeds.
- Mistakes, the heading of a source that is no longer there is "Removed source".
- Mistakes, the list: by source, then by page or part of the recording, each
  question with `Today` or its next day. It is one group of radio buttons that
  scrolls in itself: one stop of the Tab key, the arrows choose. The first
  question that is due is chosen at the start.
- Mistakes, the chosen question: beside the list, at 720 px and below under it on
  the same screen. It shows the three review days (which are done, the date of
  the next), and for a question that is not due that practising it does not count
  yet. For one that is due, a line at `Show the answer` says what the look costs.
  The answer, its source and its explanations are not on the page, for a
  screen reader neither, before `Show the answer`; choosing another question
  closes them again. A passage is folded behind `Show the passage` below the
  question, anew for each one, and open during the review. Reading it is no look
  at the answer.

## Original Product Guardrails

- Support multiple-choice questions first.
- Save local state in SQLite owned by the Python backend.
- Store original source bytes by SHA-256 under the app data directory.
- Use OpenAPI as the backend/frontend contract source.
- Use fake LLM providers for deterministic automated tests.
- Every PDF page and image goes through Capture Runtime OCR; Cert Prep does
  not extract embedded PDF text. Vision-model extraction is out of scope.
- No direct filesystem or SQLite access from Angular.
- No live LLM calls in deterministic tests.
- No question record should become playable without citation fields or a
  source excerpt.

## Open Risks

- Large source text previews can make review/edit surfaces tall; a collapsible
  chunk preview or focus mode may be worth a later UX slice.
- The Angular initial bundle budget warning is known.
- Session/debug replay for random seeds should stay backend-testable so UI
  failures can be reproduced without fragile manual clicks.
- Bundle and component CSS warning budgets remain noisy, although the
  production build gate passes.
- A persisted user-flag review feature or a heavier analytics surface would
  need its own TODO.
