"""Invented papers without a numbered instruction: which of their questions stand below a text."""

from __future__ import annotations

import pytest

from cert_prep_backend.source_library.domain.exam_pages import ExamPage
from cert_prep_backend.source_library.domain.exam_unread_texts import questions_without_instruction

GARDEN_ZH = (
    "社區的屋頂菜園每週三開放，住戶可以帶自己的水壺上去澆水，但是不能摘別人種的番茄。\n"
    "如果當天下雨，菜園就不開放，管理員會在電梯旁邊的白板上寫明下一次開放的日期。"
)
FERRY_JA = (
    "島へ渡る船は一日に二便しかないので、朝の便に乗り遅れると夕方まで港で待つことになる。\n"
    "待合室には本棚があり、島の人が読み終えた本を置いていく。急がない旅も悪くないと思った。"
)
KITE_EN = (
    "The kite club meets on the hill behind the school every Sunday. New members borrow a kite\n"
    "for the first month and build their own one later. Nobody flies a kite when the red flag is up."
)
CHOICES = "(1) 星期三\n(2) 星期四\n(3) 星期五\n(4) 星期六"
LETTERS = "(A) shut\n(B) noisy\n(C) square\n(D) purple"


def _about_a_text(*pages: str) -> list[int]:
    """The numbers of the questions that are about a text."""

    return [question.number for question in _questions(*pages) if question.is_about_a_text]


def _questions(*pages: str):
    return questions_without_instruction(
        [ExamPage(number, number - 1, text) for number, text in enumerate(pages, 1)]
    )


@pytest.mark.parametrize(
    "page",
    [
        f"屋頂菜園\n{GARDEN_ZH}\n1.菜園哪一天開放？\n{CHOICES}\n2.下雨時怎麼辦？\n{CHOICES}",
        f"(2)\n{FERRY_JA}\n1\n船は一日に何便あるか。\n1 一便\n2 二便\n3 三便\n4 四便\n"
        "2 筆者はどう思ったか。\n1急ぎたい\n2急がない\n3帰りたい\n4怒っている",
        f"{KITE_EN}\n1. When does the club meet?\n{LETTERS}\n"
        "2. Who borrows a kite?\nA. Teachers\nB. New members\nC. Nobody\nD. Parents",
    ],
)
def test_all_questions_below_a_text_are_about_it(page: str) -> None:
    assert _about_a_text(page) == [1, 2]


def test_the_questions_on_the_next_page_are_about_the_text_too() -> None:
    first = f"{GARDEN_ZH}\n1.菜園哪一天開放？\n{CHOICES}"
    second = f"2.下雨時怎麼辦？\n{CHOICES}\n3.誰寫白板？\n{CHOICES}"

    assert _about_a_text(first, second) == [1, 2, 3]


def test_a_text_that_starts_on_the_page_before_its_questions_counts() -> None:
    question = f"6.菜園哪一天開放？\n{CHOICES}"

    assert _about_a_text(GARDEN_ZH, question) == [6]
    assert _about_a_text(
        f"5.今天星期幾？\n{CHOICES}\n閱讀測驗\n{GARDEN_ZH}\n{GARDEN_ZH}", question
    ) == [6]


def test_what_stands_on_the_pages_before_the_first_question_can_be_the_introduction() -> None:
    assert _about_a_text(GARDEN_ZH, f"1.今天星期幾？\n{CHOICES}\n2.明天呢？\n{CHOICES}") == []


def test_questions_below_a_numbered_instruction_are_left_to_the_reader_of_the_passages() -> None:
    page = f"問題10 次の文章を読んで、答えを一つ選びなさい。\n{FERRY_JA}\n50 何便か。\n1 一\n2 二\n3 三\n4 四"

    assert _questions(page) == ()
    assert _questions(page, "51 どこか。\n1 島\n2 港\n3 山\n4 川") == ()


