from __future__ import annotations

from collections import Counter
from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from enum import StrEnum
from itertools import pairwise
import json
import re
from typing import TypeAlias

from .exam_labels import matching_text
from .exam_pages import ExamPage
from .exam_questions import ExamQuestion, read_exam_questions

_EXCERPT_CHARS = 500


class ContentProfile(StrEnum):
    UNKNOWN = "unknown"
    JLPT_VOCABULARY = "jlpt_vocabulary"
    JLPT_GROUPED = "jlpt_grouped"
    MIXED = "mixed"
    STUDY_MATERIAL = "study_material"


class QuestionItemKind(StrEnum):
    UNKNOWN = "unknown"
    VOCABULARY_SINGLE = "vocabulary_single"
    GROUPED_QUESTION = "grouped_question"
    # No numbered instruction puts it in a group; only the page tells that it is about a text.
    ABOUT_A_TEXT = "about_a_text"
    # Its choices fill a row of blanks, and it asks for the one at the star.
    WORD_ORDER = "word_order"


ContentProfileValue: TypeAlias = ContentProfile | str
QuestionItemKindValue: TypeAlias = QuestionItemKind | str


@dataclass(frozen=True, slots=True)
class TextClassification:
    content_profile: ContentProfile
    detail: str


@dataclass(frozen=True, slots=True)
class LineMetadata:
    line_start: int | None
    line_end: int | None
    line_count: int


@dataclass(frozen=True, slots=True)
class ParsedQuestionBlock:
    source_order: int
    source_question_number: str
    item_kind: QuestionItemKind
    group_key: str | None
    group_prompt: str | None
    stem: str
    choices: tuple[str, ...]
    source_excerpt: str
    section_instruction: str | None = None


_SECTION_START = (
    r"(?:問題[ \t]*|(?i:mondai)[ \t]+)\d{1,3}"
    r"(?=[\s、，,（(_]|の言葉|次の|$|[^\d\r\n][^\r\n]*(?:ください|なさい))"
)
_SECTION_HEADING = re.compile(rf"(?m)^[ \t]*(?P<heading>{_SECTION_START}[^\r\n]*)")
_GROUP_PROMPT = re.compile(
    # "問題1を解く" is the text of a choice.
    r"(?:問題|mondai)\s*(?P<number>\d{1,3})(?![\dをがはにともへ]|で(?!は))"
    r".{0,400}?(?:選びなさい|choose)[^0-9\r\n。?？.]{0,80}[。?？.]?",
    re.IGNORECASE | re.DOTALL,
)
_INSTRUCTION_END = re.compile(r"選びなさい[。．.]?|choose[^.。?？]*[.。]", re.IGNORECASE)
# Such a line can open a question that could not be read; it is no part of an instruction.
_NUMBERED_LINE = re.compile(r"\s*(?:[（(]\d{1,3}[）)]|\d{1,3}(?:[.．](?!\d)|(?=\s|$)))")
_NUMBERED_SENTENCE = re.compile(
    r"\s*\d{1,3}(?![\d人個箱倍番章年月日つ・])(?=[぀-鿿「『])[^\r\n]*[。?？]\s*$"
)


def classify_exam_text(text: str) -> TextClassification:
    page = ExamPage(None, 0, text or "")
    questions = read_exam_questions([page]).questions
    _, prompts = _section_instructions(page.text, questions)
    grouped_prompts = [
        prompt for _, prompt in prompts.values() if _prompt_is_grouped_question_set(prompt)
    ]
    if questions and len(grouped_prompts) > 1:
        profile = ContentProfile.MIXED
    elif grouped_prompts:
        profile = ContentProfile.JLPT_GROUPED
    elif questions:
        profile = ContentProfile.JLPT_VOCABULARY
    else:
        profile = ContentProfile.UNKNOWN

    detail = json.dumps(
        {
            "profile": profile.value,
            "question_block_count": len(questions),
            "group_prompt_count": len(prompts),
            "grouped_prompt_count": len(grouped_prompts),
        },
        sort_keys=True,
    )
    return TextClassification(content_profile=profile, detail=detail)


