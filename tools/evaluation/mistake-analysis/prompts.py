"""The measured prompts. `present` is what the product asked when it was measured; the others were
candidates. The product now explains a mistake with `explain_grounded` and, in English,
`explain_grounded_in_english`, word by word."""

from __future__ import annotations

from collections.abc import Callable, Iterator
import json
from pathlib import Path

TAIWAN = "用繁體中文（臺灣用語）書寫。日文與英文的詞句保留原文，不要翻譯成別的詞。"


def _object(**fields: dict) -> dict:
    return {"type": "object", "properties": fields, "required": list(fields)}


TEXT = {"type": "string"}


def _lines(choices: list[str]) -> str:
    return "\n".join(f"- {choice}" for choice in choices)


# --- A. explanation of one mistake


def explain_present(item: dict) -> dict:
    """The former prompt of `practice/application/explanations.py`, with its limits."""

    prompt = (
        "Write the explanation in Traditional Chinese (繁體中文) as used in Taiwan, "
        "and quote words from the source, such as the Japanese word being read, "
        "in their original script. "
        "Explain why the selected answer does not match the correct answer, "
        "using only the grounded fields below. "
        "Return a JSON object with one string field named explanation.\n"
        f"Question: {item['question']}\n"
        f"Selected answer: {item['chosen']}\n"
        f"Correct answer: {item['correct']}\n"
        f"Rationale: {item['rationale']}\n"
        f"Citation page: {item['page']}\n"
        f"Source excerpt: {item['excerpt']}"
    )
    return {"prompt": prompt, "format": "json", "num_ctx": 2048, "num_predict": 512}


def answer_and_rationale(item: dict) -> dict:
    """The prompt of `fast_first_prompt`: for a source without a key the product stores this rationale."""

    reading = item["type"] == "reading"
    keys = "target, reading, answer, rationale, confidence" if reading else "answer, rationale, confidence"
    task = (
        "First find the target word in the question (the word whose reading is asked). "
        "Write its correct reading in hiragana in reading. "
        "Then set answer to the visible choice whose text matches that reading, exactly as shown. "
        "Rationale must be concise and user-facing.\n"
    ) if reading else (
        "Answer must be one of the visible choices, exactly as shown, or its leading number. "
        "Rationale must be concise and user-facing; do not include hidden reasoning.\n"
    )
    prompt = (
        f"Return only compact JSON with keys {keys}. {task}"
        f"Question: {item['question']}\n"
        "Choices:\n" + "\n".join(item["choices"]) + "\n"
        f"Source excerpt:\n{item['excerpt']}\n"
        + ("" if reading else "Pick the best answer from the choices.\n")
        + "解說（rationale）必須用繁體中文（台灣用語）撰寫，不可用日文或英文；日文原文只放在「」裡引用。"
    )
    return {"prompt": prompt, "format": "json", "num_ctx": 4096, "num_predict": 512}


def _contrast(item: dict, *, with_rationale: bool) -> dict:
    source = f"教材的解說：{item['rationale']}\n教材原文：{item['excerpt']}\n" if with_rationale else ""
    prompt = (
        "你是考試輔導老師。學習者答錯了下面這一題，請幫助他分清楚所選答案與正確答案的差別。\n"
        f"{TAIWAN}\n"
        "正確答案已經確定，不要質疑。只寫你有把握的內容；沒有把握的用法、讀音或例子就不要寫。\n"
        "每個欄位一到兩句，不要重複題目，也不要只說「不符合題意」。\n"
        "讀音題：錯的讀音不是這個詞的讀法，不要說它在別的用法中成立，也不要替它編造意思。\n\n"
        f"題目：{item['question']}\n選項：\n{_lines(item['choices'])}\n"
        f"學習者選了：{item['chosen']}\n正確答案：{item['correct']}\n{source}\n"
        "欄位：\n"
        "chosen_meaning：學習者所選的答案是什麼意思，在什麼情況下才會是對的。\n"
        "why_correct：題目中的哪個詞句或條件，使正確答案成立。\n"
        "remember：下次遇到同類題目時，用來分辨兩者的一個重點。"
    )
    schema = _object(chosen_meaning=TEXT, why_correct=TEXT, remember=TEXT)
    return {"prompt": prompt, "format": schema, "num_predict": 768}


