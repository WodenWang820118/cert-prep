import { passageParagraphs } from './passage-paragraphs';

describe('passageParagraphs', () => {
  it('joins the lines the page broke, and keeps a line that is not full', () => {
    expect(
      passageParagraphs(
        [
          '庭の話',
          '朝の庭には、だれもいない時間がある。水をまくと',
          '土のにおいがして、葉の先から順に光りはじめる。',
          'それを見ている。',
          '昼になると、鳥が来る。',
        ].join('\n'),
      ),
    ).toEqual([
      '庭の話',
      '朝の庭には、だれもいない時間がある。水をまくと土のにおいがして、葉の先から順に光りはじめる。それを見ている。',
      '昼になると、鳥が来る。',
    ]);
  });

  it('puts the mark of a note back into its sentence, and each note on its own', () => {
    expect(
      passageParagraphs(
        [
          '山の上には庭師と呼ばれる人が住んでいて、ふもとの',
          '（注1）',
          '村まで下りてくることは、めったにないという。',
          '（注1）庭師：木の枝を切り、庭の形を整える人',
          '（注2）ふもと：山の下のほう',
        ].join('\n'),
      ),
    ).toEqual([
      '山の上には庭師と呼ばれる人が住んでいて、ふもとの（注1）村まで下りてくることは、めったにないという。',
      '（注1）庭師：木の枝を切り、庭の形を整える人',
      '（注2）ふもと：山の下のほう',
    ]);
  });

  it('goes on after a line that breaks at the mark of a note', () => {
    expect(
      passageParagraphs(
        [
          '読み終えた人は、もう一度だけ暗くて静かな書架',
          '（注2）に戻って、同じ本を探しはじめる。その本は（',
          '注3）見つからない。',
        ].join('\n'),
      ),
    ).toEqual([
      '読み終えた人は、もう一度だけ暗くて静かな書架（注2）に戻って、同じ本を探しはじめる。その本は（注3）見つからない。',
    ]);
  });

  it('separates words in Latin letters', () => {
    expect(
      passageParagraphs(
        'Nobody is in the garden in the early morning,\nbefore the birds come down.\nThen it is loud.',
      ),
    ).toEqual([
      'Nobody is in the garden in the early morning, before the birds come down.',
      'Then it is loud.',
    ]);
  });

  it.each([
    ['paragraphs somebody typed', ['あ'.repeat(90), 'い'.repeat(89)]],
    ['a list of short lines', ['月曜日：書道', '火曜日：茶道', '水曜日：花']],
  ])('leaves %s as they are', (_, lines) => {
    expect(passageParagraphs(lines.join('\n\n'))).toEqual(lines);
  });

  describe('between two lines', () => {
    const seam = (before: string, after: string) =>
      passageParagraphs(`${before}\n${after}`).join(' ¶ ');

    it.each([
      ['The garden was opened again late in the year', '2020 and has been full since then every day.'],
      ['The birds are quiet; nobody could tell me why now?', 'Because the rain has not yet come to the hills.'],
      ['The way through the garden is told in more detail', '(see Appendix A) on the last page of this book.'],
      ['The way through the garden is told in the book (a)', 'and again on the last page, but in fewer words.'],
      ['In the morning she said to all of us, “It is late”', '“and it rains,” and then nobody went outside.'],
      ['The lines of this text go up to the edge of page –', 'and then they go on below as if nothing happened.'],
    ])('has one space in a Latin text: %s | %s', (before, after) => {
      expect(seam(before, after)).toBe(`${before} ${after}`);
    });

    it.each([
      // The hyphen can belong to the word, so it stays as it was read.
      ['The oldest part of the garden has a very well-', 'known tree that was planted before the war.'],
      ['It changed with the people and their environ\u2010', 'ment, and in the end only the tree was left.'],
    ])('has none after a hyphen: %s | %s', (before, after) => {
      expect(seam(before, after)).toBe(before + after);
    });

    it.each([
      ['この庭が開かれたのは、いまから六年前の、西暦20', '20年の春だった。その年は雨が多く降っていた。'],
      ['庭の木について書かれた本は三冊ある。どれも古くて', 'A4より大きいが、絵を見るだけでも楽しめる。'],
      ['この庭では、だれでも自由に使えるコンピューター', 'Bを置いた部屋が、入り口のすぐ右側にあります。'],
      ['受付で名前を書いたら、入り口の右側にある部屋のPC', 'を使って、見たい木の名前を調べることができる。'],
      ['花園每天早上六點開放，請在入口處的電腦輸入姓名，', '再依照螢幕上的說明，查詢想看的那一棵樹在哪裡。'],
    ])('has none beside Japanese or Chinese: %s | %s', (before, after) => {
      expect(seam(before, after)).toBe(before + after);
    });

    it('has one between two Latin words in a Japanese sentence', () => {
      expect(
        seam(
          'この部屋にあるコンピューターでは、いまも古いWindows',
          'XPが動いていて、だれも止め方を知らないという。',
        ),
      ).toContain('Windows XP');
    });
  });

  it('ends a paragraph at an empty line, also after a full one', () => {
    expect(
      passageParagraphs(
        [
          '朝の庭には、だれもいない時間がある。水をまくと',
          '',
          '土のにおいがして、葉の先から順に光りはじめる。',
          '\u3000',
          'それを見ている。',
        ].join('\n'),
      ),
    ).toEqual([
      '朝の庭には、だれもいない時間がある。水をまくと',
      '土のにおいがして、葉の先から順に光りはじめる。',
      'それを見ている。',
    ]);
  });

  describe('keeps the rows of a notice', () => {
    // As wide as the page and without a full stop, so that the line seems to go on.
    const wide = '庭の利用を希望する方は、入り口の受付で申し込むこと';

    it.each([
      ['with a dot', [`・${wide}`, '・犬を連れて入らないこと']],
      ['with a square', [`■${wide}`, '■休園日 月曜日']],
      ['with a reference mark', [wide, '※小学生は大人と一緒に']],
      ['with circled numbers', [`①${wide}`, '②名札を受け取る']],
      ['with numbers in brackets', [`(1)${wide}`, '（２）名札を受け取る']],
      ['with numbers and a point', [`1. ${wide}`, '2. 名札を受け取る']],
      ['with letters', [`A：${wide}`, 'B：庭の地図']],
      ['with a heading in brackets', [wide, '【申し込み】電話で受け付ける']],
      ['with columns', [wide, '春の庭  九時から  大人と子ども', '夏の庭  八時から  大人だけ']],
      ['with full-width gaps', [`${wide}\u3000午前中`, '春の庭\u3000九時から、雨の日は十時から、冬は休み']],
      ['with a label after a sentence', ['庭の利用を希望する方は、入り口で申し込んでください。', '注意：犬を連れて入らないこと']],
      ['with labels', [`場所：${wide}`, '締切：三日前']],
      ['with times', [wide, '月曜日～金曜日 9:00～17:00', '土曜日 9：00～12：00（冬は休み）']],
      ['with prices', [wide, '大人 1,200円', '子ども 500円（税込み）']],
    ])('%s', (_, lines) => {
      expect(passageParagraphs(lines.join('\n'))).toEqual(lines);
    });

    it('in English', () => {
      const lines = [
        '• Dogs have to be kept on a lead in every part of the',
        '• Children under ten come with an adult and pay nothing',
        '- Please leave the garden before the gate is closed at',
        '- Tickets are sold at the gate',
        'Monday to Friday, except on public holidays  9:00-17:00',
        'Adults and students of every school in the town $12.50',
        'Children $3',
      ];
      expect(passageParagraphs(lines.join('\n'))).toEqual(lines);
    });

    it('with the lines that a row goes on for', () => {
      expect(
        passageParagraphs(
          [`・${wide}`, 'をお勧めします', '・犬を連れて入らないこと'].join('\n'),
        ),
      ).toEqual([`・${wide}をお勧めします`, '・犬を連れて入らないこと']);
    });
  });

  it.each([
    ['the number of an underlined part', '①それは、だれが植えたのか分からない木のことだった。'],
    ['the number of a blank', '（41）、箱が開くころには、もう行列ができている。'],
    ['the number of a blank in heavy brackets', '【41】、箱が開くころには、もう行列ができている。'],
    ['a word with a colon', 'つまり：だれも、その木の名前を知らないのだった。'],
    ['a time', '9時に門が開くまで、わたしはその外で待っていた。'],
    ['a price', '500円を払ってでも、もう一度だけ入りたいと思った。'],
    ['a name left out', '○○さんという人が、その木を植えたのだといわれる。'],
    ['a full-width space after a question', 'なぜか？\u3000だれも、その木の名前を知らないのだった。'],
    ['a blank between brackets', 'その木には（\u3000\u3000）という名前があると、あとで聞いた。'],
  ])('goes on with a line that has %s', (_, line) => {
    const before = '朝の庭には、だれもいない時間がある。水をまくと、';
    expect(passageParagraphs(`${before}\n${line}`)).toEqual([before + line]);
  });

  it('does not take the numbers of underlined parts for a list', () => {
    const lines = [
      '木を育てるときは、毎日水をやる人が多い。ところが',
      '①この庭では三日に一度しかやらない。土の色を見て、',
      '②白く乾いた朝だけにする。',
    ];
    expect(passageParagraphs(lines.join('\n'))).toEqual([lines.join('')]);
  });

  it('gives a mark after an ended paragraph to the next one', () => {
    const text = '朝の庭には、だれもいない時間がある。水をまくと、葉';
    const next = '庭師と呼ばれる人が、その庭のいちばん奥に住んでいた。';
    expect(
      passageParagraphs([text, 'が光る。', '（注1）', next].join('\n')),
    ).toEqual([`${text}が光る。`, `（注1）${next}`]);
  });

  it.each([
    ['a note', ['（注2）庭師：庭の木を世話する人']],
    ['nothing', []],
  ])('leaves a mark with the text before it when %s follows', (_, rest) => {
    const text = '朝の庭には、庭師と呼ばれる人がいる。水をまくと、葉';
    expect(
      passageParagraphs([text, 'が光る。', '(注1)', '(注2)', ...rest].join('\n')),
    ).toEqual([`${text}が光る。(注1)(注2)`, ...rest]);
  });

  it.each([
    ['（注1）', '（注2）', '（注1）庭師 木の枝を切り、庭の形を整える仕事の', '（注2）ふもと 山の下のほう'],
    // Recognition reads the small number in more than one way.
    ['(注Ⅰ)', '(注2)', '（注1）庭師 木の枝を切り、庭の形を整える仕事の', '注2 ふもと 山の下のほう'],
    ['※1', '※2', '※1 庭師 木の枝を切り、庭の形を整える仕事のこと', '※2 ふもと 山の下のほう'],
  ])('begins a line with a note that has no colon: %s, %s', (first, second, ...notes) => {
    const text = [
      `山の上には庭師${first}と呼ばれる人が住んでいて、ふもと`,
      `${second}の村まで下りてくることは、めったにないという。`,
    ];
    expect(passageParagraphs([...text, ...notes].join('\n')).slice(-2)).toEqual(notes);
  });
});