@pytest.mark.parametrize(
    "above",
    [
        # Titles, however long they are together.
        "Lakeside Certificate: Bridges, Ropes,\nand Safe Ladders for Working above\nthe Ground in Wind, Rain and Snow",
        "英語科期中練習：詞彙與克漏字\n班級：＿＿ 座號：＿＿ 姓名：＿＿＿＿＿＿",
        "Name: ______________ Class: ________ Date: ________ Student number: ____________________.",
        # Directions in other words.
        "一、詞彙：請依各題句意，選出最適當的一個答案。每題兩分，答錯不倒扣，請把答案寫在答案卷上。",
        "Choose the best answer for each question. You have forty minutes for the whole exam.\n"
        "Mark your answers on the sheet with a soft pencil.",
        "この試験は三十分です。答えは解答用紙に書きなさい。正しいものを四つの中から選びなさい。",
        # Directions that go on without a word of their own.
        "一、詞彙\n請依各題句意，選出最適當的字詞。請使用黑色的筆書寫清楚，並把個人物品放在教室前方，"
        "不得帶書本或電子設備進入座位，也不可以向旁邊的人借用任何文具，違者一律請出教室。",
        "Choose the best word for each gap. Write with a black pencil and keep your bag under the\n"
        "chair. Nobody may leave the room during the first half hour, and phones stay switched off.",
        # One sentence is no text.
        "次の文を読んで、正しい言葉を選びなさい。",
        # Too short.
        "屋頂菜園每週三開放。",
    ],
)
def test_titles_forms_and_directions_are_no_text(above: str) -> None:
    assert _about_a_text(f"{above}\n1. The door is\n{LETTERS}\n2. The sky is\n{LETTERS}") == []


