import { defineTexts } from '../../core/domain';

export const RUNTIME_TEXTS = defineTexts(
  {
    heading: 'Manage runtime',
    close: 'Close runtime manager',
    cancel: 'Cancel',
    refreshAll: 'Refresh all',
    progress: 'Progress',
    sections: 'Runtime manager sections',
    details: 'Runtime details',
    provider: {
      region: 'LLM provider selection',
      policy: (preference: string) =>
        `LLM provider policy: ${preference} selection`,
      selected: 'Selected',
      effective: 'Effective',
      /** The service explains its choice in English; null leaves that out. */
      reason: (reason: string): string | null => reason,
      ollama: 'Ollama',
      fake: 'Fake LLM',
      runtime: 'LLM runtime',
      automatic: 'LLM runtime',
      unnamed: 'LLM provider',
      configuredModel: 'configured model',
    },
    backend: {
      title: 'Python backend',
      install: 'Install runtime',
      refresh: 'Refresh runtime',
      waiting: 'Waiting for Python backend runtime.',
      version: (python: string, mode: string) => `Python ${python} / ${mode}`,
      /** By the state the desktop host reports; without one, its own words. */
      states: {} as Readonly<Record<string, string>>,
      details: {} as Readonly<Record<string, string>>,
      starting: 'Starting Python backend runtime installation.',
      developer: 'Using the configured local development backend.',
    },
    capture: {
      installing: 'Installing Capture Runtime.',
      starting: 'Starting Capture Runtime.',
      checking: 'Checking Capture Runtime availability.',
      developer: 'Using the configured local development Capture Runtime.',
      requirementsNotLoaded: 'Capture Runtime requirements could not be loaded.',
    },
    engine: {
      installOllama: 'Install Ollama',
      refreshInstall: 'Refresh install',
      cancelInstall: 'Cancel install',
      statusUnavailable: (name: string) => `${name} status unavailable.`,
    },
    model: {
      title: 'Reasoning model',
      download: (model: string) => `Download ${model}`,
      retry: (model: string) => `Retry ${model}`,
      refresh: 'Refresh model',
      cancel: 'Cancel model',
      needsProvider: (provider: string) =>
        `Start or install ${provider} before using the reasoning model.`,
    },
    /**
     * The state of the engine and the model. The service says it in English;
     * the other languages say it from the reason code.
     */
    health: (health: HealthWords): string | null =>
      health.warning?.trim() || health.detail || null,
    states: {
      ready: 'Ready',
      waiting: 'Waiting',
      missing: 'Missing',
      unknown: 'Unknown',
      offline: 'Offline',
      cpu: 'CPU',
    },
    consent: {
      cancel: 'Cancel',
      install: 'Install',
      download: 'Download',
      close: 'Close',
      backendTitle: 'Install Python backend runtime',
      backendQuestion: 'Download the packaged Python backend runtime?',
      backendDetail:
        'The app verifies the downloaded runtime before it is extracted under your user app data.',
      modelTitle: 'Download reasoning model',
      modelQuestion: (model: string, provider: string) =>
        `Download ${model} with ${provider}?`,
      modelDetail:
        'This starts a background download and can take several minutes on a slower connection.',
      ollamaTitle: 'Install Ollama',
      ollamaQuestion: 'Install Ollama for local AI generation?',
      ollamaDetail:
        'This starts the official Windows installer. Return here and refresh the status if Windows asks for confirmation.',
    },
    jobs: {
      /** A job's own words from the service; null uses the texts below. */
      detail: (detail: string | null): string | null => detail,
      ollama: 'Ollama',
      ollamaModel: 'Ollama model',
      runtime: 'Runtime',
      /** By phase; a job that waits for the user counts as running. */
      download: {
        starting: 'Starting model download...',
        running: 'Model download is running.',
        waiting_for_user: 'Model download is running.',
        succeeded: 'Model download completed.',
        failed: 'Model download failed.',
        canceled: 'Model download canceled.',
        cancel_requested: 'Canceling model download.',
      },
      install: {
        starting: (name: string) => `Starting ${name} installation...`,
        running: (name: string) => `${name} installation is running.`,
        waiting_for_user: (name: string) =>
          `${name} needs confirmation in Windows.`,
        succeeded: (name: string) => `${name} installation completed.`,
        failed: (name: string) => `${name} installation failed.`,
        canceled: (name: string) => `${name} installation canceled.`,
        cancel_requested: (name: string) => `Canceling ${name} installation.`,
      },
      incomplete: 'The model download did not complete.',
      runtimeIncomplete: 'Runtime operation did not complete.',
      installStatusLost:
        'Runtime installation status could not be refreshed. Retry refresh to reconnect.',
      installProgressLost:
        'Runtime installation progress stream disconnected. Retry refresh to reconnect.',
      downloadStatusLost:
        'Model download status could not be refreshed. Retry refresh to reconnect.',
      downloadProgressLost:
        'Model download progress stream disconnected. Retry refresh to reconnect.',
    },
    device: {
      title: 'Computing device',
      choose: 'Choose the computing device',
      tabs: {
        runtime: 'Runtime',
        device: 'Computing device',
        attention: 'Needs attention',
      },
      options: {
        auto: 'Automatic (recommended)',
        cpu: 'CPU only (slower)',
        dedicated: 'Dedicated graphics card',
        integrated: 'Integrated graphics',
        notSelectable:
          'The type of this graphics card is unknown, so it cannot be chosen',
        missingAdapter: 'Previously chosen graphics card',
        missingAdapterNote: 'This graphics card is not found at the moment',
      },
      automatic: 'automatic',
      status: {
        verified: (name: string) => `In use: ${name}`,
        cpuVerified: 'In use: CPU',
        mismatch: (requested: string, observed: string) =>
          `Planned ${requested}, actually using ${observed}`,
        pendingVerification: 'Confirmed once the model is loaded',
        pendingSwitch: 'Switches after the current work is finished',
        adapterMissing:
          'The chosen graphics card is not found; using the automatic choice',
        notApplicable: 'Ollama chooses the computing device on this computer',
        serverNotRunning:
          'Ollama is not running yet; this choice applies when it starts',
        savedWhileExternal:
          'The choice is saved and applies when Cert Prep starts Ollama itself',
      },
      external: {
        meaning:
          'Ollama already runs outside Cert Prep (for example from the system tray). Cert Prep does not change it and cannot tell which device it uses.',
        action:
          'To let Cert Prep choose the device, quit Ollama from the system tray, then press “Refresh all”.',
      },
      errors: {
        saveFailed: (reason: string) =>
          `The device choice could not be saved: ${reason}`,
        unknownDevice:
          'This graphics card cannot be chosen at the moment. Refresh and try again',
        noReason: 'the service gave no reason',
      },
    },
    update: {
      runtimes: {
        python_backend: 'the local service',
        capture_runtime: 'Capture Runtime',
      } as Readonly<Record<string, string>>,
      otherRuntime: 'a runtime',
      join: (names: readonly string[]) => names.join(' and '),
      applying: (subject: string, seconds: number | null) =>
        seconds === null
          ? `Applying the update: updating ${subject}`
          : `Applying the update: updating ${subject} (about ${seconds} ${seconds === 1 ? 'second' : 'seconds'})`,
      progress: 'Update progress',
      completed: (completed: number, total: number) =>
        `${completed}/${total} done`,
      succeeded: 'The update has been applied.',
      failed: (error: string) =>
        `The update could not be applied: ${error}. The previous runtime is still on this computer, unchanged.`,
      unknownError: 'unknown error',
      dismiss: 'Close the update notice',
    },
  },
  {
    heading: '管理執行環境',
    close: '關閉執行環境管理',
    cancel: '關閉',
    refreshAll: '全部重新整理',
    progress: '進度',
    sections: '執行環境的分頁',
    details: '執行環境明細',
    provider: {
      region: '出題與解說使用的模型',
      policy: (preference: string) => `模型來源：${preference}`,
      selected: '選擇的模型',
      effective: '使用中的模型',
      reason: () => null,
      ollama: 'Ollama',
      fake: '測試用模型',
      runtime: '模型執行環境',
      automatic: '自動選擇',
      unnamed: '模型執行環境',
      configuredModel: '設定的模型',
    },
    backend: {
      title: '本機服務',
      install: '安裝本機服務',
      refresh: '更新安裝狀態',
      waiting: '等待本機服務啟動。',
      version: (python: string) => `Python ${python}`,
      states: {
        missing: '尚未安裝',
        installed: '已安裝',
        starting: '啟動中',
        running: '執行中',
        stopped: '已停止',
        queued: '等待中',
        succeeded: '已完成',
        failed: '失敗',
        error: '失敗',
      },
      details: {
        missing: '這台電腦還沒有安裝本機服務。',
        installed: '本機服務已安裝，但沒有啟動。',
        queued: '準備安裝本機服務。',
        starting: '正在啟動本機服務。',
        running: '正在準備本機服務。',
        succeeded: '本機服務安裝完成。',
      },
      starting: '開始安裝本機服務。',
      developer: '使用開發用的本機服務。',
    },
    capture: {
      installing: '正在安裝辨識執行環境。',
      starting: '正在啟動辨識執行環境。',
      checking: '正在確認辨識執行環境。',
      developer: '使用開發用的辨識執行環境。',
      requirementsNotLoaded: '無法取得辨識執行環境的元件清單。',
    },
    engine: {
      installOllama: '安裝 Ollama',
      refreshInstall: '更新安裝狀態',
      cancelInstall: '取消安裝',
      statusUnavailable: (name: string) => `無法取得 ${name} 的狀態。`,
    },
    model: {
      title: '出題與解說模型',
      download: (model: string) => `下載 ${model}`,
      retry: (model: string) => `重新下載 ${model}`,
      refresh: '更新下載狀態',
      cancel: '取消下載',
      needsProvider: (provider: string) =>
        `請先安裝或啟動 ${provider}，才能使用這個模型。`,
    },
    health: (health: HealthWords) => {
      if (health.available) {
        return health.warning
          ? '可以使用，但沒有用到顯示卡，速度會比較慢。'
          : '可以使用。';
      }
      switch (health.reason) {
        case 'ollama_missing':
          return 'Ollama 尚未安裝。';
        case 'ollama_not_running':
          return 'Ollama 沒有啟動。';
        case 'model_missing':
          return '模型尚未下載。';
        default:
          return '目前無法使用。';
      }
    },
    states: {
      ready: '可以使用',
      waiting: '等待中',
      missing: '尚未安裝',
      unknown: '不明',
      offline: '無法使用',
      cpu: '使用 CPU',
    },
    consent: {
      cancel: '取消',
      install: '安裝',
      download: '下載',
      close: '關閉',
      backendTitle: '安裝本機服務',
      backendQuestion: '要下載 Cert Prep 的本機服務嗎？',
      backendDetail: '下載的檔案通過檢查後，才會解壓縮到您的應用程式資料夾。',
      modelTitle: '下載出題與解說模型',
      modelQuestion: (model: string, provider: string) =>
        `要用 ${provider} 下載 ${model} 嗎？`,
      modelDetail: '下載會在背景進行，網路較慢時可能需要幾分鐘。',
      ollamaTitle: '安裝 Ollama',
      ollamaQuestion: '要安裝 Ollama，在這台電腦上執行 AI 嗎？',
      ollamaDetail:
        '這會啟動官方的 Windows 安裝程式。如果 Windows 要求確認，請在確認後回到這裡更新狀態。',
    },
    jobs: {
      detail: () => null,
      ollama: 'Ollama',
      ollamaModel: 'Ollama 模型',
      runtime: '執行環境',
      download: {
        starting: '準備下載模型…',
        running: '正在下載模型。',
        waiting_for_user: '正在下載模型。',
        succeeded: '模型下載完成。',
        failed: '模型下載失敗。',
        canceled: '已取消下載模型。',
        cancel_requested: '正在取消下載模型。',
      },
      install: {
        starting: (name: string) => `準備安裝 ${name}…`,
        running: (name: string) => `正在安裝 ${name}。`,
        waiting_for_user: (name: string) => `請在 Windows 確認安裝 ${name}。`,
        succeeded: (name: string) => `${name} 安裝完成。`,
        failed: (name: string) => `${name} 安裝失敗。`,
        canceled: (name: string) => `已取消安裝 ${name}。`,
        cancel_requested: (name: string) => `正在取消安裝 ${name}。`,
      },
      incomplete: '模型沒有下載完成。',
      runtimeIncomplete: '執行環境的作業沒有完成。',
      installStatusLost: '無法更新安裝狀態，請再按一次「更新安裝狀態」。',
      installProgressLost: '安裝進度中斷，請按「更新安裝狀態」。',
      downloadStatusLost: '無法更新下載狀態，請再按一次「更新下載狀態」。',
      downloadProgressLost: '下載進度中斷，請按「更新下載狀態」。',
    },
    device: {
      title: '運算裝置',
      choose: '選擇運算裝置',
      tabs: {
        runtime: '執行環境',
        device: '運算裝置',
        attention: '需要注意',
      },
      options: {
        auto: '自動（建議）',
        cpu: '只用 CPU（較慢）',
        dedicated: '獨立顯示卡',
        integrated: '內建顯示卡',
        notSelectable: '無法判斷這張顯示卡的類型，不能選擇',
        missingAdapter: '先前選擇的顯示卡',
        missingAdapterNote: '目前找不到這張顯示卡',
      },
      automatic: '自動',
      status: {
        verified: (name: string) => `正在使用：${name}`,
        cpuVerified: '正在使用：CPU',
        mismatch: (requested: string, observed: string) =>
          `預定 ${requested}，實際使用 ${observed}`,
        pendingVerification: '載入模型後確認',
        pendingSwitch: '目前的工作完成後切換',
        adapterMissing: '找不到選擇的顯示卡，暫用自動選擇',
        notApplicable: '這台電腦由 Ollama 自行決定運算裝置',
        serverNotRunning: 'Ollama 尚未啟動；啟動時會套用這個選擇',
        savedWhileExternal: '選擇會先儲存，Cert Prep 自行啟動 Ollama 時套用',
      },
      external: {
        meaning:
          'Ollama 已在別處執行（例如系統匣），Cert Prep 不會更改它，也無法得知它用哪個裝置。',
        action:
          '若要由 Cert Prep 選擇裝置，請從系統匣結束 Ollama，再按「全部重新整理」。',
      },
      errors: {
        saveFailed: (reason: string) => `無法儲存裝置選擇：${reason}`,
        unknownDevice: '這張顯示卡目前無法選擇，請重新整理後再試',
        noReason: '本機服務沒有說明原因',
      },
    },
    update: {
      runtimes: {
        python_backend: '本機服務',
        capture_runtime: '辨識執行環境',
      },
      otherRuntime: '執行環境',
      join: (names: readonly string[]) => names.join('與'),
      applying: (subject: string, seconds: number | null) =>
        seconds === null
          ? `正在套用更新：更新${subject}`
          : `正在套用更新：更新${subject}（約需 ${seconds} 秒）`,
      progress: '更新進度',
      completed: (completed: number, total: number) =>
        `已完成 ${completed}/${total}`,
      succeeded: '更新已套用完成。',
      failed: (error: string) =>
        `套用更新失敗：${error}。先前的執行環境仍保留在電腦上，未被更動。`,
      unknownError: '未知的錯誤',
      dismiss: '關閉更新通知',
    },
  },
);

/** What the service reports about the engine and the model. */
interface HealthWords {
  readonly available: boolean;
  readonly reason: string | null;
  readonly detail: string | null;
  readonly warning: string | null;
}

export type RuntimeTexts = (typeof RUNTIME_TEXTS)['en'];