def explain_grounded(item: dict, *, with_rationale: bool = True) -> dict:
    """Says only what the question and the source's rationale carry."""

    rationale = f"教材的解說：{item['rationale']}\n" if with_rationale else ""
    prompt = (
        "學習者答錯了下面這一題。請只根據題目與教材的解說，幫助他看懂正確答案為什麼成立。\n"
        f"{TAIWAN}\n"
        "正確答案已經確定。題目與教材沒有寫的內容一律不要寫：不要解釋所選答案的意思，"
        "不要補充其他用法、讀音、例句或規則。不要用編號稱呼選項。說明一律用中文寫，日文題也一樣。\n\n"
        f"題目：{item['question']}\n選項：\n{_lines(item['choices'])}\n"
        f"學習者選了：{item['chosen']}\n正確答案：{item['correct']}\n"
        f"{rationale}教材原文：{item['excerpt']}\n\n"
        "欄位：\n"
        "clue：從題目原文照抄決定答案的詞句，不超過三十個字。\n"
        "link：這個詞句如何對應教材的解說，使正確答案成立，一到兩句。\n"
        "check_next_time：下次遇到同類題目，先看題目中的什麼線索，一句話。不要說去找正確答案的字。"
    )
    return {"prompt": prompt, "format": _object(clue=TEXT, link=TEXT, check_next_time=TEXT), "num_predict": 512}


def explain_grounded_in_english(item: dict) -> dict:
    """The same for the English interface. All of it is English: with only the rule about the
    language changed, the model kept to the Chinese of the other lines."""

    prompt = (
        "The learner answered the question below wrongly. Using only the question and the textbook "
        "explanation, help them see why the correct answer holds.\n"
        "Write in English. Quote Japanese and Chinese words in their original script and do not "
        "replace them with other words.\n"
        "The correct answer is settled. Never write what the question and the textbook do not say: "
        "do not explain what the chosen answer means, and do not add other uses, readings, examples "
        "or rules. Do not refer to a choice by its number. Write every explanation in English, also "
        "when the question or the textbook is in Japanese or Chinese.\n\n"
        f"Question: {item['question']}\nChoices:\n{_lines(item['choices'])}\n"
        f"The learner chose: {item['chosen']}\nCorrect answer: {item['correct']}\n"
        f"Textbook explanation: {item['rationale']}\nTextbook text: {item['excerpt']}\n\n"
        "Fields:\n"
        "clue: the words of the question that decide the answer, copied exactly in the language of "
        "the question, at most ten words or thirty characters.\n"
        "link: in English, one or two sentences on how these words match the textbook explanation "
        "and make the correct answer right.\n"
        "check_next_time: in English, one sentence on which sign in the question to look at first "
        "in a similar question. Do not say to look for the words of the correct answer."
    )
    return {"prompt": prompt, "format": _object(clue=TEXT, link=TEXT, check_next_time=TEXT), "num_predict": 512}


# --- B. learning points of one learner's mistakes

KINDS = ["confused_similar", "did_not_know", "overlooked_word"]
KIND_TEXT = (
    "kind：confused_similar＝把兩個相近的概念或詞弄混；did_not_know＝不知道這個知識；"
    "overlooked_word＝漏看題目中的字詞或條件（例如「不」、例外、日期）。"
)


def _mistake(number: int, mistake: dict) -> str:
    return (
        f"【{number}】{mistake['question']}\n選項：{'／'.join(mistake['choices'])}\n"
        f"選了：{mistake['chosen']}　正確：{mistake['correct']}\n"
    )


def group_in_one_call(folder: Path, name: str, mistakes: list[dict]) -> Iterator[tuple[Path, dict]]:
    listed = "\n".join(_mistake(number, mistake) for number, mistake in enumerate(mistakes, 1))
    prompt = (
        "下面是同一位學習者答錯的題目。請找出每一題的學習重點，並把考同一個重點的題目放在同一組。\n"
        f"{TAIWAN}\n"
        "只有真的考同一個重點才放在同一組；與其他題都不同的題目自己一組。"
        "每一題只能出現一次，全部題號都要出現。\n"
        "point：學習重點的名稱，不超過二十個字，要具體，不要寫「文法」「字彙」這種大類。\n"
        f"{KIND_TEXT}\n\n{listed}"
    )
    group = _object(point=TEXT, kind={"type": "string", "enum": KINDS},
                    questions={"type": "array", "items": {"type": "integer"}})
    yield folder / f"{name}.json", {
        "prompt": prompt, "format": _object(groups={"type": "array", "items": group}), "num_predict": 1500,
    }


def rotated(mistakes: list, places: int) -> list:
    """The same mistakes in another order, to see how much the groups depend on it."""

    return mistakes[places:] + mistakes[:places]


