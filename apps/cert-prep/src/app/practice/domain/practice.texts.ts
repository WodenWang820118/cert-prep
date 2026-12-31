import { defineTexts } from '../../core/domain';
import type { PracticeSessionMode } from './practice.contracts';
import type { ReviewEffect } from './review-effect';

/** An English count, such as `1 question` and `2 questions`. */
function counted(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

export const PRACTICE_TEXTS = defineTexts(
  {
    cancel: 'Cancel',
    noSource: 'No source',
    removedSource: 'Removed source',
    noPage: 'Page n/a',
    page: (page: number) => `Page ${page}`,
    /** In place of a question that has only a number. */
    blank: (number: string) => `Blank ${number}`,
    blanksNotRead:
      'The blanks of this question could not be read, so it does not show which of them is asked for; please look at the original file.',
    passage: {
      title: 'Passage',
      about: 'This question is about a passage.',
      notRead:
        'The passage of this question could not be read; please look at the original file.',
      show: 'Show the passage',
      hide: 'Hide the passage',
    },
    start: {
      title: 'What will you practise today?',
      position: (number: number, total: number) =>
        `You stopped at question ${number} of ${total}`,
      unfinished: 'You have an unfinished practice',
      answersKept: 'Your answers so far are kept.',
      abandonWarning:
        'You cannot continue it afterwards. The answers you gave are kept.',
      keep: 'Keep it',
      confirmAbandon: 'Abandon practice',
      abandon: 'Abandon',
      resume: 'Continue practice',
      scope: 'Questions from',
      scopes: {
        random_draw: 'All questions',
        full_source: 'One source',
        review_retry: 'Mistakes due today',
      } satisfies Record<PracticeSessionMode, string>,
      source: 'Source',
      sourceOption: (filename: string, count: number) =>
        `${filename} (${counted(count, 'question')})`,
      questions: (count: number) => counted(count, 'question'),
      noQuestions: {
        random_draw: 'There are no questions yet.',
        full_source: 'No source has questions yet.',
        review_retry: 'There are no mistakes to practise.',
      } satisfies Record<PracticeSessionMode, string>,
      noneDueToday: 'No mistakes are due today.',
      limit: (limit: number) => `One practice takes at most ${limit} questions.`,
      howMany: 'Number of questions',
      thisTime: (count: number) => `${counted(count, 'question')} this time`,
      start: 'Start practice',
      empty: 'There are no questions yet. Add a source to get some.',
      nothingBefore: (day: string) =>
        `There are no questions to practise, and no mistakes are due before ${day}. Add a source to get questions.`,
      openSources: 'Go to Sources',
    },
    session: {
      position: (number: number, total: number) =>
        `Question ${number} of ${total}`,
      question: 'Question',
      choices: 'Choices',
      submit: 'Submit answer',
      next: 'Next question',
      backTo: (number: number) => `Back to question ${number}`,
      seeResult: 'See the result',
      right: 'Correct',
      wrong: 'Not correct',
      correctAnswer: 'Correct answer',
      yourAnswer: 'Your answer',
      yourCorrectAnswer: 'Your answer, correct',
      writtenByModel: 'Explanation written by AI',
      questionGone: 'This question is no longer available.',
      citation: (source: string, place: string) => `${source}, ${place}`,
    },
    review: {
      removeChoice: 'Remove one wrong choice',
      removalWarning:
        'A right answer then does not count as one of the three review days.',
      choiceRemoved:
        'One wrong choice is removed. A right answer to this question does not count as a review day.',
      removed: 'Removed',
      lastWrongAnswer: 'Last wrong answer',
      effects: {
        new_mistake: () => 'This question is now one of your mistakes.',
        started_over: () => 'The three review days start over.',
        counted: (done: number) =>
          `This answer counts: ${done} of the 3 review days ${done === 1 ? 'is' : 'are'} done.`,
        cleared: () =>
          'All 3 review days are done. The question has left your mistakes.',
        not_due: () =>
          'It was not due for review yet, so this answer does not count.',
        choice_removed: () =>
          'A choice was removed, so this answer does not count.',
        answer_seen: () =>
          'The answer was shown that day, so this right answer does not count.',
      } satisfies Record<ReviewEffect, (done: number) => string>,
      next: (day: string) => `Next review: ${day}.`,
      stillDue: (day: string) => `The question is still due, since ${day}.`,
      together: (sentences: readonly string[]) => sentences.join(' '),
      noMistake: 'This question is not one of your mistakes.',
      samePassage: 'Another question on this passage',
      samePage: 'One more from the same page',
      sameRecordingPart: 'One more from this part of the recording',
      backToMistakes: 'Back to Mistakes',
    },
    sheet: {
      label: 'Answer sheet',
      question: (
        number: number,
        state: 'right' | 'wrong' | 'open',
        blank: string | null,
      ) =>
        `Question ${number}, ${blank === null ? '' : `blank ${blank}, `}${{ right: 'correct', wrong: 'not correct', open: 'not answered yet' }[state]}`,
    },
    result: {
      score: (correct: number, total: number) => `${correct} of ${total} correct`,
      mistakes:
        'The ones you missed are now in Mistakes. Answer them correctly after 1, 3 and 7 days to clear them.',
      noMistakes: 'No mistakes this time.',
      openMistakes: 'See mistakes',
      again: 'Practise again',
    },
    messages: {
      dataNotLoaded:
        'Practice data could not be loaded. Try refreshing the project.',
      projectRequired: 'Select a project before starting practice.',
      sessionStillActive:
        'Continue or abandon your unfinished practice before starting another.',
      projectRequiredForRetry:
        'Select a project before starting review practice.',
      wrongAnswerRequired: 'Choose at least one wrong answer to retry.',
      answerRequired: 'Choose an answer before submitting.',
    },
    mistakes: {
      title: 'Mistakes',
      dueToday: (count: number) => `${count} to review today`,
      noneDueToday: (nextDay: string) => `Nothing to review until ${nextDay}`,
      rule: 'Answer a question correctly after 1, 3 and 7 days, and it leaves this page. A wrong answer starts over.',
      start: 'Start review',
      empty:
        'There are no mistakes. The questions you miss in a practice will be listed here.',
      openPractice: 'Go to Practice',
      notLoaded: 'The mistakes could not be loaded.',
      loadAgain: 'Load again',
      all: (count: number) => `${counted(count, 'mistake')} in all`,
      missed: (count: number) => `Missed ${counted(count, 'time')}`,
      today: 'Today',
      reviewDays: 'Right answers on three days',
      interval: (days: number) => `After ${counted(days, 'day')}`,
      done: 'Right',
      dueSince: (day: string) => `Due since ${day}, ready today`,
      later: 'Later',
      tryAgainFirst: 'Try it again before you look at the answer.',
      notDueYet: (day: string) =>
        `Due on ${day}. You can practise it before then, but it does not count yet.`,
      reviewThisOne: 'Review only this one',
      showAnswer: 'Show the answer',
      showingCosts:
        'Once you have seen the answer, a right answer today does not count as a review day.',
      answerNotShown: 'The answer could not be shown.',
      hideAnswer: 'Hide the answer',
      answerNotSet: 'This question has no correct answer yet.',
      correctKey: 'Correct the answer key',
      chooseCorrect: 'Which choice is the right answer to this question?',
      explanationGoes:
        'The explanation of the question belongs to the present answer key and is removed with it.',
      saveCorrect: 'Save the answer key',
      keyCorrected: (attempts: number) =>
        `The answer key is corrected, and ${counted(attempts, 'answer')} of yours graded again.`,
      keyNotCorrected: 'The answer key could not be corrected.',
      explain: 'Ask the AI to explain',
      explaining: 'Preparing the explanation...',
      aiExplanation: 'AI explanation',
      clue: 'Look at these words of the question:',
      nextTime: (advice: string) => `Next time: ${advice}`,
      explanationUnavailable: 'AI explanation is unavailable right now.',
    },
  },
  {
    cancel: '取消',
    noSource: '沒有教材',
    removedSource: '已移除的教材',
    noPage: '沒有頁碼',
    page: (page: number) => `第 ${page} 頁`,
    blank: (number: string) => `空格 ${number}`,
    blanksNotRead: '這一題的空格沒有讀到，看不出問的是第幾格，請對照原始檔。',
    passage: {
      title: '文章',
      about: '這一題要看文章作答。',
      notRead: '這一題的文章沒有讀到，請對照原始檔。',
      show: '顯示文章',
      hide: '收起文章',
    },
    start: {
      title: '今天要練什麼',
      position: (number: number, total: number) =>
        `上次的練習停在第 ${number} 題，共 ${total} 題`,
      unfinished: '上次的練習還沒做完',
      answersKept: '答過的題目都已保留。',
      abandonWarning: '放棄後就不能再繼續，已作答的題目會保留。',
      keep: '保留',
      confirmAbandon: '放棄練習',
      abandon: '放棄',
      resume: '繼續練習',
      scope: '題目範圍',
      scopes: {
        random_draw: '全部題目',
        full_source: '一份教材',
        review_retry: '今天要複習的錯題',
      },
      source: '教材',
      sourceOption: (filename: string, count: number) =>
        `${filename}（${count} 題）`,
      questions: (count: number) => `${count} 題`,
      noQuestions: {
        random_draw: '還沒有題目。',
        full_source: '還沒有教材有題目。',
        review_retry: '目前沒有錯題。',
      },
      noneDueToday: '今天沒有要複習的錯題。',
      limit: (limit: number) => `一次練習最多 ${limit} 題。`,
      howMany: '題數',
      thisTime: (count: number) => `這次練習 ${count} 題`,
      start: '開始練習',
      empty: '還沒有題目，請先加入教材。',
      nothingBefore: (day: string) =>
        `沒有可以練習的題目，錯題要到 ${day}才需要複習。請先加入教材。`,
      openSources: '前往教材',
    },
    session: {
      position: (number: number, total: number) =>
        `第 ${number} 題，共 ${total} 題`,
      question: '題目',
      choices: '選項',
      submit: '送出答案',
      next: '下一題',
      backTo: (number: number) => `回到第 ${number} 題`,
      seeResult: '看結果',
      right: '答對了',
      wrong: '答錯了',
      correctAnswer: '正確答案',
      yourAnswer: '您的答案',
      yourCorrectAnswer: '您的答案，正確',
      writtenByModel: 'AI 撰寫的解說',
      questionGone: '這一題已經不在了。',
      citation: (source: string, place: string) => `${source}，${place}`,
    },
    review: {
      removeChoice: '刪去一個錯誤選項',
      removalWarning: '刪去後，這次答對不計入三個複習日。',
      choiceRemoved: '已刪去一個錯誤選項，這一題這次答對不計入複習日。',
      removed: '已刪去',
      lastWrongAnswer: '上次選錯的答案',
      effects: {
        new_mistake: () => '這一題已加入錯題。',
        started_over: () => '三個複習日重新開始。',
        counted: (done: number) => `這次答對計入複習，三個複習日已完成 ${done} 個。`,
        cleared: () => '三個複習日都完成了，這一題已從錯題移除。',
        not_due: () => '還沒到複習日，這次答對不計入。',
        choice_removed: () => '刪去過選項，這次答對不計入。',
        answer_seen: () => '當天看過答案，這次答對不計入。',
      },
      next: (day: string) => `下次複習日是 ${day}。`,
      stillDue: (day: string) => `這一題仍待複習（${day}到期）。`,
      together: (sentences: readonly string[]) => sentences.join(''),
      noMistake: '這一題不在錯題裡。',
      samePassage: '再練同一篇文章的一題',
      samePage: '再練同一頁的一題',
      sameRecordingPart: '再練這段錄音的一題',
      backToMistakes: '回到錯題',
    },
    sheet: {
      label: '答案卡',
      question: (
        number: number,
        state: 'right' | 'wrong' | 'open',
        blank: string | null,
      ) =>
        `第 ${number} 題，${blank === null ? '' : `空格 ${blank}，`}${{ right: '答對了', wrong: '答錯了', open: '還沒作答' }[state]}`,
    },
    result: {
      score: (correct: number, total: number) =>
        `答對 ${correct} 題，共 ${total} 題`,
      mistakes: '答錯的題目已放進「錯題」，隔 1、3、7 天各答對一次，就會從錯題移除。',
      noMistakes: '這次沒有錯題。',
      openMistakes: '看錯題',
      again: '再練一次',
    },
    messages: {
      dataNotLoaded: '無法載入練習資料，請重新選擇專案再試。',
      projectRequired: '請先選擇專案，再開始練習。',
      sessionStillActive: '請先繼續或放棄上次的練習，再開始新的練習。',
      projectRequiredForRetry: '請先選擇專案，再重練錯題。',
      wrongAnswerRequired: '請至少選擇一題錯題。',
      answerRequired: '請先選擇答案，再送出。',
    },
    mistakes: {
      title: '錯題',
      dueToday: (count: number) => `今天要複習 ${count} 題`,
      noneDueToday: (nextDay: string) => `今天不用複習，下次是 ${nextDay}`,
      rule: '答錯後隔 1 天、再隔 3 天、再隔 7 天各答對一次，就會從錯題移除；中途答錯就重新開始。',
      start: '開始複習',
      empty: '目前沒有錯題，練習時答錯的題目會列在這裡。',
      openPractice: '前往練習',
      notLoaded: '無法載入錯題。',
      loadAgain: '重新載入',
      all: (count: number) => `共 ${count} 題錯題`,
      missed: (count: number) => `答錯 ${count} 次`,
      today: '今天',
      reviewDays: '三天都要答對',
      interval: (days: number) => `隔 ${days} 天`,
      done: '已答對',
      dueSince: (day: string) => `${day}已到期，今天可以複習`,
      later: '之後',
      tryAgainFirst: '先不看答案，再答一次。',
      notDueYet: (day: string) =>
        `${day}才到複習日。現在也可以練，但答對還不計入。`,
      reviewThisOne: '只複習這一題',
      showAnswer: '直接看答案',
      showingCosts: '看過答案後，今天答對不計入複習日。',
      answerNotShown: '無法顯示答案。',
      hideAnswer: '收起答案',
      answerNotSet: '這一題還沒有正確答案。',
      correctKey: '更正標準答案',
      chooseCorrect: '這一題的標準答案應該是哪一個？',
      explanationGoes: '這一題的解說是依目前的標準答案寫的，更正後會一併移除。',
      saveCorrect: '儲存標準答案',
      keyCorrected: (attempts: number) =>
        `標準答案已更正，並重新計算了 ${attempts} 次作答的對錯。`,
      keyNotCorrected: '無法更正標準答案。',
      explain: '請 AI 解說',
      explaining: '正在準備解說…',
      aiExplanation: 'AI 解說',
      clue: '請看題目裡的這幾個字：',
      nextTime: (advice: string) => `下次遇到時：${advice}`,
      explanationUnavailable: 'AI 解說目前無法使用。',
    },
  },
);
