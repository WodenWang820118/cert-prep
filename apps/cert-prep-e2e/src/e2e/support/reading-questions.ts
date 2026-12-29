// Questions about a text, as the service stores them from a printed paper: a long
// passage with three questions, a cloze text with two blanks, and one question
// whose passage was not read. All of it is made up for the tests.

/** Breaks each paragraph where a page of this width breaks its lines. */
function printed(paragraphs: readonly string[], width = 40): string {
  return paragraphs
    .flatMap((paragraph) => paragraph.match(new RegExp(`.{1,${width}}`, 'gu')))
    .join('\n');
}

export const longPassage = [
  '図書館の仕事をしていると、本を返しに来た人が、なかなか帰ろうとしない場面によく出会う。返却台に本を置いたあと、表紙をもう一度なでたり、最後のページを開き直したりする。急いでいる人でも、そのときだけは手がゆっくりになる。',
  'わたしは長いあいだ、それを名残惜しさ（注1）だと思っていた。読み終えた物語と別れるのがさびしいのだろう、と。ところが、ある常連の男性に聞いてみると、答えは少し違っていた。「忘れ物がないか、確かめているんです」と彼は言う。しおりやメモのことかと思ったら、そうではないらしい。本の中に自分の考えを置いてきてしまった気がする、というのである。',
  'その話を聞いてから、わたしは返却された本を棚に戻す前に、少しだけ開いてみるようになった。もちろん、そこに誰かの考えが書いてあるわけではない。しかし、よく開かれたページには癖がつき、本は自然にそこで開く。何人もの人が同じところで立ち止まったのだと分かる。それは線を引かれた文章よりも、ずっと静かで、しかもずっと正直な記録である。',
  '電子書籍には、この癖がつかない。便利さを思えば、つかなくて当然だし、わたし自身も旅行のときは電子書籍を使う。それでも、ときどき物足りなく感じるのは、画面のどこにも、前に読んだ人の気配がないからだ。同じ文章を読んでいるはずなのに、わたしはいつも最初の読者として扱われる。最初の読者であることは、自由であると同時に、少し心細い。',
  'では、紙の本のほうが優れているのかと問われれば、そうは思わない。大切なのは、読むという行為が、ひとりで行うものでありながら、ひとりでは完結しないということである。誰かが立ち止まった場所で、自分も立ち止まる。あるいは、誰もが通り過ぎた場所で、自分だけが足を止める。そのどちらを経験するにも、ほかの読者の足跡が要る。',
  '最近、わたしの図書館では、返却台の横に小さなノートを置いた。感想を書くためのものではない。書いてよいのは、立ち止まったページの番号だけである。はじめは誰も書かなかったが、ひと月ほどたつと、番号が少しずつ並びはじめた。理由は書かれていないので、番号だけを見ても何も分からない。それなのに、ノートを開いた人は、たいてい書架（注2）に戻って、その本を探しに行く。',
  '先日、例の男性もノートに番号を書いていった。忘れ物は見つかりましたか、と尋ねると、彼は笑って首を振った。「見つからないから、また借りるんですよ」。わたしはその番号のページを、まだ開いていない。',
  '（注1）名残惜しい：別れるのがつらく、心が残る様子',
  '（注2）書架：本を並べておく棚',
] as const;

export const clozePassage = [
  '朝の市場は、店が開く前がいちばんおもしろい。野菜を積んだ車が着くと、だれが合図をするでもなく、人が集まってくる。（41）、箱が開くころには、もう行列ができている。',
  '初めて来た人は、何を買えばよいのか迷うだろう。そんなときは、店の人に聞くのがいい。売りたいものではなく、自分が食べたいものを教えてくれる。それが市場という場所の（42）。',
] as const;

const reading = {
  item_kind: 'grouped_question',
  rationale_origin: 'learner',
  confidence: 1,
} as const;