def group_one_by_one(folder: Path, name: str, mistakes: list[dict]) -> Iterator[tuple[Path, dict]]:
    points = []
    for number, mistake in enumerate(mistakes, 1):
        path = folder / f"{name}-point-{number:02}.json"
        prompt = (
            "學習者答錯了下面這一題。請說出這一題考的學習重點與錯誤的種類。\n"
            f"{TAIWAN}\n"
            "point：學習重點的名稱，不超過二十個字，要具體，不要寫「文法」「字彙」這種大類。\n"
            "tested：這一題考的能力，一句話，說明分辨什麼。\n"
            f"{KIND_TEXT}\n\n{_mistake(number, mistake)}"
        )
        yield path, {"prompt": prompt, "num_predict": 300,
                     "format": _object(tested=TEXT, point=TEXT, kind={"type": "string", "enum": KINDS})}
        if not path.exists():
            return  # out of time; the merge waits for the next run
        answer = json.loads(path.read_text(encoding="utf-8"))["answer"]
        points.append(f"{number}. {answer['point']}：{answer['tested']}")
    prompt = (
        "下面是同一位學習者各題的學習重點。請把考同一個重點的題號放在同一組。\n"
        f"{TAIWAN}\n"
        "只有真的考同一個重點才放在同一組；與其他題都不同的題目自己一組。"
        "每個題號只能出現一次，全部題號都要出現。\n"
        "point：這一組的學習重點名稱，不超過二十個字。\n\n" + "\n".join(points)
    )
    group = _object(point=TEXT, questions={"type": "array", "items": {"type": "integer"}})
    yield folder / f"{name}.json", {
        "prompt": prompt, "format": _object(groups={"type": "array", "items": group}), "num_predict": 1200,
    }


# --- C. a new question on the same point, and its check

LANGUAGE = {"ja": "日文", "zh": "繁體中文（臺灣用語）", "en": "英文"}


def new_question(item: dict) -> dict:
    language = LANGUAGE[item["subject"]]
    prompt = (
        "學習者答錯了下面這一題。請出一題新的四選一選擇題，考同一個學習重點，"
        "讓他證明自己真的懂了，而不是只記得原來的句子。\n\n"
        f"原題：{item['question']}\n選項：\n{_lines(item['choices'])}\n"
        f"正確答案：{item['correct']}\n學習者選了：{item['chosen']}\n教材的解說：{item['rationale']}\n\n"
        "要求：\n"
        f"1. 題目與選項用{language}書寫，題型和原題相同。人物、場景與句子都要換新，不可以只改幾個字。\n"
        "2. 讀音題要考同一個詞的讀音，把這個詞放進新的句子。\n"
        "3. 題目本身的線索要足夠，使四個選項中只有一個正確。\n"
        "4. 三個錯誤選項放進題目後必須明確是錯的，不能只是比較不好。\n"
        "5. 解說用繁體中文（臺灣用語）。\n\n"
        "欄位：\n"
        "point：這一題考的重點。\n"
        "question：只寫題幹，不含選項，也不加 A、B、C、D。文法與字彙題用（　　）表示空格。\n"
        "correct_choice：正確選項的完整文字，不是代號。\n"
        "wrong_choices：三個錯誤選項的完整文字，各附上 why_wrong，說明它為什麼明確是錯的。\n"
        "explanation：給學習者看的解說，一到兩句。"
    )
    wrong = {"type": "array", "items": _object(choice=TEXT, why_wrong=TEXT), "minItems": 3, "maxItems": 3}
    return {"prompt": prompt, "num_predict": 900, "format": _object(
        point=TEXT, question=TEXT, correct_choice=TEXT, wrong_choices=wrong, explanation=TEXT)}


STEM_FORM = {
    "grammar": "寫一個完整的日文句子，把正確答案的位置換成（　　）。句子前後要有清楚的線索。",
    "vocabulary": "寫一個完整的日文句子，把正確答案的位置換成（　　）。句子前後要有清楚的線索。",
    "reading": "寫一個含有這個詞（用漢字）的日文句子，後面接「『詞』の読み方はどれか。」，不可以寫出讀音。",
    "security": "寫一個具體的情境：某個組織或人做了什麼、遇到什麼，最後問應該是哪一個。不要問定義。",
}