@pytest.mark.parametrize(
    "directions",
    [
        "一、詞彙：請根據上下文意，選出最適當的答案。",
        "請依據下文意，選出最適當的詞語填入空格。",
        "依文意選出最適當的詞語。每小題四分，共四十分，寫錯字或字跡看不清楚時，該小題不給分。",
        "二、請讀完句子後，根據上文與下文的意思，選出最恰當的一個。",
        "根據課文內容，選出正確的字詞。",
        "請根據對話的情境，選出最適當的回應。",
        "請在每一個空格中填入最合適的字詞，不必抄寫句子。寫完之後把筆放在桌上，等老師收回紙張再離開座位，不要和旁邊的人說話。",
        "下列每個句子都有一處錯誤，請把它圈起來並改正。改正的字要寫在右邊的方格裡，字跡要端正，塗改過的地方請再寫一次。",
        "請寫出括號內國字的注音，或注音的國字。每格一分，寫得太潦草的不給分，寫在格子外面的也不給分，請先檢查一遍再交出來。",
        "请根据上下文，选出最恰当的词语。",
        "Read the sentence and circle the letter of the best answer.",
        "Read each sentence and write the letter of the missing word on the line.",
        "Choose the word that fits best according to the text of the sentence.",
        "Based on the context, pick the word that completes each sentence.",
        "Read the conversation in each item and pick the best reply.",
        "Fill in each blank with one word from the box. Every word is used once, and two words are\n"
        "left over at the end. Capital letters are needed only at the beginning.",
        "Complete the sentences below. Use the form of the verb that is given in brackets, and do\n"
        "not change the other words. Contractions count as one word.",
        "Look at the underlined part of each line. Pick the one that sounds different from the\n"
        "others, and write it on the right. Say the words quietly if that helps you.",
        "You have twenty minutes for this part. Use a soft pencil, and keep your papers face down\n"
        "until the bell rings. When you have finished, check your work and wait quietly.",
        "次の文を読んで、（　）に入る言葉を一つ選びなさい。",
        "文脈から考えて、下線の言葉の意味に合うものを選んでください。",
        "（　）の中に、最もよい言葉を入れなさい。同じ言葉を二度使ってはいけません。"
        "漢字で書けるものは漢字で書き、読みにくい字は書き直しなさい。",
        "下線の言葉の読み方を、ひらがなで書いてください。鉛筆を使い、線の外に出ないように書いてください。"
        "まちがえたときは、消しゴムできれいに消してください。",
        "例のように、線の上に合う言葉を入れてください。時間は十分です。早く終わった人は静かに待ってください。"
        "辞書や携帯電話は、かばんの中にしまってください。",
        # A box of words.
        "ladder  lamp  workshop  garden  shelf  market  baker  saw  notebook  corner\n"
        "bridge  winter  morning  clerk  neighbour  blanket  whistle  kettle  carpet\n"
        "window  button  pocket  basket  hammer  candle  mirror  ribbon  orchard",
        # Long ones, which open as directions.
        "請把每一行裡不同類的那個字找出來，寫在右邊的格子裡。先看清楚第一行的例子，再開始寫。"
        "寫完以後自己檢查一遍，把椅子靠好，安靜地離開教室，不要打擾還在寫的人。",
        "Match each word on the left with its opposite on the right. Draw a straight line between\n"
        "them with a ruler. Every word has one partner only, so look at all of them before you\n"
        "begin, and leave the hard ones for the end. The clerk of the hall brings more paper.",
        # Hardly a word of the rule; they are shorter than a text.
        "仔細閱讀每一個句子，根據前後文判斷空格處應該使用的連接詞，然後把代號寫下來，不能把整個句子重"
        "新抄一次。",
        "下面的句子裡有空格，從方框中挑出合適的字詞，每個字詞只能使用一次，用過的字詞可以先畫掉，方便"
        "檢查自己有沒有漏掉。",
        "本部分共有十五個句子，每個句子缺少一個字詞。句子下方有四個字詞，標示為 A、B、C、D，其中"
        "只有一個字詞能使句子完整。",
        "In this section each line has a gap. Below it are four words, and only one of them "
        "belongs in the gap. Write its letter on the sheet.",
        "There are twenty items in this part. Each is worth two points, and nothing is taken off "
        "for a wrong guess.",
        "第一部は文字と語彙の問題です。二十分以内に終わらせてください。終わったら、次の部に進まず、静"
        "かに見直しをしてください。",
        "並べ替えて正しい文を作り、★のところに入る番号を書くこと。鉛筆の色は黒に限る。消したところは"
        "きれいにしておくこと。早く終わっても席を立たないこと。",
        "三、改寫句型：把前後兩句合併成一句，不可改變原來的意思，標點符號也要寫清楚，字數不限，但是不"
        "能漏掉任何一個重要的字。",
        "選一選：哪一個字的讀音和其他三個不一樣？把那個字的號碼寫在左邊的橫線上，寫好以後念一遍給自己"
        "聽，再往下寫。",
        "本大題為單一選擇，錯一格倒扣三分之一，全部空白則不扣分；監考老師不回答與內容有關的問題，請自"
        "行判斷。",
        "Error correction. One of the four parts marked A to D is wrong. Find it and copy its "
        "letter. You do not need to correct it.",
        "Synonyms. Which of the four choices means nearly the same as the word in bold? Only one "
        "choice is right each time.",
        "Directions: Below each unfinished line you will see four choices. Take the one that "
        "finishes it best and blacken the oval.",
        "助詞の使い方が正しいものはどれでしょう。正しいものの記号をアからエの中から選び、答えの欄に記"
        "してください。漢字は使わなくてもかまいません。",
        "漢字の読みを答えよ。送り仮名も含めて正しく書くこと。一字でも違えば点は与えない。時間が余って"
        "も途中で部屋を出てはならない。",
        "仲間はずれの言葉を一つ見つけて、その番号に丸をつけましょう。わからないときは飛ばして、あとで"
        "戻ってきてもいいです。",
    ],
)
def test_ordinary_directions_of_words_and_grammar_are_no_text(directions: str) -> None:
    page = f"{directions}\n1. The door is\n{LETTERS}\n2. The sky is\n{LETTERS}"

    assert _about_a_text(page) == []


def test_directions_above_a_text_do_not_hide_it() -> None:
    page = f"Choose the best answer for each question.\n{KITE_EN}\n1. When does it meet?\n{LETTERS}"

    assert _about_a_text(page) == [1]


