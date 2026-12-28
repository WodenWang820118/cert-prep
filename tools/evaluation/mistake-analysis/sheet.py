"""Lists answers for judging without naming their prompt, and counts the judgements.

    py -I sheet.py show  <results> <sheet> <job>/<variant> [...]   write <sheet>.txt and <sheet>.key.json
                                                                   (`show-shaping` for the other set)
    py -I sheet.py again <results> <sheet>                         a third of the sheet in a new order
    py -I sheet.py count <results> <sheet>                         counts from <sheet>.judged.txt
    py -I sheet.py group <results> <variant> [...]                 job `group` against the known points
    py -I sheet.py times <results>                                 seconds, valid JSON and memory of every job

A judgement is one line per answer: `<id> <verdict> [note]`. See README.md for the rules.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from itertools import combinations
import json
from pathlib import Path
import random
import re
from statistics import median
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))

from prompts import rotated  # noqa: E402
from run import HERE, shuffled_question  # noqa: E402

MAINLAND_WORDS = (
    "信息", "數據庫", "默認", "網絡", "軟件", "硬件", "用戶", "服務器", "程序", "質量", "視頻",
    "激活", "訪問", "鏈接", "屏幕", "登錄", "字符", "算法", "短信", "郵箱", "賬", "釣魚郵件", "黑客",
)


KINDS = {"confused": "confused_similar", "unknown": "did_not_know", "overlooked": "overlooked_word"}


def load(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def questions() -> dict[str, dict]:
    return {item["id"]: item for item in load(HERE / "questions.json")}


def simplified(text: str) -> list[str]:
    """Characters of the simplified set outside quoted source words."""

    plain = re.sub(r"「[^」]*」|『[^』]*』", "", text)
    found = []
    for character in plain:
        try:
            character.encode("gb2312")
        except UnicodeEncodeError:
            continue
        try:
            character.encode("big5")
        except UnicodeEncodeError:
            if "\u4e00" <= character <= "\u9fff":
                found.append(character)
    return found


def as_text(answer: dict, name: str) -> str:
    """One neutral layout for every prompt of a job."""

    if "question" in answer and "correct_choice" in answer:
        shown = shuffled_question(answer, name)
        return (f"{shown['question']}\n  " + " / ".join(shown["choices"]) + f"\n  KEY {shown['correct']}"
                f"\n  EXP {answer['explanation']}")
    if "clue" in answer and len(answer) == 1:
        return f"請再讀一次題目中的「{answer['clue']}」。你選的答案符合這裡嗎？"
    return " ".join(str(value).strip() for value in answer.values() if isinstance(value, str))


def show(results: Path, sheet: str, sources: list[str], which: str) -> None:
    known = questions()
    rows = [
        (source, path)
        for source in sources
        for path in sorted((results / source).glob("*.json"))
        if known[path.stem.rsplit("-", 1)[0]]["set"] == which
    ]
    random.Random(sheet).shuffle(rows)
    key, lines = {}, []
    # Answers to one question stand together, in random order, so that they are judged alike.
    order = list(dict.fromkeys(path.stem.rsplit("-", 1)[0] for _, path in rows))
    rows.sort(key=lambda row: order.index(row[1].stem.rsplit("-", 1)[0]))
    last = None
    for number, (source, path) in enumerate(rows, 1):
        item = known[path.stem.rsplit("-", 1)[0]]
        if item["id"] != last:
            last = item["id"]
            lines.append(f"\n## {item['question']}\n   chosen {item['chosen']} | right {item['correct']}")
        answer = load(path)["answer"]
        key[f"{number:03}"] = f"{source}/{path.name}"
        lines.append(f"[{number:03}] " + (as_text(answer, path.name) if answer else "NOT JSON"))
    Path(sheet + ".key.json").write_text(json.dumps(key, indent=1), encoding="utf-8", newline="\n")
    Path(sheet + ".txt").write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")
    print(len(rows), "answers")


def again(results: Path, sheet: str) -> None:
    key = load(Path(sheet + ".key.json"))
    ids = random.Random(sheet + "again").sample(sorted(key), round(len(key) / 3))
    known, lines = questions(), []
    for number in ids:
        path = results / key[number]
        item, answer = known[path.stem.rsplit("-", 1)[0]], load(path)["answer"]
        lines.append(f"\n## {item['question']}\n   chosen {item['chosen']} | right {item['correct']}\n[{number}] "
                     + (as_text(answer, path.name) if answer else "NOT JSON"))
    Path(sheet + ".again.txt").write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")
    print(len(ids), "answers")


def judged(path: Path) -> dict[str, list[str]]:
    lines = [line.split(maxsplit=2) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]
    return {parts[0]: parts[1:] for parts in lines}


def count(results: Path, sheet: str) -> None:
    key, first = load(Path(sheet + ".key.json")), judged(Path(sheet + ".judged.txt"))
    missing = sorted(set(key) - set(first))
    verdicts: dict[str, Counter] = defaultdict(Counter)
    subjects: dict[str, Counter] = defaultdict(Counter)
    first_output: dict[str, Counter] = defaultdict(Counter)
    by_check: dict[str, Counter] = defaultdict(Counter)
    language: dict[str, Counter] = defaultdict(Counter)
    for number, name in key.items():
        if number in missing:
            continue
        source, file = name.rsplit("/", 1)
        verdict = first[number][0]
        verdicts[source][verdict] += 1
        subjects[f"{source} {file.split('-')[0]}"][verdict] += 1
        if file.endswith("-1.json"):
            first_output[source][verdict] += 1
        answer = load(results / name)["answer"]
        text = json.dumps(answer, ensure_ascii=False)
        if not file.startswith("ja"):  # quoted Japanese has characters of the simplified set
            language[source]["answers with simplified"] += bool(simplified(as_text(answer, file)))
        language[source]["answers with mainland words"] += any(word in text for word in MAINLAND_WORDS)
        check = results / source.replace("new-question", "check") / file
        if source.startswith("new-question") and check.exists():
            by_check[source][f"{verdict} {'kept' if passes(load(check)['answer'], answer, file) else 'dropped'}"] += 1
    for title, table in (("all", verdicts), ("by subject", subjects), ("output 1 only", first_output),
                         ("check", by_check), ("language", language)):
        print(f"-- {title}")
        for name, counter in sorted(table.items()):
            print(f"{name}: {dict(sorted(counter.items()))}")
    if missing:
        print("not judged:", missing)
    second = Path(sheet + ".again.judged.txt")
    if second.exists():
        pairs = [(first[number][0], value[0]) for number, value in judged(second).items()]
        print(f"-- judged twice: {sum(a == b for a, b in pairs)} of {len(pairs)} alike;"
              f" different: {Counter(pair for pair in pairs if pair[0] != pair[1])}")


def refused_by_rule(answer: dict, name: str) -> bool:
    """A stem with its key in it, or a choice that is only a letter, needs no model to be refused."""

    shown = shuffled_question(answer, name)
    letters = any(re.fullmatch(r"[A-DＡ-Ｄ1-4]", choice.strip()) for choice in shown["choices"])
    return letters or len(set(shown["choices"])) < 4 or shown["correct"] in shown["question"]


def passes(check: dict | None, answer: dict, name: str) -> bool:
    """Keep a question only when the check picks the key and no other choice fits."""

    if not check or refused_by_rule(answer, name):
        return False
    shown = shuffled_question(answer, name)
    right = shown["choices"].index(shown["correct"])
    return check["answer"] == right + 1 and [choice["fits"] for choice in check["choices"]].count(True) == 1 \
        and check["choices"][right]["fits"]


def times(results: Path) -> None:
    for folder in sorted(path for path in results.glob("*/*") if path.is_dir()):
        answers = [load(path) for path in folder.glob("*.json")]
        following = sorted(answer["seconds"] for answer in answers if not answer["first"])
        first = sorted(answer["seconds"] for answer in answers if answer["first"])
        memory = {(model["size"], model["size_vram"]) for answer in answers for model in answer["model_in_memory"]}
        middle = f"{median(following)}, longest {following[-1]}" if following else "-"
        print(f"{folder.parent.name}/{folder.name}: {len(answers)} answers, "
              f"{sum(answer['answer'] is None for answer in answers)} not JSON; first {first}; following median {middle};"
              f" (size, size_vram) {sorted(memory)}")


def group(results: Path, variants: list[str]) -> None:
    learners = load(HERE / "learners.json")
    for variant in ["(by page)", *variants]:
        for name, mistakes in learners.items():
            if "-rotated-" in variant:
                mistakes = rotated(mistakes, int(variant.rsplit("-", 1)[1]))
            points = [mistake["point"] for mistake in mistakes]
            if variant == "(by page)":
                pages = [mistake["page"] for mistake in mistakes]
                found = [{number for number, page in enumerate(pages, 1) if page == one} for one in sorted(set(pages))]
                names: list[str] = []
            else:
                path = results / "group" / variant / f"{name}.json"
                if not path.exists():
                    continue
                groups = load(path)["answer"]["groups"]
                found = [set(entry["questions"]) for entry in groups]
                names = [f"{sorted(entry['questions'])} {entry['point']} {entry.get('kind', '')}" for entry in groups]
            print_group_scores(variant, name, points, found, names)
            if variant == "one-by-one":
                kinds = [load(path.with_name(f"{name}-point-{number:02}.json"))["answer"]["kind"]
                         for number in range(1, 13)]
            else:
                kinds = [next((entry.get("kind") for entry in (groups if names else [])
                               if number in entry["questions"]), None) for number in range(1, 13)]
            right = sum(KINDS[mistake["kind"]] == kind for mistake, kind in zip(mistakes, kinds, strict=True))
            print(f"    kind of mistake as intended: {right} of 12")


def print_group_scores(variant: str, name: str, points: list[str], found: list[set[int]], names: list[str]) -> None:
    wanted = {pair for pair in combinations(range(1, 13), 2) if points[pair[0] - 1] == points[pair[1] - 1]}
    made = {pair for entry in found for pair in combinations(sorted(entry), 2)}
    placed = Counter(number for entry in found for number in entry)
    odd = [number for number in range(1, 13) if placed[number] != 1] + [n for n in placed if not 1 <= n <= 12]
    whole = sum(1 for point in set(points) if points.count(point) > 1
                and {i + 1 for i, value in enumerate(points) if value == point} in found)
    print(f"{variant} {name}: pairs right {len(wanted & made)}, wrong {len(made - wanted)}, missed "
          f"{len(wanted - made)}; whole groups {whole} of {sum(1 for p in set(points) if points.count(p) > 1)};"
          f" numbers missing or twice {odd}")
    for line in names:
        print("   ", line)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8", newline="\n")
    command, root, *rest = sys.argv[1:]
    if command == "group":
        group(Path(root), rest)
    elif command.startswith("show"):
        show(Path(root), rest[0], rest[1:], "shaping" if command == "show-shaping" else "unseen")
    else:
        {"again": again, "count": count, "times": times}[command](Path(root), *rest[:1])
