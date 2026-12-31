from cert_prep_backend.source_library.domain.exam_content import (
    ContentProfile,
    QuestionItemKind,
    classify_exam_text,
    parse_jlpt_question_blocks,
)


def test_classifier_identifies_jlpt_vocabulary_single_questions() -> None:
    text = "1 Correct reading? 1 seikai 2 gotou 3 betsu 4 hoka"

    classification = classify_exam_text(text)
    blocks = parse_jlpt_question_blocks(text=text, page_number=2, chunk_index=0)

    assert classification.content_profile is ContentProfile.JLPT_VOCABULARY
    assert len(blocks) == 1
    assert blocks[0].source_order == 20_001
    assert blocks[0].source_question_number == "1"
    assert blocks[0].item_kind is QuestionItemKind.VOCABULARY_SINGLE
    assert blocks[0].group_key is None


def test_classifier_identifies_grouped_question_sets_with_prompt() -> None:
    text = (
        "Mondai 3 Choose the best word for each blank. "
        "12 Sentence with a blank? 1 alpha 2 beta 3 gamma 4 delta "
        "13 Another blank? 1 ichi 2 ni 3 san 4 yon"
    )

    classification = classify_exam_text(text)
    blocks = parse_jlpt_question_blocks(text=text, page_number=5, chunk_index=1)

    assert classification.content_profile is ContentProfile.JLPT_GROUPED
    assert [block.source_order for block in blocks] == [51_001, 51_002]
    assert [block.source_question_number for block in blocks] == ["12", "13"]
    assert {block.item_kind for block in blocks} == {QuestionItemKind.GROUPED_QUESTION}
    assert {block.group_key for block in blocks} == {"page-5:group-3"}
    assert blocks[0].group_prompt == "Mondai 3 Choose the best word for each blank."


def test_a_group_prompt_is_the_instruction_without_the_text_below_it() -> None:
    instruction = "問題10 次の文章を読んで、最もよいものを一つ選びなさい。"
    text = f"{instruction}\n駅前の図書館は夜も開く。\n52 なぜか。\n1 甲\n2 乙\n3 丙\n4 丁"

    (block,) = parse_jlpt_question_blocks(text=text, page_number=1)

    assert (block.group_prompt, block.stem) == (instruction, "なぜか。")


def test_a_group_of_several_passages_is_recognised_as_a_group() -> None:
    text = "問題8 次の(1)から(4)の文章を読んで、最もよいものを一つ選びなさい。\n46 なぜか。\n1 甲\n2 乙\n3 丙\n4 丁"

    assert classify_exam_text(text).content_profile is ContentProfile.JLPT_GROUPED


def test_parser_excludes_decorated_matching_page_footer_from_last_choice() -> None:
    for page_number, footer in ((16, "- 16 -"), (27, "― 27 ―")):
        text = (
            "48\n筆者はどのような人か。\n"
            "1 周囲に頼る人\n2 自分を知る人\n3 他者と話す人\n"
            f"4 自分で考える人\n{footer}"
        )

        blocks = parse_jlpt_question_blocks(text=text, page_number=page_number)

        assert len(blocks) == 1
        assert blocks[0].source_question_number == "48"
        assert blocks[0].choices[-1] == "4 自分で考える人"
        assert blocks[0].source_excerpt.endswith("4 自分で考える人")


def test_parser_accepts_dotted_questions_with_split_option_markers() -> None:
    text = (
        "57.仕事はどのような点で異なるか。\n"
        "1\n知識を重視する\n2\n経験を重視する\n"
        "3\n技術を重視する\n4\n人格を重視する\n"
        "58．学生たちにどう影響するか。\n"
        "1\n積極的に参加する\n2\n立場を理解する\n"
        "3\n一緒に作る\n4\n心を開く"
    )

    blocks = parse_jlpt_question_blocks(text=text, page_number=17)

    assert [block.source_question_number for block in blocks] == ["57", "58"]
    assert blocks[0].stem == "仕事はどのような点で異なるか。"
    assert blocks[0].choices == (
        "1 知識を重視する",
        "2 経験を重視する",
        "3 技術を重視する",
        "4 人格を重視する",
    )
    assert blocks[1].stem == "学生たちにどう影響するか。"
    assert blocks[1].choices == (
        "1 積極的に参加する",
        "2 立場を理解する",
        "3 一緒に作る",
        "4 心を開く",
    )
    assert classify_exam_text(text).content_profile is ContentProfile.JLPT_VOCABULARY


