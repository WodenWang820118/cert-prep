# First Use, Compared With What the Files Really Hold

## Purpose

`cert-prep-e2e:compare-first-use` begins with an empty data folder, brings one
file into the app as a learner does, and then compares three things question by
question: what the file really holds, what the service has stored, and what the
practice shows. A screen that says all is well while something is missing or
wrong counts as a failure of its own.

Earlier simulations put their questions into the database and so missed that
reading questions had no passage and that most were never found (#224). A person
or a model that plays a learner does not know what is missing; this program does.

The target is manual and local. It is not part of `pnpm ci:local` or GitHub CI.
`cert-prep-e2e:first-use-unit-test` covers the pure parts: matching, comparison,
the order of the printed blocks, the truth.

## Running it

```text
pnpm nx run cert-prep-e2e:compare-first-use --args="--root=<short folder> --case=short"
```

- `--root`: short absolute folder. It keeps the staged runtime, the installed
  engines and the language model for later runs. A new folder is a start from
  nothing; the product's own installations then fill it. A `runs/<time>-<case>`
  folder below it holds the data, logs, device samples and `report.json` of each
  case.
- `--case`: may be repeated; all cases otherwise.
- `--private <folder>`: adds one case for each folder below it that has a
  `truth.json` beside its files. For papers that must not enter the repository.
- `--without-browser`: the service alone, for one file per case. Nothing is
  compared with the screen. A refusal is judged by what the service answers.
- `--ollama-models <folder>`: another models folder than `<root>\ollama-models`.
- `--rounds` (3): how often it asks a source for questions, as long as new ones
  come; `--questions` (50, the most the interface allows): how many each time.
  `--minutes` (8): time limit of a case after the
  installations. A case that reaches it is reported with what was done.
- `--serve`: starts everything with an empty folder and waits. It prints the
  path of `session.json`: the address, what the page needs in its local storage,
  the clock file and the stop file. Create the stop file, or press Ctrl+C, to
  end it. The number in the clock file is the number of days the service is
  ahead of today; it counts from the next request on.

The service has the settings the desktop app gives it (`backend_process.rs`):
provider `auto` and question jobs on upload.

## The files

`content/` has invented material and `test-files.mts` prints it, always the same
bytes for the same browser. No printed file is committed.

| Case | What it is |
| --- | --- |
| `short` | one page with a text and six questions, PDF with a text layer |
| `short-with-answers` | the same with the answers on a second page |
| `certification` | English, two columns, letters, numbers that begin again in each section, exhibits, questions with two right choices |
| `english-paper` | English questions under Chinese instructions, a scan |
| `lecture-notes` | three pages without a question |
| `password`, `blank`, `not-a-pdf`, `too-large` | files the app must refuse or explain |
| `duplicate` | the short paper twice under two names; the app may refuse the second or say that it is there already |

`test-files.mts --photograph <folder>` turns pictures of pages into photos of a
telephone: perspective, a shadow, and pages on their side.

## The truth

`truth.json` names for every question its file, section, number, page, stem,
choices, right choices, whether the file itself tells the answer, and the id of
its passage; for every passage its text and pages; for every page its text. A
real paper may leave the stem and the choices `null`; its questions are then
found by number and page. `script` holds what is spoken in a recording.

## The comparison

- Texts are compared after NFKC and without white space and drawn lines.
- A stored question belongs to the printed one whose content it has (choices
  count more than the stem, because many reading questions share their stem).
  What is left is matched by its number on the same or a neighbouring page. The
  rest is invented, or repeats a question.
- A choice has foreign text when three or more characters beside its own stand
  in it. One or two, such as a bracket of the next label, are stray characters.
- A passage is whole from 90 % of its characters in one piece, cut from 35 %,
  and otherwise missing, or wrong when half of another passage stands there. The
  practice is judged by all the text of the question and of the passage beside
  it, before an answer is given. Where it says that the passage was not read,
  the report says so too.
- The practice gets the printed right choice as its answer. A stored wrong
  answer then shows as "Not correct".
- An answer names a printed choice by its words, with or without a label. When
  text of the page stands beside them, it is the only choice that stands whole in
  it. A choice in ASCII letters or digits stands whole only on a word boundary.
  Japanese and Chinese have none: a choice of one or two characters stands whole
  only when the answer, once its label is taken off, begins with it, or when
  white space sets it apart.
- A question without an answer is a defect, unless it says that its blanks were
  not read (`blanks_not_read`): its answer is left to the learner, and the practice
  is right not to ask it. The closing line names their number apart.
- An answer the file does not give must be stored as inferred and carry its mark
  on the screen. A printed answer must not, neither stored nor shown.
- A transcript is compared by the share of the script found in order. What is
  spoken beside the script costs nothing.

## The closing line

Each case ends with one line. It says `nothing serious` only when none of these
happened: a good file that was refused, failed or gave no text; a file that must
be refused and was accepted, or refused without a word; a second copy that was
stored without a word (its questions are not compared); a script or sentences of
it that were not heard, times out of order, places named wrongly or not shown;
questions missing, invented or repeated; choices, passages or answers missing, cut or
wrong; printed answers shown as inferred, or the other way round; stored
questions, invented ones too, that the practice does not ask; a right answer
judged wrong; question work that failed; no offer of a practice although the
import made questions; the claim that there are none; errors in the page other than
the refusal of a file that may be refused; a run that was cut short. A case that did not run is named as such. What a learner can
live with, such as a character read wrong, and a device that was not confirmed
stand after `also`.

## Decisions

- Processes, readiness, clean-up, installations and device samples are those of
  the [real-engine journey](real-engines-dev-server-journey.md); this program
  does not copy them.
- The report has section and question numbers, counts, shares, fixed texts of
  the interface and error lines, and no text of a paper. The folder of a run
  also has the data of the service and pictures of the page after the import,
  after asking for questions and when a step fails. They show the paper, so
  they stay on the machine.
- `--serve` replaces the clock of the service from outside
  (`movable-clock/sitecustomize.py`). The shipped code has no switch for it.
- There is no recording among the invented files: a voice for Japanese is not
  part of every Windows. A private case holds one.

## Non-goals

- No correction of what it finds, and no pass or fail of a release: the list of
  findings is the result.
- No installer, no desktop window, no first start of the packaged app.
