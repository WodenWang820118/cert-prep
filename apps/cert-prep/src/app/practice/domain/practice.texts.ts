import { defineTexts } from '../../core/domain';
import type { PracticeSessionMode } from './practice.contracts';

/** An English count, such as `1 question` and `2 questions`. */
function counted(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

export const PRACTICE_TEXTS = defineTexts(
  {
    wrongAnswerRetry: 'Wrong-answer retry',
    wrongAnswerSummary: 'Wrong-answer summary',
    refresh: 'Refresh',
    retry: 'Retry',
    cancel: 'Cancel',
    noSource: 'No source',
    noPage: 'Page n/a',
    page: (page: number) => `Page ${page}`,
    noDate: 'None',
    notSet: 'Not set',
    start: {
      title: 'What will you practise today?',
      position: (number: number, total: number) =>
        `You stopped at question ${number} of ${total}`,
      unfinished: 'You have an unfinished practice',
      answersKept: 'Your answers so far are kept.',
      abandonWarning: 'You cannot continue it afterwards.',
      keep: 'Keep it',
      confirmAbandon: 'Abandon practice',
      abandon: 'Abandon',
      resume: 'Continue practice',
      scope: 'Questions from',
      scopes: {
        random_draw: 'All questions',
        full_source: 'One source',
        review_retry: 'Mistakes only',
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
      limit: (limit: number) => `One practice takes at most ${limit} questions.`,
      howMany: 'Number of questions',
      start: 'Start practice',
      empty: 'There are no questions yet. Add a source to get some.',
      openSources: 'Go to Sources',
    },
    session: {
      position: (number: number, total: number) =>
        `Question ${number} of ${total}`,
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
      questionGone: 'This question is no longer available.',
      citation: (source: string, place: string) => `${source}, ${place}`,
    },
    sheet: {
      label: 'Answer sheet',
      question: (number: number, state: 'right' | 'wrong' | 'open') =>
        `Question ${number}, ${{ right: 'correct', wrong: 'not correct', open: 'not answered yet' }[state]}`,
    },
    result: {
      score: (correct: number, total: number) => `${correct} of ${total} correct`,
      mistakes:
        'The ones you missed are now in Mistakes. Answer them correctly later to clear them.',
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
      projectRequiredForRefresh: 'Select a project before refreshing review.',
    },
    retryPage: {
      recorded: (count: number) => `${count} recorded`,
      start: 'Start wrong-answer retry',
      weakAreas: 'Weak-area summary',
      current: 'Current',
      cleared: 'Cleared',
      repeated: 'Repeated',
      lastWrong: 'Last wrong',
      weakAreaCount: 'Weak areas',
      yourAnswer: 'Your answer',
      correctAnswer: 'Correct answer',
      rationale: 'Rationale',
      source: 'Source',
      sourceExcerpt: 'Source excerpt',
      keyIsWrong: 'Answer key is wrong',
      discuss: 'Discuss mistake with AI',
      discussing: 'Discussing mistake...',
      chooseCorrect: 'Choose the correct answer',
      saveCorrect: 'Save correct answer',
      aiExplanation: 'AI explanation',
      fallbackExplanation: 'Grounded fallback explanation',
      emptyTitle: 'No wrong answers yet.',
      emptyDetail:
        'Wrong answers will appear here after a practice attempt needs review. Answer correctly in a later session to clear them.',
      footnote: 'Answer correctly in a later session to clear them.',
      keyCorrected: (attempts: number) =>
        `Answer key corrected. ${attempts} attempt(s) regraded.`,
      keyNotCorrected: 'The answer key could not be corrected.',
      projectRequiredForExplanation:
        'Select a project before requesting an AI explanation.',
      explanationEmpty: 'The AI explanation response was empty.',
      explanationUnavailable: 'AI explanation is unavailable right now.',
      fallback: (parts: ExplanationParts) =>
        `You chose ${parts.selected || 'the selected answer'}, but the recorded correct answer is ${parts.correct || 'the recorded correct answer'}. The rationale says: ${parts.rationale || 'The stored rationale was not provided for this attempt.'} The source on ${parts.page === null ? 'the cited source' : `page ${parts.page}`} says: ${parts.source || 'No source excerpt was recorded for this attempt.'}`,
    },
    summaryPage: {
      heading: 'Wrong-answer summary',
      analysis: (project: string | null) =>
        `Project weakness analysis — ${project ?? 'Select a project'}`,
      metrics: 'Weakness summary',
      currentWrong: 'Current Wrong',
      cleared: 'Cleared',
      repeatedMisses: 'Repeated Misses',
      weakAreas: 'Weak Areas',
      lastWrong: 'Last Wrong',
      details: 'Weakness details',
      bySource: 'Weak areas by source',
      bySourceDetail:
        'Current and cleared mistakes grouped by source and page.',
      currentCount: 'current',
      clearedCount: 'cleared',
      noClusters: 'No source clusters yet.',
      repeated: 'Repeated misses',
      repeatedDetail: 'Questions that have missed more than once.',
      misses: (count: number) => counted(count, 'miss', 'misses'),
      noRepeated: 'No repeated misses yet.',
      patterns: 'Answer patterns',
      patternsDetail:
        'Current wrong answers grouped by selected and correct answer.',
      noPatterns: 'No current wrong-answer patterns.',
      blankAnswer: 'Blank answer',
      retryQuestions: (count: number) =>
        `Retry ${counted(count, 'question')}`,
      emptyTitle: 'No weakness data yet.',
      emptyDetail:
        'Practice questions in this project first. Missed answers will appear here as source clusters, repeated misses, and answer patterns.',
    },
  },
  {
    wrongAnswerRetry: '錯題重練',
    wrongAnswerSummary: '錯題總覽',
    refresh: '重新整理',
    retry: '重練',
    cancel: '取消',
    noSource: '沒有教材',
    noPage: '沒有頁碼',
    page: (page: number) => `第 ${page} 頁`,
    noDate: '無',
    notSet: '尚未設定',
    start: {
      title: '今天要練什麼',
      position: (number: number, total: number) =>
        `上次的練習停在第 ${number} 題，共 ${total} 題`,
      unfinished: '上次的練習還沒做完',
      answersKept: '答過的題目都已保留。',
      abandonWarning: '放棄後就不能再繼續。',
      keep: '保留',
      confirmAbandon: '放棄練習',
      abandon: '放棄',
      resume: '繼續練習',
      scope: '題目範圍',
      scopes: {
        random_draw: '全部題目',
        full_source: '一份教材',
        review_retry: '只練錯題',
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
      limit: (limit: number) => `一次練習最多 ${limit} 題。`,
      howMany: '題數',
      start: '開始練習',
      empty: '還沒有題目，請先加入教材。',
      openSources: '前往教材',
    },
    session: {
      position: (number: number, total: number) =>
        `第 ${number} 題，共 ${total} 題`,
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
      questionGone: '這一題已經不在了。',
      citation: (source: string, place: string) => `${source}，${place}`,
    },
    sheet: {
      label: '答案卡',
      question: (number: number, state: 'right' | 'wrong' | 'open') =>
        `第 ${number} 題，${{ right: '答對了', wrong: '答錯了', open: '還沒作答' }[state]}`,
    },
    result: {
      score: (correct: number, total: number) =>
        `答對 ${correct} 題，共 ${total} 題`,
      mistakes: '答錯的題目已放進「錯題」，之後答對就會移除。',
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
      projectRequiredForRefresh: '請先選擇專案，再重新整理。',
    },
    retryPage: {
      recorded: (count: number) => `${count} 題錯題`,
      start: '重練全部錯題',
      weakAreas: '弱點統計',
      current: '目前的錯題',
      cleared: '已訂正',
      repeated: '重複答錯',
      lastWrong: '最近答錯',
      weakAreaCount: '弱點',
      yourAnswer: '您的答案',
      correctAnswer: '正確答案',
      rationale: '解說',
      source: '教材原文',
      sourceExcerpt: '教材原文',
      keyIsWrong: '更正答案',
      discuss: '請 AI 解說',
      discussing: '正在準備解說…',
      chooseCorrect: '選擇正確的答案',
      saveCorrect: '儲存正確答案',
      aiExplanation: 'AI 解說',
      fallbackExplanation: '依教材整理的解說',
      emptyTitle: '還沒有錯題。',
      emptyDetail: '練習時答錯的題目會列在這裡，之後答對就會移除。',
      footnote: '之後練習時答對，就會從這裡移除。',
      keyCorrected: (attempts: number) =>
        `答案已更正，並重新計算了 ${attempts} 次作答的對錯。`,
      keyNotCorrected: '無法更正答案。',
      projectRequiredForExplanation: '請先選擇專案，再請 AI 解說。',
      explanationEmpty: 'AI 沒有給出解說。',
      explanationUnavailable: 'AI 解說目前無法使用。',
      fallback: (parts: ExplanationParts) =>
        [
          `您選了「${parts.selected || '未作答'}」，正確答案是「${parts.correct || '尚未設定'}」。`,
          parts.rationale ? `解說：${parts.rationale}` : '',
          parts.source
            ? `${parts.page === null ? '教材原文' : `教材第 ${parts.page} 頁`}：${parts.source}`
            : '',
        ].join(''),
    },
    summaryPage: {
      heading: '錯題總覽',
      analysis: (project: string | null) =>
        project === null ? '請選擇專案' : `「${project}」的弱點`,
      metrics: '弱點統計',
      currentWrong: '目前的錯題',
      cleared: '已訂正',
      repeatedMisses: '重複答錯',
      weakAreas: '弱點',
      lastWrong: '最近答錯',
      details: '弱點明細',
      bySource: '依教材整理的弱點',
      bySourceDetail: '目前的錯題與已訂正的題目，依教材與頁碼分組。',
      currentCount: '題錯題',
      clearedCount: '題已訂正',
      noClusters: '還沒有依教材分組的錯題。',
      repeated: '重複答錯',
      repeatedDetail: '答錯超過一次的題目。',
      misses: (count: number) => `答錯 ${count} 次`,
      noRepeated: '還沒有重複答錯的題目。',
      patterns: '選錯的答案',
      patternsDetail: '目前的錯題，依您的答案與正確答案分組。',
      noPatterns: '目前沒有錯題。',
      blankAnswer: '未作答',
      retryQuestions: (count: number) => `重練 ${count} 題`,
      emptyTitle: '還沒有弱點資料。',
      emptyDetail:
        '請先練習這個專案的題目。答錯的題目會依教材、重複答錯與選錯的答案整理在這裡。',
    },
  },
);

/** What an explanation made without the AI model is built from. */
export interface ExplanationParts {
  readonly selected: string;
  readonly correct: string | null;
  readonly rationale: string | null;
  readonly source: string | null;
  readonly page: number | null;
}