@pytest.mark.parametrize(
    "instruction",
    [
        "二、克漏字：請閱讀下列短文，選出最適當的答案。",
        "Questions 11 and 12 refer to the following notice.",
        "Part B: Read the passage and choose the best answer.",
        "次の文章を読んで、質問に答えなさい。",
    ],
)
def test_an_instruction_to_read_a_text_tells_that_there_is_one(instruction: str) -> None:
    page = (
        f"10. The sky is\n{LETTERS}\n{instruction}\n11. What is it?\n{LETTERS}\n12. Why?\n{LETTERS}"
    )

    assert _about_a_text(page) == [11, 12]


@pytest.mark.parametrize(
    "between",
    [
        "二、詞彙",
        "第二部分 詞彙",
        "第二部分詞彙",
        "Part 2 Vocabulary",
        "Part 2 詞彙",
        "Part 2語彙",
        "請依各題句意，選出最適當的答案。",
        "Choose the best word.",
    ],
)
def test_another_part_or_instruction_ends_the_text(between: str) -> None:
    page = f"{KITE_EN}\n1. When does it meet?\n{LETTERS}\n{between}\n2. The door is\n{LETTERS}"

    assert _about_a_text(page) == [1]


def test_numbers_that_start_again_end_the_text() -> None:
    page = f"{KITE_EN}\n1. When?\n{LETTERS}\n2. Who?\n{LETTERS}\nWords\n1. The door is\n{LETTERS}"

    assert [question.is_about_a_text for question in _questions(page)] == [True, True, False]


def test_a_second_text_has_its_questions_too() -> None:
    page = f"{KITE_EN}\n1. When does it meet?\n{LETTERS}\n" + "\n".join(
        [
            "The lake freezes every winter, and the children skate there after school.",
            "Last year the ice was thin until January, so the town put up a fence.",
            "A guard measured the ice every morning and wrote the number on a board.",
            "The fence came down when the ice was as thick as a brick.",
            "On the first evening the whole town came to the lake with lamps and soup.",
            f"1. What did the guard measure?\n{LETTERS}",
        ]
    )

    assert [question.is_about_a_text for question in _questions(page)] == [True, True]


def test_the_end_of_a_choice_over_the_page_is_no_text() -> None:
    first = "1. What does the rule allow?\nA. Nothing\nB. A bell\nC. A lamp\nD. A lamp that hangs behind"
    second = (
        "the door of the workshop and is switched off by the last person who leaves the building,\n"
        "whether that is the clerk, the owner of the saw or somebody who only came for a ladder.\n"
        f"2. The door is\n{LETTERS}"
    )

    assert _about_a_text(first, second) == []


@pytest.mark.parametrize(
    "last",
    [
        # Two sentences.
        "(D) Leave the building at once.\nGo to the south yard and wait until the head clerk counts "
        "everyone on the list and gives the signal,\nwhich can take a quarter of an hour, and only then "
        "come back to the workshop.",
        # Its lines are narrower than the stem.
        "(D) the clerk who keeps the key of the workshop and the key\n"
        "of the garden behind the house, where the green saw hangs,\n"
        "and of the shed, where nobody goes in the evening without\n"
        "a lamp and without a word to the owner on the third floor.",
    ],
)
@pytest.mark.parametrize("is_over_the_page", [False, True])
def test_a_last_choice_can_have_several_lines(last: str, is_over_the_page: bool) -> None:
    question = (
        "1. Who has to be asked before anybody takes a saw, a lamp or a ladder home for the weekend?\n"
        f"(A) Nobody.\n(B) The baker.\n(C) A neighbour.\n{last}"
    )
    following = f"2. The sky is\n{LETTERS}"
    first, end = question.split("\n(D)")[0], question.split("\n(D)")[1]
    opening, rest = end.split("\n", 1)

    if is_over_the_page:
        assert _about_a_text(f"{first}\n(D){opening}", f"{rest}\n{following}") == []
    else:
        assert _about_a_text(f"{question}\n{following}") == []


def test_the_number_of_the_page_can_stand_below_such_a_choice() -> None:
    first = "1. What is it?\nA. Nothing\nB. A bell\nC. A lamp\nD. A lamp that hangs behind\nPage 1"
    second = (
        "the door of the workshop and is switched off by the last person who leaves the building,\n"
        "whether that is the clerk, the owner of the saw or somebody who only came for a ladder.\n"
        f"2. The door is\n{LETTERS}"
    )

    assert _about_a_text(first, second) == []