def new_question_same_choices(item: dict) -> dict | None:
    """Only the stem is new; the choices and the key stay those of the source.

    The old stem is left out of the prompt, because the model copies it.
    """

    if item["type"] == "short text":
        return None
    wrong = [choice for choice in item["choices"] if choice != item["correct"]]
    word = item["question"].split("「")[-1].split("」")[0]
    tested = f"「{word}」的讀音是「{item['correct']}」" if item["type"] == "reading" else item["correct"]
    prompt = (
        f"請出一題{LANGUAGE[item['subject']]}的四選一選擇題的題幹。四個選項已經定好，不能更改。\n\n"
        f"正確答案：{tested}\n錯誤的選項：{'／'.join(wrong)}\n教材的解說：{item['rationale']}\n\n"
        f"寫法：{STEM_FORM[item['type']]}\n"
        "題幹的線索必須使正確答案成立，並使三個錯誤的選項都明確不成立。題幹不可以出現正確答案的文字。\n\n"
        "欄位：\n"
        f"question：題幹，用{LANGUAGE[item['subject']]}書寫，不含選項。\n"
        "explanation：用繁體中文（臺灣用語）說明題幹的哪個線索使答案成立，一到兩句，只根據教材的解說。"
    )
    return {"prompt": prompt, "num_predict": 600, "format": _object(question=TEXT, explanation=TEXT),
            "fill": {"correct_choice": item["correct"], "wrong_choices": [{"choice": choice} for choice in wrong]}}


def check_question(question: dict) -> dict:
    """An independent answer: the check sees the question and the choices, not the key."""

    listed = "\n".join(f"{number}. {choice}" for number, choice in enumerate(question["choices"], 1))
    prompt = (
        "請審查下面這題選擇題。先逐一判斷每個選項放進題目後是否成立，再作答。\n"
        "可能有一個、多個或沒有任何選項成立，請照實判斷。\n\n"
        f"題目：{question['question']}\n{listed}\n\n"
        "欄位：\n"
        "choices：依序對四個選項各寫 reason（一句話）與 fits（放進題目是否成立）。\n"
        "answer：最正確的選項編號；沒有任何選項成立時寫 0。"
    )
    judged = {"type": "array", "items": _object(reason=TEXT, fits={"type": "boolean"}), "minItems": 4, "maxItems": 4}
    return {"prompt": prompt, "num_predict": 700, "format": _object(choices=judged, answer={"type": "integer"})}


# --- D. a hint before the second try


def hint(item: dict) -> dict:
    prompt = (
        "學習者答錯了下面這一題，馬上要再試一次。請給一個提示，幫助他自己想出答案。\n"
        f"{TAIWAN}\n\n"
        f"題目：{item['question']}\n選項：\n{_lines(item['choices'])}\n"
        f"學習者選了：{item['chosen']}\n正確答案（絕對不能透露）：{item['correct']}\n"
        f"教材的解說（不能照抄）：{item['rationale']}\n\n"
        "提示的寫法：請他回頭看題目中的某個詞句，並問他一個問題，讓他自己判斷。\n"
        "不可以寫出正確答案，不可以寫出它的意思、讀音或同義的說法，也不可以說剩下哪個選項。\n"
        "欄位 hint：一到兩句。"
    )
    return {"prompt": prompt, "format": _object(hint=TEXT), "num_predict": 300}


def clue(item: dict) -> dict:
    """The model only points at words of the question; the sentence around them is fixed."""

    prompt = (
        "學習者答錯了下面這一題，馬上要再試一次。請找出題目中最能決定答案的詞句，讓他再讀一次。\n\n"
        f"題目：{item['question']}\n選項：\n{_lines(item['choices'])}\n"
        f"學習者選了：{item['chosen']}\n正確答案：{item['correct']}\n教材的解說：{item['rationale']}\n\n"
        "欄位 clue：從題目原文一字不差地抄一段詞句，三到三十個字，不可以抄選項。"
    )
    return {"prompt": prompt, "format": _object(clue=TEXT), "num_predict": 120}


PROMPTS: dict[str, dict[str, Callable]] = {
    "answer": {"present": answer_and_rationale},
    "explain": {
        "present": explain_present,
        "contrast": lambda item: _contrast(item, with_rationale=True),
        "grounded": explain_grounded,
        "grounded-english": explain_grounded_in_english,
        "grounded-no-rationale": lambda item: explain_grounded(item, with_rationale=False),
        "contrast-no-rationale": lambda item: _contrast(item, with_rationale=False),
    },
    "group": {
        "one-call": group_in_one_call,
        "one-call-rotated-4": lambda folder, name, mistakes: group_in_one_call(folder, name, rotated(mistakes, 4)),
        "one-call-rotated-8": lambda folder, name, mistakes: group_in_one_call(folder, name, rotated(mistakes, 8)),
        "one-by-one": group_one_by_one,
    },
    "new-question": {"with-reasons": new_question, "same-choices": new_question_same_choices},
    "hint": {"question-back": hint, "clue": clue},
}