def line_metadata(raw_text: str) -> LineMetadata:
    lines = [line for line in (raw_text or "").splitlines() if line.strip()]
    if not lines and raw_text.strip():
        lines = [raw_text]
    count = len(lines)
    return LineMetadata(
        line_start=1 if count else None,
        line_end=count if count else None,
        line_count=count,
    )


def aggregate_content_profile(profiles: Sequence[ContentProfileValue]) -> ContentProfile:
    values = [content_profile_from_value(profile) for profile in profiles]
    meaningful = [profile for profile in values if profile is not ContentProfile.UNKNOWN]
    if not meaningful:
        return ContentProfile.UNKNOWN
    unique = set(meaningful)
    if len(unique) == 1:
        return meaningful[0]
    return ContentProfile.MIXED


def classification_summary(profiles: Sequence[ContentProfileValue]) -> str:
    normalized = [content_profile_from_value(profile).value for profile in profiles]
    return json.dumps(
        {
            "profile": aggregate_content_profile(profiles).value,
            "chunks": len(normalized),
            "counts": dict(sorted(Counter(normalized).items())),
        },
        sort_keys=True,
    )


def chunk_order_base(page_number: int | None, chunk_index: int) -> int:
    """Where the questions of a chunk start in its source's question order: by page, then by
    chunk. A time chunk has no page and counts as page 0, so a recording's questions follow
    its chunks; a question adds its position within the chunk (below 1 000)."""

    return (page_number or 0) * 10_000 + chunk_index * 1_000


def question_group_key(page_number: int | None, chunk_index: int, group_number: str) -> str:
    """The key that holds the questions of one group together: the group on its page, or, in
    a time chunk, which has no page, the group in that chunk."""

    scope = f"chunk-{chunk_index}" if page_number is None else f"page-{page_number}"
    return f"{scope}:group-{group_number}"


def parse_jlpt_question_blocks(
    *,
    text: str,
    page_number: int | None,
    chunk_index: int = 0,
) -> list[ParsedQuestionBlock]:
    """The questions of one page, or of a time chunk, read without the rest of its source."""

    page = ExamPage(page_number, chunk_index, text or "")
    return question_blocks(page, read_exam_questions([page]).questions)


def question_blocks(page: ExamPage, questions: Sequence[ExamQuestion]) -> list[ParsedQuestionBlock]:
    """The questions that start on this page, with its instructions and their place in it."""

    on_page = [question for question in questions if question.page == page]
    continuation = max(
        (q.end_offset for q in questions if q.end_page == page and q.page != page), default=0
    )
    instructions, prompts = _section_instructions(page.text, on_page, continuation)
    groups = {
        start: prompt
        for start, prompt in prompts.items()
        if _prompt_is_grouped_question_set(prompt[1])
    }
    blocks: list[ParsedQuestionBlock] = []
    for index, question in enumerate(on_page, start=1):
        start, instruction = next(
            ((at, text) for at, text in reversed(instructions) if at < question.offset), (-1, None)
        )
        group = groups.get(start)
        blocks.append(
            ParsedQuestionBlock(
                source_order=chunk_order_base(page.page_number, page.chunk_index) + index,
                source_question_number=str(question.number),
                item_kind=(
                    QuestionItemKind.GROUPED_QUESTION
                    if group
                    else QuestionItemKind.VOCABULARY_SINGLE
                ),
                group_key=(
                    question_group_key(page.page_number, page.chunk_index, group[0])
                    if group
                    else None
                ),
                group_prompt=group_instruction(group[1]) if group else None,
                stem=_clean_exam_text(question.stem),
                choices=tuple(
                    f"{label} {_clean_exam_text(choice)}"
                    for label, choice in enumerate(question.choices, start=1)
                ),
                source_excerpt=question.excerpt[:_EXCERPT_CHARS],
                section_instruction=instruction,
            )
        )
    return blocks