def test_parser_preserves_untyped_kana_between_numbered_questions() -> None:
    text = (
        "3\n記事の本文。\n\nきじ\nほんぶん\n\n"
        "57 内容はどれか。\n1 正しい\n2 誤り\n3 不明\n4 ほか\n\n"
        "ないよう\n\n"
        "58 理由はどれか。\n1 時間\n2 場所\n3 人\n4 方法"
    )

    blocks = parse_jlpt_question_blocks(text=text, page_number=18)

    assert [block.source_question_number for block in blocks] == ["57", "58"]
    assert [block.stem for block in blocks] == ["内容はどれか。", "理由はどれか。"]
    assert blocks[0].choices == ("1 正しい", "2 誤り", "3 不明", "4 ほか ないよう")
    assert blocks[1].choices == ("1 時間", "2 場所", "3 人", "4 方法")
    assert "きじ" not in blocks[0].source_excerpt
    assert "ないよう" in blocks[0].source_excerpt
    assert '"question_block_count": 2' in classify_exam_text(text).detail


def test_parser_does_not_borrow_options_after_a_missing_marker() -> None:
    for incomplete_choices in (
        "選択肢の番号がない。\n2 二番目\n3 三番目\n4 四番目",
        "1 一番目\n2 二番目\n番号のない三番目\n4 四番目",
    ):
        text = f"48 未完の問い。\n{incomplete_choices}\n49 完全な問い。\n1 甲\n2 乙\n3 丙\n4 丁"

        blocks = parse_jlpt_question_blocks(text=text, page_number=20)

        assert [block.source_question_number for block in blocks] == ["49"]
        assert blocks[0].stem == "完全な問い。"
        assert blocks[0].choices == ("1 甲", "2 乙", "3 丙", "4 丁")


def test_parser_reads_a_first_choice_whose_marker_was_lost() -> None:
    text = "48 問い。\n選択肢の番号がない\n2 二番目\n3 三番目\n4 四番目\n49 次の問い。\n1 甲\n2 乙\n3 丙\n4 丁"

    blocks = parse_jlpt_question_blocks(text=text, page_number=20)

    assert [block.source_question_number for block in blocks] == ["48", "49"]
    assert blocks[0].stem == "問い。"
    assert blocks[0].choices == ("1 選択肢の番号がない", "2 二番目", "3 三番目", "4 四番目")


def test_parser_preserves_numbers_that_are_not_confirmed_page_footers() -> None:
    text = "48 答えはどれか。\n1 甲\n2 乙\n3 丙\n4 第16章\n17"
    blocks = parse_jlpt_question_blocks(text=text, page_number=16)
    assert blocks[0].choices[-1] == "4 第16章 17"

    numeric_answer = "48 答えはどれか。\n1 14\n2 15\n3 17\n4\n16"
    blocks = parse_jlpt_question_blocks(text=numeric_answer, page_number=16)
    assert blocks[0].choices[-1] == "4 16"


def test_the_number_of_a_page_below_the_last_choice_is_no_part_of_it() -> None:
    question = "48 What do the visitors have to bring?\n1 a map\n2 a lamp\n3 a rope\n4 a coat"
    for text, page_number in (
        (f"{question}\n1", 1),
        (f"{question}\n4", 4),
        (f"{question}\n5", 5),
        (f"{question}\n16\n", 16),
        ("1.問い。\n(1) 甲\n(2) 乙\n(3) 丙\n(4) 丁\n1", 1),
    ):
        (block,) = parse_jlpt_question_blocks(text=text, page_number=page_number)
        assert block.choices[-1] in ("4 a coat", "4 丁")


