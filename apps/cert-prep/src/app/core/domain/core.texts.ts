import { defineTexts } from './texts';

/**
 * What the learner reads for a refusal of the local service, by its `code`.
 * The service words its messages in English, so only the other languages need
 * an entry. A code that covers several causes (`validation_error`, `not_found`)
 * has none: the service's own message says more than one text for all of them.
 */
type RequestErrorTexts = Readonly<Record<string, string>>;

const ENGLISH_REQUEST_ERRORS: RequestErrorTexts = {};

const CHINESE_REQUEST_ERRORS: RequestErrorTexts = {
  active_session_exists: '這個專案已經有一次進行中的練習。',
  audio_source_unavailable: '找不到這份錄音的檔案。',
  backend_configuration_unavailable: '無法取得本機服務的設定，請重新開啟 Cert Prep。',
  capture_closed: '這次擷取的檢查已經結束。',
  capture_requirement_unavailable:
    '辨識執行環境缺少這份教材需要的元件，或正在檢查。請稍後再試，或到擷取頁安裝。',
  capture_review_failed: '擷取沒有完成。',
  capture_runtime_incompatible:
    '辨識執行環境的版本與這個版本的 Cert Prep 不相容，請更新 Cert Prep。',
  capture_runtime_ocr_unavailable: '目前無法取得文字辨識的結果。',
  capture_runtime_protocol_error: '辨識執行環境傳回無法使用的結果。',
  capture_runtime_result_unavailable: '目前無法取得擷取結果。',
  capture_runtime_unavailable: '辨識執行環境沒有安裝或沒有啟動。',
  markdown_unavailable: '這份教材無法匯出成 Markdown。',
  operation_canceled: '這項作業已經取消。',
  operation_conflict: '這份教材已經有一項進行中的作業。',
  operation_not_cancellable: '這項作業已經不能取消。',
  operation_state_conflict: '這項作業目前的狀態不能這樣做。',
  practice_session_abandoned: '這次練習已經放棄，不能再作答。',
  practice_session_completed: '這次練習已經完成，不能放棄。',
  provider_unavailable: '出題與解說模型目前無法使用。',
  source_file_missing: '找不到這份教材的原始檔，請重新加入檔案。',
  source_retry_conflict: '這份教材已經有一項進行中的作業。',
  source_retry_not_allowed: '這份教材目前的狀態不能重試。',
  translation_provider_unavailable: '翻譯需要的模型目前無法使用。',
  unauthorized: '本機服務拒絕了這個要求，請重新開啟 Cert Prep。',
};

export const CORE_TEXTS = defineTexts(
  {
    pageTitles: {
      capture: 'Capture Workbench',
      questions: 'Questions',
      wholeSource: 'Whole source',
      randomDraw: 'Random draw',
      wrongAnswerSummary: 'Wrong-answer summary',
      wrongAnswerRetry: 'Wrong-answer retry',
      runtime: 'Manage Runtime',
    },
    applicationActions: 'Application actions',
    manageRuntime: 'Manage runtime',
    closeRuntimeManager: 'Close runtime manager',
    working: 'Working...',
    workspaceNavigation: 'Workspace navigation',
    studyPages: 'Study pages',
    studyMode: 'Study mode',
    studyGroups: { build: 'Build', practice: 'Practice', review: 'Review' },
    studyWorkspace: 'Study workspace',
    installBackendFirst:
      'Install the Python backend runtime to open the local workspace.',
    selectProjectFirst: 'Select or create a project.',
    copyright: '© 2026 Cert Prep contributors / Public Alpha',
    productLinks: 'Product links',
    documents: {
      documentation: 'Documentation',
      privacyPolicy: 'Privacy Policy',
      license: 'License',
      thirdPartyNotices: 'Third-Party Notices',
      changelog: 'Changelog',
    },
    about: {
      open: 'About Cert Prep',
      close: 'Close About Cert Prep',
      channel: 'unsigned_public_alpha',
      unsignedNote:
        "This Windows 11 x64 public alpha is not code-signed. Windows SmartScreen may warn before installation. Compare the installer's SHA-256 digest with the value published on the GitHub Release before running it.",
      localDataNote:
        'Source files, generated questions, practice answers, and the database remain on this device. Network access is limited to release, runtime, and model downloads.',
      links: 'About Cert Prep links',
      privacy: 'Privacy',
      thirdPartyNotices: 'Third-party notices',
    },
    workspaceReady:
      'Workspace ready. Select a source to begin generating questions.',
    aiInferredAnswer: 'System-inferred answer',
    aiInferredAnswerDescription:
      'The answer was inferred automatically, by the local AI model or a dictionary rule, and has not been confirmed. Check it against the source.',
    requestFailed: 'The local cert prep service did not complete the request.',
    /** Replaces the browser's own words for a request that got no answer. */
    noConnection: null as string | null,
    requestErrors: ENGLISH_REQUEST_ERRORS,
  },
  {
    pageTitles: {
      capture: '擷取教材',
      questions: '題目',
      wholeSource: '整份教材',
      randomDraw: '隨機抽題',
      wrongAnswerSummary: '錯題總覽',
      wrongAnswerRetry: '錯題重練',
      runtime: '管理執行環境',
    },
    applicationActions: '應用程式操作',
    manageRuntime: '管理執行環境',
    closeRuntimeManager: '關閉執行環境管理',
    working: '處理中…',
    workspaceNavigation: '工作區導覽',
    studyPages: '學習頁面',
    studyMode: '學習頁面',
    studyGroups: { build: '準備題目', practice: '練習', review: '複習' },
    studyWorkspace: '學習內容',
    installBackendFirst: '請先安裝本機服務，才能開啟工作區。',
    selectProjectFirst: '請選擇或建立專案。',
    copyright: '© 2026 Cert Prep 貢獻者 / 公開 Alpha',
    productLinks: '產品連結',
    documents: {
      documentation: '說明文件',
      privacyPolicy: '隱私權政策',
      license: '授權',
      thirdPartyNotices: '第三方授權',
      changelog: '更新紀錄',
    },
    about: {
      open: '關於 Cert Prep',
      close: '關閉「關於 Cert Prep」',
      channel: '未簽章的公開 Alpha',
      unsignedNote:
        '這個 Windows 11 x64 公開 Alpha 沒有程式碼簽章，安裝前 Windows SmartScreen 可能會提出警告。執行前，請核對安裝程式的 SHA-256 與 GitHub Release 公布的值是否相同。',
      localDataNote:
        '教材檔案、產生的題目、作答紀錄與資料庫都留在這台電腦上。只有下載新版本、執行環境與模型時才會使用網路。',
      links: '「關於 Cert Prep」的連結',
      privacy: '隱私權',
      thirdPartyNotices: '第三方授權',
    },
    workspaceReady: '工作區已就緒。選擇一份教材，就能開始產生題目。',
    aiInferredAnswer: '系統推定的答案',
    aiInferredAnswerDescription:
      '這個答案由本機的 AI 模型或詞典規則自動推定，尚未經人確認。請對照教材原文。',
    requestFailed: '本機服務沒有完成這個要求。',
    noConnection: '無法連線到本機服務。',
    requestErrors: CHINESE_REQUEST_ERRORS,
  },
);

export type PageTitleKey = keyof (typeof CORE_TEXTS)['en']['pageTitles'];
