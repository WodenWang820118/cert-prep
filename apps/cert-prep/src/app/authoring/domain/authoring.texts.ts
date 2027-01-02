import { defineTexts } from '../../core/domain';

export const AUTHORING_TEXTS = defineTexts(
  {
    heading: 'Questions',
    summary:
      'Review questions from the uploaded source, edit anything that needs attention, then practice.',
    questionCount: 'Question count',
    practiceRequirement:
      'Only questions tied to a source item can be used for practice.',
    emptyTitle: 'No questions are ready yet.',
    emptyCanGenerate:
      'Generate questions to create practice items from this source.',
    emptyNeedsSource:
      'Add a source file with text, then generate questions when the source is ready.',
    nextStep: 'Next step: Practice',
    nextStepDetail: 'Your questions are ready for a random draw.',
    practiceQuestions: 'Practice questions',
    generate: 'Generate questions',
    retry: 'Retry',
    cancel: 'Cancel',
    generation: {
      needsSource: 'Add a source file with text before generating questions.',
      partlyFailed:
        'Questions are ready to edit. Retry to prepare any missing questions.',
      failed: 'Could not prepare questions. Retry.',
      /** By the reason of the service; `failed` is for any other. */
      failures: {
        model_missing:
          'The AI model that writes questions is not installed. Install it under Settings, then retry.',
        model_unavailable:
          'The AI model could not be used. Check under Settings that it is ready, then retry.',
        model_timed_out:
          'The AI model took too long to answer. Retry, or ask for fewer questions.',
        answer_unreadable:
          'The answer of the AI model could not be used. Retry, or ask for fewer questions.',
      } as Readonly<Record<string, string>>,
      noUsableAnswer:
        'The AI model gave no usable answer to these questions. Generate questions to try again.',
      preparing: 'Preparing questions...',
      preparingPages: (done: number, total: number) =>
        `Preparing questions: ${done} of ${total} ${total === 1 ? 'page' : 'pages'} done`,
      canceling:
        'Canceling... The language model finishes its current answer first.',
      canceled: 'Canceled. No questions were added.',
      noneFound:
        'No questions were generated from this source. It has no recognizable multiple-choice questions, for example a listening transcript whose choices are spoken.',
      noMoreFound: (count: number) =>
        `No more questions were found in this source. It has ${count} ${count === 1 ? 'question' : 'questions'}.`,
      readyWithEvidence:
        'Questions are ready to edit. Check the source evidence below.',
      ready: 'Questions are ready to edit.',
      preparingSource: 'Preparing source content...',
      sourceReady: 'Source is ready. Generate questions when you are ready.',
    },
    itemsNeedReview: 'Some source items need review',
    withoutAnswer: (count: number) =>
      count === 1
        ? '1 question has no answer yet. It is the first one below.'
        : `${count} questions have no answer yet. They are the first ones below.`,
    blanksNotRead:
      'The blanks of this question could not be read, so it does not show which of them is asked for; please look at the original file.',
    noReliableAnswer:
      'The AI model does not answer this kind of question reliably, so it has no answer yet.',
    chooseTheAnswer:
      'When you know the answer, choose it under “Edit”, and you can practice the question.',
    page: (page: number) => `Page ${page}`,
    question: 'Question',
    choices: 'Choices',
    choice: (number: number) => `Choice ${number}`,
    addChoice: 'Add choice',
    removeChoice: (number: number) => `Remove choice ${number}`,
    answer: 'Answer',
    selectAnswer: 'Select answer',
    noAnswer: 'No answer selected.',
    rationale: 'Rationale',
    sourceEvidence: 'Source evidence',
    noSourceExcerpt: 'No source excerpt is available.',
    edit: 'Edit',
    save: 'Save',
    saved: 'Question saved.',
    messages: {
      sourceRequired:
        'Upload a source file with extractable text before generating questions.',
      sourceRequiredForRetry:
        'Select a parsed source before retrying question generation.',
      projectRequiredForSave: 'Select a project before saving questions.',
      generationActionFailed: 'Question generation operation failed.',
      generationProgressLost:
        'The progress is not known at the moment. Retry, or cancel the request.',
      jobProgressLost: 'The progress could not be refreshed. Retry.',
      cancelFailed: 'Question generation could not be canceled.',
    },
  },
  {
    heading: '題目',
    summary: '檢查從教材產生的題目，修改需要調整的地方，然後開始練習。',
    questionCount: '題數',
    practiceRequirement: '只有附上教材出處的題目才能用來練習。',
    emptyTitle: '還沒有題目。',
    emptyCanGenerate: '按「產生題目」，就會從這份教材產生可以練習的題目。',
    emptyNeedsSource: '請先加入有文字的教材，教材就緒後再產生題目。',
    nextStep: '下一步：練習',
    nextStepDetail: '題目已就緒，可以隨機抽題。',
    practiceQuestions: '練習這些題目',
    generate: '產生題目',
    retry: '重試',
    cancel: '取消',
    generation: {
      needsSource: '請先加入有文字的教材，再產生題目。',
      partlyFailed: '題目可以編輯了。按「重試」補上缺少的題目。',
      failed: '題目沒有產生成功，請重試。',
      failures: {
        model_missing:
          '出題用的 AI 模型尚未安裝。請到「設定」安裝，再按「重試」。',
        model_unavailable:
          '無法使用 AI 模型。請到「設定」確認模型可以使用，再按「重試」。',
        model_timed_out: 'AI 模型太久沒有回答。請按「重試」，或減少題數。',
        answer_unreadable: 'AI 模型的回答無法使用。請按「重試」，或減少題數。',
      },
      noUsableAnswer:
        'AI 模型沒有為下列題目給出可用的答案。請再按一次「產生題目」。',
      preparing: '正在產生題目…',
      preparingPages: (done: number, total: number) =>
        `正在產生題目：已完成 ${done} 頁，共 ${total} 頁`,
      canceling: '正在取消…要等語言模型完成目前的回答。',
      canceled: '已取消，沒有加入題目。',
      noneFound:
        '這份教材沒有產生題目，因為裡面找不到選擇題。例如聽力錄音的選項是用唸的，就不會成為題目。',
      noMoreFound: (count: number) =>
        `這份教材沒有找到更多題目，目前有 ${count} 題。`,
      readyWithEvidence: '題目可以編輯了。請對照下方的教材原文。',
      ready: '題目可以編輯了。',
      preparingSource: '正在處理教材…',
      sourceReady: '教材已就緒，可以產生題目。',
    },
    itemsNeedReview: '教材中有些題目需要檢查',
    withoutAnswer: (count: number) =>
      `有 ${count} 題還沒有答案，排在下方的最前面。`,
    blanksNotRead: '這一題的空格沒有讀到，看不出問的是第幾格，請對照原始檔。',
    noReliableAnswer: 'AI 模型對這種題型的推論不可靠，所以還沒有答案。',
    chooseTheAnswer: '找到答案後，按「編輯」選擇答案，就能用來練習。',
    page: (page: number) => `第 ${page} 頁`,
    question: '題目',
    choices: '選項',
    choice: (number: number) => `選項 ${number}`,
    addChoice: '新增選項',
    removeChoice: (number: number) => `移除選項 ${number}`,
    answer: '答案',
    selectAnswer: '選擇答案',
    noAnswer: '還沒有選擇答案。',
    rationale: '解說',
    sourceEvidence: '教材原文',
    noSourceExcerpt: '沒有教材原文。',
    edit: '編輯',
    save: '儲存',
    saved: '題目已儲存。',
    messages: {
      sourceRequired: '請先上傳有文字的教材，再產生題目。',
      sourceRequiredForRetry: '請先選擇處理完成的教材，再重試產生題目。',
      projectRequiredForSave: '請先選擇專案，再儲存題目。',
      generationActionFailed: '產生題目失敗。',
      generationProgressLost:
        '無法更新產生題目的進度。請重試，或取消這次產生。',
      jobProgressLost: '無法更新產生題目的進度，請重試。',
      cancelFailed: '無法取消產生題目。',
    },
  },
);

export type AuthoringTexts = (typeof AUTHORING_TEXTS)['en'];