def test_the_number_of_a_page_below_choices_in_columns_is_no_label() -> None:
    for choices, page_number in (
        ("1 Osk    2 Mur\n3 Fell   4 Tarn", 4),
        ("1 Osk  2 Mur  3 Fell  4 Tarn", 2),
        ("1 Osk  2 Mur  3 Fell  4 Tarn", 4),
    ):
        text = f"48 Where is the harbour of the island?\n{choices}\n{page_number}"
        (block,) = parse_jlpt_question_blocks(text=text, page_number=page_number)
        assert block.choices == ("1 Osk", "2 Mur", "3 Fell", "4 Tarn")
    # A digit in the text of a choice is no label: the text of choice 4 can be lost.
    text = "48 What is told?\n1 the lamp\n2 the key\n3 the 4 seasons\n4"
    assert parse_jlpt_question_blocks(text=text, page_number=4) == []


def test_a_question_that_names_a_listening_question_is_read() -> None:
    choices = "1 甲\n2 乙\n3 丙\n4 丁"
    for stem in ("質問 1 の答えとして正しいものはどれか。", "次のうち、\n1番 多いのはどれか。"):
        (block,) = parse_jlpt_question_blocks(text=f"48 {stem}\n{choices}", page_number=9)
        assert block.choices[-1] == "4 丁"
    for stem in ("1番", "質問 1", "3番 女の人が話しています。"):
        assert parse_jlpt_question_blocks(text=f"48 {stem}\n{choices}", page_number=9) == []


def test_a_choice_that_is_the_number_of_its_page_is_kept() -> None:
    text = "48 How many lamps are left?\n1 10\n2 5\n3 0\n4\n1"
    (block,) = parse_jlpt_question_blocks(text=text, page_number=1)
    assert block.choices == ("1 10", "2 5", "3 0", "4 1")
    (block,) = parse_jlpt_question_blocks(text=f"{text}\n\n1", page_number=1)
    assert block.choices == ("1 10", "2 5", "3 0", "4 1")
    text = "48 How many lamps are left?\n1 10\n2 5\n3 0\n4 1"
    (block,) = parse_jlpt_question_blocks(text=f"{text}\n1", page_number=1)
    assert block.choices[-1] == "4 1"


def test_where_the_last_line_can_be_text_or_the_page_number_there_is_no_question() -> None:
    for text, page_number in (
        ("48 問い。\n1 甲\n2 乙\n3 丙\n4 人数は\n16", 16),
        # The text of choice 4 was lost, or its label.
        ("48 問い。\n1 甲\n2 乙\n3 丙\n4\n16", 16),
        ("48 問い。\n1 甲\n2 乙\n3 丙\n4", 4),
        ("48 When?\n1 on Monday\n2 on Friday\n3 today\n4 on the evening of May\n4", 4),
        # The other choices end in a number, or the last one is open.
        ("48 Which one is about lamps?\n1 Chapter 13\n2 Chapter 14\n3 Chapter 15\n4 Chapter\n16", 16),
        ("48 Which one is about lamps?\n1 Room 9   2 Room 30\n3 Room 7   4 Room\n\n16\n", 16),
        ("48 次のうち正しいものはどれか。\n1 午前 13\n2 午前 14\n3 午前 15\n4 午前\n16", 16),
        ("48 下列哪一個選項是正確的？\n1 第 13 章\n2 第 14 章\n3 第 15 章\n4 人數是\n16", 16),
    ):
        assert parse_jlpt_question_blocks(text=text, page_number=page_number) == []


