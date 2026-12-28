import { defineTexts } from '../../core/domain';

export const CAPTURE_TEXTS = defineTexts(
  {
    heading: 'Capture Workbench',
    sources: 'Sources',
    description:
      'Saved to project. Cert Prep installs and starts Capture Runtime only after explicit user actions. PDF and image sources are processed by @gx-capture/capture-workbench-ui after OCR is separately consented in Capture Runtime. Recordings are imported on the Sources page.',
    registration: {
      runtime_unavailable: 'Capture Runtime unavailable',
      registering: 'Registering Capture Workbench',
      ready: 'Element registered',
      error: 'Capture Workbench could not start',
    },
    chooseSource:
      'Choose a source to run through Capture Workbench and Capture Runtime.',
    ready:
      'Capture Workbench is ready. Capture Runtime can process PDF and image sources after the explicit OCR consent step. Import recordings on the Sources page.',
    completed: (filename: string) =>
      `Completed ${filename}. Saved to your project.`,
    noText: 'No text was recognized.',
    runtimeUnavailable: 'Capture Runtime is unavailable',
    runtimeUnavailableDetail: 'Capture Runtime is unavailable.',
    /** By the state the desktop host reports; without one, its own words. */
    runtimeStates: {} as Readonly<Record<string, string>>,
    installRuntime: 'Install Capture Runtime',
    startRuntime: 'Start Capture Runtime',
    checkingRecognition: 'Checking OCR compute availability before import...',
    recognitionUnavailable: 'OCR preflight is unavailable',
    recognitionUnavailableDetail: 'Capture Runtime OCR preflight is unavailable.',
    retryRecognitionCheck: 'Retry OCR preflight',
    accelerated: 'OCR acceleration enabled (DirectML).',
    cpuFallback: 'no compatible GPU/DML, CPU may be slower',
    runtimeNotReady: 'Capture Runtime is not ready.',
    recognitionCheckMissing:
      'Capture Runtime did not return the required OCR compute preflight.',
    recognitionCheckFailed: 'Capture Runtime OCR preflight could not be loaded.',
    projectRequired: 'Select a Cert Prep project before capturing a document.',
    versionIncompatible: (version: string, expectedMinor: number) =>
      `Capture runtime ${version} is incompatible with client runtime minor ${expectedMinor} while the client is on 0.x.`,
    kindUnsupported: (kind: string) =>
      `Capture Runtime does not support ${kind.toUpperCase()} capture.`,
    requirements: {
      'text-recognition': 'Text recognition',
      'speech-recognition': 'Speech recognition',
    },
    requirementUnavailable: (requirement: string, detail: string | null) =>
      `${requirement} is unavailable. ${detail ?? 'The runtime requirement is unavailable.'}`,
    requirementChecking: (requirement: string) =>
      `Capture Runtime is checking the installed ${requirement.toLowerCase()} engine after an update. Try again in a moment.`,
    review: {
      reviewTitle: 'Review capture text',
      originalText: 'Original capture',
      reviewedText: 'Reviewed text',
      confirmReview: 'Confirm capture',
    },
    result: {
      heading: 'Capture document saved',
      file: 'File',
      bytes: 'Bytes',
      schema: 'Schema',
      blocks: 'Blocks',
      structuringDevice: 'Structuring device',
      unknownDevice: 'Unknown',
      provenance: 'Extraction provenance',
      provenances: {} as Readonly<Record<string, string>>,
      sourceStatus: 'Cert Prep status',
      sourceStatuses: {} as Readonly<Record<string, string>>,
      waitingForSource: 'Waiting for saved source refresh',
      chunks: 'Source chunks',
      extraction: 'Extraction',
      extractions: {} as Readonly<Record<string, string>>,
      export: 'Export',
      downloadMarkdown: 'Download Markdown',
      preparingMarkdown: 'Preparing Markdown...',
      markdownFailed: 'Markdown download failed. Please try again.',
    },
  },
  {
    heading: '擷取教材',
    sources: '教材',
    description:
      '從 PDF 或圖片擷取文字，檢查後存進專案。需要的元件只有在您按下安裝或啟動後才會下載或執行。錄音請在「教材」頁加入。',
    registration: {
      runtime_unavailable: '辨識執行環境無法使用',
      registering: '準備中',
      ready: '已就緒',
      error: '無法啟動擷取功能',
    },
    chooseSource: '選擇一份 PDF 或圖片，開始擷取文字。',
    ready:
      '可以開始擷取 PDF 與圖片。第一次使用時，會先請您同意安裝文字辨識。錄音請在「教材」頁加入。',
    completed: (filename: string) => `${filename} 已擷取完成，並存進專案。`,
    noText: '沒有辨識到文字。',
    runtimeUnavailable: '辨識執行環境無法使用',
    runtimeUnavailableDetail: '辨識執行環境目前無法使用。',
    runtimeStates: {
      checking: '正在確認辨識執行環境。',
      missing: '辨識執行環境尚未安裝。',
      installed: '辨識執行環境已安裝，但沒有啟動。',
      queued: '正在準備辨識執行環境。',
      starting: '正在啟動辨識執行環境。',
      running: '辨識執行環境正在執行。',
    },
    installRuntime: '安裝辨識執行環境',
    startRuntime: '啟動辨識執行環境',
    checkingRecognition: '正在確認文字辨識可以使用的運算裝置…',
    recognitionUnavailable: '無法使用文字辨識',
    recognitionUnavailableDetail: '辨識執行環境無法確認運算裝置。',
    retryRecognitionCheck: '重新確認',
    accelerated: '文字辨識使用顯示卡加速（DirectML）。',
    cpuFallback: '沒有可用的顯示卡，改用 CPU 辨識，速度可能較慢。',
    runtimeNotReady: '辨識執行環境尚未就緒。',
    recognitionCheckMissing: '辨識執行環境沒有回報運算裝置。',
    recognitionCheckFailed: '無法確認文字辨識的運算裝置。',
    projectRequired: '請先選擇專案，再擷取教材。',
    versionIncompatible: (version: string) =>
      `辨識執行環境的版本 ${version} 與這個版本的 Cert Prep 不相容，請更新 Cert Prep。`,
    kindUnsupported: (kind: string) =>
      `辨識執行環境不支援這種檔案（${kind.toUpperCase()}）。`,
    requirements: {
      'text-recognition': '文字辨識',
      'speech-recognition': '語音辨識',
    },
    requirementUnavailable: (requirement: string) =>
      `${requirement}目前無法使用，可能尚未安裝，或安裝後無法執行。`,
    requirementChecking: (requirement: string) =>
      `更新後正在檢查已安裝的${requirement}，請稍後再試。`,
    review: {
      reviewTitle: '檢查擷取的文字',
      originalText: '原本擷取的文字',
      reviewedText: '檢查後的文字',
      confirmReview: '確認並儲存',
    },
    result: {
      heading: '已存進專案',
      file: '檔案',
      bytes: '大小（位元組）',
      schema: '資料格式',
      blocks: '文字區塊',
      structuringDevice: '整理文字的裝置',
      unknownDevice: '不明',
      provenance: '擷取紀錄',
      provenances: { recorded: '已記錄', reconstructed: '由舊資料推回' },
      sourceStatus: '教材狀態',
      sourceStatuses: {
        processing: '處理中',
        cancel_requested: '取消中',
        canceled: '已取消',
        ready: '可用',
        no_text_detected: '沒有辨識到文字',
        extraction_failed: '擷取失敗',
        transcription_failed: '錄音處理失敗',
      },
      waitingForSource: '等待教材更新',
      chunks: '段落',
      extraction: '擷取方式',
      extractions: {
        text_recognition: '文字辨識',
        transcription: '語音轉文字',
        text_layer: '檔案內的文字',
        none: '無',
      },
      export: '匯出',
      downloadMarkdown: '下載 Markdown',
      preparingMarkdown: '正在準備 Markdown…',
      markdownFailed: '無法下載 Markdown，請再試一次。',
    },
  },
);

export type CaptureTexts = (typeof CAPTURE_TEXTS)['en'];
