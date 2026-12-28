import { defineTexts } from '../../core/domain';

/** An English count, such as `1 question` and `2 questions`. */
function counted(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

export const PRACTICE_TEXTS = defineTexts(
  {
    wholeSource: 'Whole source',
    randomDraw: 'Random draw',
    practiceKind: 'Kind of practice',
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
    session: {
      selectedSourceQuestions: (count: number) =>
        `${counted(count, 'question')} in selected source`,
      availableQuestions: (count: number) =>
        `${counted(count, 'question')} available`,
      resumeTitle: 'Continue your unfinished practice?',
      resumeDetail: (mode: string, id: string) =>
        `${mode} session ${id} is still active. Resume restores answered questions and opens the next unanswered item.`,
      abandonQuestion:
        'Abandon this session? Answer history is retained, but it cannot be resumed.',
      keep: 'Keep session',
      confirmAbandon: 'Confirm abandon',
      abandon: 'Abandon',
      resume: 'Resume session',
      source: 'Source',
      sourceOption: (filename: string, count: number) =>
        `${filename} - ${counted(count, 'question')}`,
      drawSizeField: 'Random draw size',
      startWholeSource: 'Start whole source',
      startRandomDraw: 'Start random draw',
      sources: 'Sources',
      available: 'Available',
      questions: 'Questions',
      drawSize: 'Draw size',
      progress: 'Progress',
      position: (number: number, total: number) =>
        `Question ${number} of ${total}`,
      choices: 'Choices',
      clearSelection: 'Clear selection',
      submit: 'Submit answer',
      complete:
        'Practice set complete. Correct answers are removed from the wrong-answer list after submission.',
      noQuestion: 'No active practice question.',
      details: 'Session details',
      id: 'Session ID',
      status: 'Status',
      answered: 'Answered',
      answeredOf: (answered: number, total: number) => `${answered} of ${total}`,
      navigator: 'Question navigator',
      notStarted: 'Not started',
      statuses: {
        ready: 'Ready',
        active: 'Active',
        completed: 'Completed',
        abandoned: 'Abandoned',
        unknown: 'Unknown',
      },
      lastCorrect: 'Last answer: Correct',
      lastWrong: 'Last answer: Needs review',
      inferredKey: (verdict: string) =>
        `${verdict} (answer key inferred automatically, not confirmed)`,
      /** The service's name of a mode, as the resume card shows it. */
      modes: {
        full_source: 'full_source',
        random_draw: 'random_draw',
        review_retry: 'review_retry',
      } as Readonly<Record<string, string>>,
    },
    messages: {
      dataNotLoaded:
        'Practice data could not be loaded. Try refreshing the project.',
      projectRequired: 'Select a project before starting practice.',
      sessionStillActive:
        'Resume or abandon the active practice session before starting another.',
      retryStillActive:
        'Finish the active review retry before starting a new practice session.',
      sourceRequired: 'Choose a parsed source with generated questions.',
      questionRequired:
        'Generate at least one question before starting a random draw.',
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
    wholeSource: '整份教材',
    randomDraw: '隨機抽題',
    practiceKind: '練習方式',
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
    session: {
      selectedSourceQuestions: (count: number) => `選擇的教材有 ${count} 題`,
      availableQuestions: (count: number) => `有 ${count} 題可以練習`,
      resumeTitle: '要繼續上次沒做完的練習嗎？',
      resumeDetail: (mode: string) =>
        `上次的「${mode}」還沒做完。繼續練習會保留答過的題目，並從下一題開始。`,
      abandonQuestion: '要放棄這次練習嗎？作答紀錄會保留，但不能再繼續。',
      keep: '保留',
      confirmAbandon: '放棄練習',
      abandon: '放棄',
      resume: '繼續練習',
      source: '教材',
      sourceOption: (filename: string, count: number) =>
        `${filename}（${count} 題）`,
      drawSizeField: '抽幾題',
      startWholeSource: '開始練習整份教材',
      startRandomDraw: '開始隨機抽題',
      sources: '教材',
      available: '可練習的題目',
      questions: '題目',
      drawSize: '抽題數',
      progress: '進度',
      position: (number: number, total: number) =>
        `第 ${number} 題，共 ${total} 題`,
      choices: '選項',
      clearSelection: '清除選擇',
      submit: '送出答案',
      complete: '這次練習完成了。答對的題目會從錯題中移除。',
      noQuestion: '目前沒有進行中的題目。',
      details: '練習狀況',
      id: '練習編號',
      status: '狀態',
      answered: '已作答',
      answeredOf: (answered: number, total: number) => `${answered} / ${total}`,
      navigator: '題號',
      notStarted: '尚未開始',
      statuses: {
        ready: '可以開始',
        active: '進行中',
        completed: '已完成',
        abandoned: '已放棄',
        unknown: '不明',
      },
      lastCorrect: '上一題：答對了',
      lastWrong: '上一題：答錯了',
      inferredKey: (verdict: string) =>
        `${verdict}（答案由系統推定，尚未經人確認）`,
      modes: {
        full_source: '整份教材',
        random_draw: '隨機抽題',
        review_retry: '錯題重練',
      },
    },
    messages: {
      dataNotLoaded: '無法載入練習資料，請重新選擇專案再試。',
      projectRequired: '請先選擇專案，再開始練習。',
      sessionStillActive: '請先繼續或放棄進行中的練習，再開始新的練習。',
      retryStillActive: '請先完成進行中的錯題重練，再開始新的練習。',
      sourceRequired: '請選擇已經有題目的教材。',
      questionRequired: '請先產生至少一題，再開始隨機抽題。',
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