def test_parser_preserves_inline_kana_and_numeric_choice_text() -> None:
    text = "48 どれか。\n1 12人のほか\n2 23人のなか\n3 34人のそば\n4 45人のため"
    blocks = parse_jlpt_question_blocks(text=text, page_number=16)
    assert len(blocks) == 1
    assert blocks[0].choices == ("1 12人のほか", "2 23人のなか", "3 34人のそば", "4 45人のため")


def test_parser_preserves_untyped_kana_paragraph_in_question() -> None:
    text = "48 問いの本文。\n\nよみ\n\n1 甲\n2 乙\n3 丙\n4 丁"
    blocks = parse_jlpt_question_blocks(text=text, page_number=16)
    assert len(blocks) == 1
    assert blocks[0].stem == "問いの本文。 よみ"


def test_parser_preserves_untyped_kana_with_crlf_and_space_only_blank_lines() -> None:
    text = "記事。\r\n \r\nキジ\r\n \r\n48 問い。\r\n1 甲\r\n2 乙\r\n3 丙\r\n4 丁\r\n \r\nよみ"
    blocks = parse_jlpt_question_blocks(text=text, page_number=16)
    assert len(blocks) == 1
    assert blocks[0].source_question_number == "48"
    assert blocks[0].choices[-1] == "4 丁 よみ"


def test_parser_preserves_decimal_in_last_choice() -> None:
    blocks = parse_jlpt_question_blocks(
        text="48 問い。\n1 甲\n2 乙\n3 丙\n4 全体の 1.5倍にする", page_number=16
    )
    assert blocks[0].choices[-1] == "4 全体の 1.5倍にする"


def test_parser_preserves_wrapped_quantity_in_choice() -> None:
    blocks = parse_jlpt_question_blocks(
        text="48 問い。\n1 来場者は\n16人です。\n2 乙\n3 丙\n4 丁", page_number=16
    )
    assert len(blocks) == 1
    assert blocks[0].choices[0] == "1 来場者は 16人です。"


def test_parser_preserves_untyped_kana_paragraphs_in_stem_and_choices() -> None:
    for position in ("stem", "c1", "c4"):
        parts = {"stem": "問い。", "c1": "第一", "c4": "第四"}
        parts[position] = "前半\n\nあいうえお\n\n後半"
        text = f"55 {parts['stem']}\n1 {parts['c1']}\n2 第二\n3 第三\n4 {parts['c4']}"

        blocks = parse_jlpt_question_blocks(text=text, page_number=16)

        assert len(blocks) == 1
        assert blocks[0].stem == " ".join(parts["stem"].split())
        assert blocks[0].choices[0] == "1 " + " ".join(parts["c1"].split())
        assert blocks[0].choices[-1] == "4 " + " ".join(parts["c4"].split())
        assert '"question_block_count": 1' in classify_exam_text(text).detail


def test_a_question_belongs_to_the_instruction_above_it() -> None:
    choices = "1 甲\n2 乙\n3 丙\n4 丁"
    passage = "問題8 次の文章を読んで、最もよいものを一つ選びなさい。"
    words = "問題9 次の言葉の使い方として最もよいものを一つ選びなさい。"
    for last, instruction in ((words, words), ("問題9 言葉の使い方", "問題9 言葉の使い方")):
        text = f"45 どれか。\n{choices}\n{passage}\n図書館の話。\n46 なぜか。\n{choices}\n{last}\n47 貸出\n{choices}"

        above, reading, word = parse_jlpt_question_blocks(text=text, page_number=1)

        assert (reading.group_key, reading.group_prompt) == ("page-1:group-8", passage)
        assert reading.item_kind is QuestionItemKind.GROUPED_QUESTION
        for block in (above, word):
            assert (block.group_key, block.group_prompt) == (None, None)
            assert block.item_kind is QuestionItemKind.VOCABULARY_SINGLE
        assert word.section_instruction == instruction