def _between_questions(
    questions: Sequence[ExamQuestion], start: int, end: int
) -> Iterator[tuple[int, int]]:
    """The gaps on this page. Questions printed in columns can share their last line."""

    for question in questions:
        if start < question.offset:
            yield start, question.offset
        if question.end_page != question.page:
            return
        start = max(start, question.end_offset)
    if start < end:
        yield start, end


def _section_instructions(
    text: str, questions: Sequence[ExamQuestion], start: int = 0
) -> tuple[list[tuple[int, str]], dict[int, tuple[str, str]]]:
    """Only the text between questions can introduce a section. A choice can quote a whole
    instruction, or its reference can reach as far as "choose" in the next instruction."""

    matching = _matching_text(text)
    prompts: dict[int, tuple[str, str]] = {}
    instructions: dict[int, str] = {}
    for left, right in _between_questions(questions, start, len(text)):
        headings = [
            match.start("heading") for match in _SECTION_HEADING.finditer(matching, left, right)
        ]
        for begin, end in pairwise([left, *headings, right]):
            for match in _GROUP_PROMPT.finditer(matching, begin, end):
                prompt = _clean_exam_text(text[match.start() : match.end()])
                prompts[match.start()] = (match["number"], prompt)
                instructions[match.start()] = prompt
        # The instruction of a section need not ask to choose.
        for begin, end in pairwise([*headings, right]):
            instructions[begin] = _instruction_at(text[begin:end])
    if questions:
        first = questions[0].offset
        if not any(at < first for at in instructions) and _asks_to_choose(text[start:first]):
            instructions[start] = _clean_exam_text(text[start:first])
    return sorted(instructions.items()), prompts


def _instruction_at(text: str) -> str:
    """The instruction that starts here, over several lines up to its full stop."""

    lines: list[str] = []
    for line in text.splitlines():
        matching = matching_text(line)
        if lines and (_NUMBERED_LINE.match(matching) or _NUMBERED_SENTENCE.match(matching)):
            break
        sentence, full_stop, _ = line.partition("。")
        lines.append(sentence + full_stop)
        if full_stop:
            break
    return _clean_exam_text("\n".join(lines))


def _matching_text(text: str) -> str:
    return "".join(matching_text(line) for line in text.splitlines(keepends=True))


def content_profile_from_value(value: ContentProfileValue | None) -> ContentProfile:
    if isinstance(value, ContentProfile):
        return value
    if isinstance(value, str):
        try:
            return ContentProfile(value)
        except ValueError:
            return ContentProfile.UNKNOWN
    return ContentProfile.UNKNOWN


def question_item_kind_from_value(value: QuestionItemKindValue | None) -> QuestionItemKind:
    if isinstance(value, QuestionItemKind):
        return value
    if isinstance(value, str):
        try:
            return QuestionItemKind(value)
        except ValueError:
            return QuestionItemKind.UNKNOWN
    return QuestionItemKind.UNKNOWN


def group_instruction(prompt: str) -> str:
    """The instruction alone: the pattern of a group prompt takes some of the text after it."""

    end = _INSTRUCTION_END.search(prompt)
    return prompt if end is None else prompt[: end.end()]


def _clean_exam_text(text: str) -> str:
    return " ".join((text or "").split()).strip(" -")


def _asks_to_choose(text: str) -> bool:
    lowered = text.lower()
    return "選びなさい" in text or "選んでください" in text or "choose" in lowered


def _prompt_is_grouped_question_set(prompt: str) -> bool:
    lowered = prompt.lower()
    grouped_markers = (
        "blank",
        "passage",
        "conversation",
        "dialogue",
        "次の文",
        "の文章",
        "本文",
        "会話",
        "空欄",
        "__",
    )
    return any(marker in lowered for marker in grouped_markers)