def test_a_text_below_choices_with_points_counts() -> None:
    choices = "1. shut\n2. noisy\n3. square\n4. purple"
    page = f"{choices}\n{KITE_EN}\n6. When does the club meet?\n{choices}"

    assert _about_a_text(page) == [6]


def test_a_stem_that_goes_on_over_the_page_is_no_text() -> None:
    first = f"1. The door is\n{LETTERS}\n2. The workshop keeps every tool for one week. A tool that"
    second = (
        "nobody asks for goes back to its owner. The owner of the green saw lives on the third floor.\n"
        f"Where does the green saw go?\n{LETTERS}\n3. The sky is\n{LETTERS}"
    )

    assert _about_a_text(first, second) == []


def test_the_long_stem_of_a_question_is_no_text() -> None:
    page = (
        "7. The workshop counts a loan as late when the tool comes back after more than\n"
        "20 days. The saw was lent on Monday and came back on the next Friday. Is that\n"
        f"9 days too late?\n{LETTERS}\n8. The sky is\n{LETTERS}"
    )

    assert [(q.number, q.is_about_a_text) for q in _questions(page)] == [(7, False), (8, False)]


def test_the_number_of_a_question_is_not_one_of_its_stem() -> None:
    page = (
        f"{KITE_EN}\n6. When does the club meet?\n{LETTERS}\n"
        f"7. The club lends a kite for a trial of\n9 days. Is that true?\n{LETTERS}\n"
        f"8. Who borrows a kite?\n{LETTERS}"
    )

    assert _about_a_text(page) == [6, 7, 8]


def test_a_line_of_the_stem_can_start_with_the_number_of_its_question() -> None:
    page = (
        f"6. The door is\n{LETTERS}\n"
        "7. The workshop lends every saw to members for a trial period. If a saw comes back after\n"
        f"7 days, the clerk writes a note on the card. Is that true?\n{LETTERS}\n8. The sky is\n{LETTERS}"
    )

    assert [(q.number, q.is_about_a_text) for q in _questions(page)] == [
        (6, False),
        (7, False),
        (8, False),
    ]


def test_the_number_of_the_only_question_of_a_page_is_the_printed_one() -> None:
    page = (
        "9. The clerk counts a loan as useful only when it covers both the saw and the lamp for\n"
        f"90 days. Monday covers both. The owner agrees. Which loan is useful?\n{LETTERS}"
    )

    assert [(q.number, q.is_about_a_text) for q in _questions(page)] == [(9, False)]


def test_the_number_of_a_note_that_goes_on_in_the_next_line_is_none_of_a_question() -> None:
    choices = "1急ぎたい\n2急がない\n3帰りたい\n4怒っている"
    page = f"{FERRY_JA}（注\n3）港は町から遠い。\n53筆者はどう思ったか。\n{choices}\n54何を読むか。\n{choices}"

    assert _about_a_text(page) == [53, 54]
    # Below the last question no other number tells which one it is.
    assert _about_a_text(f"52いつか。\n{choices}\n" + page.partition("\n54")[0]) == [53]


@pytest.mark.parametrize(
    "letters",
    [
        "(A) shut  (B) noisy  (C) square  (D) purple",
        "(A)shut(B)noisy(C)square(D)purple",
        "（Ａ）shut　（Ｂ）noisy　（Ｃ）square　（Ｄ）purple",
        "A. shut  B. noisy\nC. square  D. purple",
    ],
)
def test_letters_in_one_line_are_choices_too(letters: str) -> None:
    page = f"1. The door is\n{letters}\n{KITE_EN}\n{KITE_EN}\n2. When does it meet?\n{letters}"

    assert _about_a_text(page) == [2]


def test_a_question_and_its_letters_can_stand_in_one_line() -> None:
    choices = "(A) shut (B) noisy (C) square (D) purple"

    assert _about_a_text(f"{KITE_EN}\n1. The kite is {choices}\n2. The hill is {choices}") == [1, 2]