def test_the_text_of_a_question_opens_no_group_and_belongs_to_no_instruction() -> None:
    choices = "1 near\n2 far\n3 high\n4 low"
    text = f"Mondai 9 Vocabulary\n47 Which word would you choose for the blank?\n{choices}"
    (block,) = parse_jlpt_question_blocks(text=text, page_number=1)
    assert (block.item_kind, block.group_prompt) == (QuestionItemKind.VOCABULARY_SINGLE, None)

    passage = "問題8 次の文章を読んで、最もよいものを一つ選びなさい。"
    text = (
        f"{passage}\n図書館の話。\n46 筆者は何をするか。\n1 問題1を解く\n2 本を読む\n3 帰る\n4 寝る\n"
        f"47 最もよいものを選びなさい。\n{choices}\n48 なぜか。\n{choices}"
    )
    blocks = parse_jlpt_question_blocks(text=text, page_number=1)
    assert {block.group_prompt for block in blocks} == {passage}
    assert blocks[-1].source_question_number == "48"


def test_a_section_reference_in_a_choice_leaves_the_next_question_in_its_group() -> None:
    passage = "問題6 次の文章を読んで、答えを選びなさい。"
    words = "問題7 適切な言葉を選びなさい。"
    text = (
        f"{passage}\n先生は黒板に文章を書いた。\n"
        "31 先生は何を書いたか。\n1 問題1の本文\n2 日付\n3 天気\n4 名前\n"
        "32 どこに書いたか。\n1 紙\n2 黒板\n3 机\n4 窓\n"
        f"{words}\n33 曇り\n1 春\n2 夏\n3 秋\n4 冬"
    )

    first, second, word = parse_jlpt_question_blocks(text=text, page_number=4)

    assert first.choices[0] == "1 問題1の本文"
    for block in (first, second):
        assert (block.group_key, block.group_prompt) == ("page-4:group-6", passage)
        assert block.section_instruction == passage
    assert (word.group_key, word.section_instruction) == (None, words)
    assert classify_exam_text(text).content_profile is ContentProfile.JLPT_GROUPED


def test_a_choice_can_quote_a_whole_instruction_without_opening_a_group() -> None:
    passage = "問題6 次の文章を読んで、答えを選びなさい。"
    text = (
        f"{passage}\n先生の話。\n31 何と言ったか。\n"
        "1 問題1の答えを選びなさい。\n2 座ってください。\n3 書いてください。\n4 読みなさい。\n"
        "32 どこで話したか。\n1 駅\n2 家\n3 教室\n4 公園"
    )
    first, second = parse_jlpt_question_blocks(text=text, page_number=4)

    assert first.choices[0] == "1 問題1の答えを選びなさい。"
    assert (second.group_key, second.section_instruction) == ("page-4:group-6", passage)


def test_a_new_group_can_follow_the_last_choice_on_the_same_line() -> None:
    first = "Mondai 3 Choose a word for each blank."
    second = "Mondai 4 Choose a title for the passage."
    text = (
        f"{first} 12 Which word fits? 1 問題1の答え 2 far 3 high 4 low "
        f"{second} 13 Which title fits? 1 Sun 2 Rain 3 Snow 4 Wind"
    )

    before, after = parse_jlpt_question_blocks(text=text, page_number=4)

    assert (before.group_key, before.group_prompt) == ("page-4:group-3", first)
    assert (after.group_key, after.group_prompt) == ("page-4:group-4", second)


def test_time_chunk_questions_follow_their_chunk_and_group_by_chunk() -> None:
    # A recording's chunk has no page: its questions order by chunk (as page 0) and a
    # question group is keyed by the chunk, never by a page it does not have.
    text = (
        "Mondai 3 Choose the best word for each blank. "
        "12 Sentence with a blank? 1 alpha 2 beta 3 gamma 4 delta "
        "13 Another blank? 1 ichi 2 ni 3 san 4 yon"
    )

    blocks = parse_jlpt_question_blocks(text=text, page_number=None, chunk_index=4)

    assert [block.source_order for block in blocks] == [4_001, 4_002]
    assert {block.group_key for block in blocks} == {"chunk-4:group-3"}