const aboutTheLibrary = {
  ...reading,
  chunk_id: 'chunk-reading-1',
  citation_page: 2,
  group_key: 'page-2:group-10',
  group_prompt:
    '問題10 次の文章を読んで、後の問いに対する答えとして最もよいものを、1・2・3・4から一つ選びなさい。',
  passage: printed(longPassage),
};

const cloze = {
  ...reading,
  chunk_id: 'chunk-reading-0',
  citation_page: 1,
  group_key: 'page-1:group-7',
  group_prompt:
    '問題7 次の文章を読んで、文章全体の内容を考えて、41から42の中に入る最もよいものを、1・2・3・4から一つ選びなさい。',
  passage: printed(clozePassage),
};

/** In the order of the source. */
export const readingQuestions = [
  {
    ...cloze,
    id: 'question-blank-41',
    question: '（41）',
    choices: ['そのため', 'ところが', 'なぜなら', 'たとえば'],
    answer: 'そのため',
    rationale: '人が集まることが、行列の理由になっている。',
    source_excerpt: '41 1 そのため 2 ところが 3 なぜなら 4 たとえば',
    source_order: 50001,
    source_question_number: '41',
  },
  {
    ...cloze,
    id: 'question-blank-42',
    question: '42',
    choices: ['よさなのだ', 'はずがない', 'おそれがある', 'ところだった'],
    answer: 'よさなのだ',
    rationale: '市場をほめる文で終わる。',
    source_excerpt: '42 1 よさなのだ 2 はずがない 3 おそれがある 4 ところだった',
    source_order: 50002,
    source_question_number: '42',
  },
  {
    ...aboutTheLibrary,
    id: 'question-library-1',
    question: '男性が「忘れ物」と言っているものは何か。',
    choices: [
      '本を読みながら考えたこと',
      '本にはさんでおいたしおり',
      '返却台に置いてきたメモ',
      '図書館で借りた別の本',
    ],
    answer: '本を読みながら考えたこと',
    rationale: '「本の中に自分の考えを置いてきてしまった気がする」とある。',
    source_excerpt: '本の中に自分の考えを置いてきてしまった気がする、というのである。',
    source_order: 50003,
    source_question_number: '59',
  },
  {
    ...aboutTheLibrary,
    id: 'question-library-2',
    question: '筆者が電子書籍を物足りなく感じるのはなぜか。',
    choices: [
      'ほかの読者の気配が感じられないから',
      '旅行のときにしか使わないから',
      '文章に線を引くことができないから',
      '最初の読者になることができないから',
    ],
    answer: 'ほかの読者の気配が感じられないから',
    rationale: '「前に読んだ人の気配がないからだ」とある。',
    source_excerpt: '画面のどこにも、前に読んだ人の気配がないからだ。',
    source_order: 50004,
    source_question_number: '60',
  },
  {
    ...aboutTheLibrary,
    id: 'question-library-3',
    question: 'ノートについて、筆者が述べていることはどれか。',
    choices: [
      '番号だけでも、人を本のところへ向かわせる',
      '感想を書く人が、ひと月で大きく増えた',
      '番号の理由が書かれているので、役に立つ',
      '書架に戻らなくても、本の内容が分かる',
    ],
    answer: '番号だけでも、人を本のところへ向かわせる',
    rationale: '「その本を探しに行く」とある。',
    source_excerpt: 'ノートを開いた人は、たいてい書架に戻って、その本を探しに行く。',
    source_order: 50005,
    source_question_number: '61',
  },
  {
    ...reading,
    id: 'question-passage-missing',
    chunk_id: 'chunk-reading-3',
    citation_page: 4,
    group_key: 'page-4:group-13',
    group_prompt:
      '問題13 右のページは、市民講座の案内である。下の問いに対する答えとして最もよいものを一つ選びなさい。',
    passage: null,
    question: '山田さんが申し込める講座はいくつあるか。',
    choices: ['一つ', '二つ', '三つ', '四つ'],
    answer: '二つ',
    rationale: '曜日と時間が合う講座を数える。',
    source_excerpt: '山田さんが申し込める講座はいくつあるか。',
    source_order: 50006,
    source_question_number: '65',
  },
];