@pytest.mark.parametrize("end", ["", "\n", "\n第1頁"])
def test_a_text_at_the_top_of_a_page_is_whole_below_a_short_choice(end: str) -> None:
    first = f"1.住戶可以帶什麼上去屋頂菜園澆水？\n{CHOICES}{end}"

    assert _about_a_text(first, f"{GARDEN_ZH}\n2.菜園哪一天開放？\n{CHOICES}") == [2]


@pytest.mark.parametrize("above", ["", f"5. The door is\n{LETTERS}\n"])
def test_a_dialogue_is_a_text(above: str) -> None:
    page = above + (
        "A: Have you seen the new roof garden on top of the building?\n"
        "B: Yes, it opens every Wednesday, and you may bring a can for water.\n"
        "A: What happens when it rains?\nB: Then it stays closed.\n"
        f"6. When does the garden open?\n{LETTERS}"
    )

    assert _about_a_text(page) == [6]


def test_a_question_whose_choices_have_no_labels_is_no_text() -> None:
    page = (
        f"1. The door is\n{LETTERS}\n"
        "2. The workshop keeps every tool for one week. What happens to the green saw then?\n"
        "It goes back to its owner on the third floor.\nIt is sold at the market.\n"
        "The clerk puts it into the box behind the door and writes a note.\n"
        "The next person on the list gets it, and the owner is told by a note.\n"
        f"It stays where it is until somebody asks for it.\n3. The sky is\n{LETTERS}"
    )

    assert _about_a_text(page) == []


def test_such_a_question_above_numbers_that_start_again_is_no_text() -> None:
    page = (
        f"8. The door is\n{LETTERS}\n9. The workshop keeps every tool for one week.\n"
        "The owner of the green saw lives on the third floor and comes home late in the evening.\n"
        "What happens to the saw?\nIt goes back.\nIt is sold.\nIt stays.\n"
        f"1. The sky is\n{LETTERS}\n2. The hall is\n{LETTERS}"
    )

    assert _about_a_text(page) == []


def test_questions_whose_first_choices_have_no_labels_are_no_text() -> None:
    page = "5 The kite is\n1 red\n2 blue\n3 green\n4 gone\n" + "\n".join(
        f"{sentence}\nshut 2 noisy\n3 square\n4 purple"
        for sentence in [
            "After the rain the door of the workshop was closed for a week.",
            "Nobody could open the window beside the lamp without a ladder.",
            "The clerk came late in the evening and had lost the green key.",
        ]
    )

    assert _about_a_text(f"{page}\n9 The hall is\n1 shut\n2 noisy\n3 square\n4 purple") == []


def test_a_question_whose_number_was_lost_is_no_text() -> None:
    choices = "1 It is sold.\n2 It is lent again.\n3 It stays.\n4 It goes back."
    page = (
        f"5 What happens to the blue saw?\n{choices}\n"
        "The workshop keeps every tool for one week.\nThen the owner may fetch it.\n"
        "The owner of the green saw lives on the third floor and comes home late.\n"
        "The clerk has written a note to the owner and left it at the door.\n"
        "Nobody has come for the saw yet, and the shelf is needed for ladders.\n"
        f"What happens to the green saw?\n{choices}\n7 What happens to the lamp?\n{choices}"
    )

    assert [(q.number, q.is_about_a_text) for q in _questions(page)] == [(5, False), (7, False)]


def test_choices_whose_labels_were_lost_are_no_text() -> None:
    page = (
        "1. What happens to the green saw?\nA. sold\nB. lent again\n"
        "It goes back to the owner, who lives on the third floor\n"
        "of the old house beside the workshop and has two dogs.\n"
        "It stays on the shelf until somebody asks for it at noon,\n"
        "when the workshop is open, and writes a note to the clerk,\n"
        "who keeps all notes of the year in a box behind the door\n"
        "of the hall and reads them aloud on the first day of the week.\n"
        f"2. The sky is\n{LETTERS}"
    )

    assert _about_a_text(page) == []


def test_an_introduction_above_a_whole_paper_is_no_text() -> None:
    questions = "\n".join(f"{number}. Word {number} is\n{LETTERS}" for number in range(1, 21))

    assert _about_a_text(f"{KITE_EN}\n{questions}") == []
