"""Asks the shipped local model to analyse the invented mistakes of this folder.

    py -I run.py <base-url> <output-folder> <job> <variant> <set> [seconds] [outputs] [cpu]

One result file per answer, so a run can be stopped and started again. The run ends
by itself after `seconds` and then takes the model out of memory. Exit code 3 means
that answers are still missing. See README.md.
"""

from __future__ import annotations

import json
from pathlib import Path
import random
import re
import sys
import time
import urllib.request

sys.path.insert(0, str(Path(__file__).resolve().parent))

from prompts import PROMPTS, check_question  # noqa: E402

HERE = Path(__file__).resolve().parent
MODEL = "cert-prep-qwen3.5-4b-study-8k"


def post(base: str, path: str, payload: dict) -> dict:
    request = urllib.request.Request(
        base + path, json.dumps(payload).encode(), {"Content-Type": "application/json"}
    )
    with urllib.request.urlopen(request, timeout=600) as response:
        return json.load(response)


def loaded_models(base: str) -> list[dict]:
    with urllib.request.urlopen(base + "/api/ps", timeout=30) as response:
        models = json.load(response)["models"]
    return [{key: model.get(key) for key in ("name", "size", "size_vram")} for model in models]


def ask(base: str, call: dict, output: int, cpu: bool) -> dict:
    # Output 1 uses the product's temperature 0; the others show how much an answer varies.
    options = {"temperature": 0 if output == 1 else 0.6, "seed": output,
               "num_ctx": call.get("num_ctx", 8192), "num_predict": call.get("num_predict", 1024)}
    if cpu:
        options["num_gpu"] = 0
    started = time.monotonic()
    reply = post(base, "/api/chat", {
        "model": MODEL, "messages": [{"role": "user", "content": call["prompt"]}],
        "format": call["format"], "options": options, "think": False, "stream": False,
        "keep_alive": "5m",
    })
    text = reply["message"]["content"]
    try:
        answer = json.loads(text) | call.get("fill", {})
    except json.JSONDecodeError:
        answer = None
    return {"answer": answer, "text": None if answer is not None else text,
            "seconds": round(time.monotonic() - started, 2),
            "load_seconds": round(reply.get("load_duration", 0) / 1e9, 2),
            "tokens": reply.get("eval_count"), "done_reason": reply.get("done_reason")}


LISTED_CHOICES = re.compile(r"\n?\s*(選項|選択肢)?[：:]?\s*\n?\s*([（(]?[AＡ][）).．、]|- |[（(]?1[）).．、]).*", re.DOTALL)


def shuffled_question(answer: dict, key: str) -> dict:
    """The generated question as a learner would see it, with the choices in a fixed random order.

    The model often repeats the choices below the stem; that part is cut off here.
    """

    stem = answer["question"]
    listed = LISTED_CHOICES.search(stem, 10)
    if listed and "\n" in listed.group():
        stem = stem[: listed.start()]
    choices = [answer["correct_choice"], *[wrong["choice"] for wrong in answer["wrong_choices"]]]
    random.Random(key).shuffle(choices)
    return {"question": stem.strip(), "choices": choices, "correct": answer["correct_choice"]}


def tasks(folder: Path, job: str, variant: str, which: str, outputs: int):
    """Pairs of a result path and the call that fills it."""

    if job == "group":
        learners = json.loads((HERE / "learners.json").read_text(encoding="utf-8"))
        for name, mistakes in learners.items():
            if (name == "ja-1") == (which == "shaping"):
                yield from PROMPTS[job][variant](folder, name, mistakes)
        return
    questions = json.loads((HERE / "questions.json").read_text(encoding="utf-8"))
    for output in range(1, outputs + 1):
        for item in questions:
            if item["set"] != which:
                continue
            name = f"{item['id']}-{output}.json"
            if job == "check":
                source = folder.parent.parent / "new-question" / variant / name
                answer = json.loads(source.read_text(encoding="utf-8"))["answer"] if source.exists() else None
                call = check_question(shuffled_question(answer, name)) if answer else None
            else:
                call = PROMPTS[job][variant](item)
            if call:
                yield folder / name, call


def main() -> int:
    base, root, job, variant, which = sys.argv[1:6]
    seconds = float(sys.argv[6]) if len(sys.argv) > 6 else 110
    outputs = int(sys.argv[7]) if len(sys.argv) > 7 else 1
    cpu = len(sys.argv) > 8 and sys.argv[8] == "cpu"
    folder = Path(root) / job / (variant + ("-cpu" if cpu else ""))
    folder.mkdir(parents=True, exist_ok=True)
    started, done, left = time.monotonic(), 0, 0
    seen: list[dict] = []
    for path, call in tasks(folder, job, variant, which, outputs):
        if path.exists():
            continue
        if time.monotonic() - started > seconds:
            left += 1
            continue
        output = int(path.stem.rsplit("-", 1)[1]) if job != "group" else 1
        result = ask(base, call, output, cpu)
        result["first"] = done == 0
        if done == 0:
            seen = loaded_models(base)
        result["model_in_memory"] = seen
        path.write_text(json.dumps(result, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
        done += 1
    post(base, "/api/generate", {"model": MODEL, "keep_alive": 0})
    print(f"{time.strftime('%H:%M:%S')} {job}/{variant}/{which}: {done} written, {left} left, {seen}")
    return 3 if left else 0


if __name__ == "__main__":
    raise SystemExit(main())
