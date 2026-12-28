# 語言模型佈建（LLM Provisioning）

程式：`apps/cert-prep-backend/src/cert_prep_backend/llm_provisioning`。

## 負責與不負責

負責：

- 檢查與安裝本機端必要的執行環境元件（例如 Ollama 執行環境、Ollama 語言模型）。
- 維護語言模型安裝工作（`LLMInstallationJob`：安裝 Ollama 與下載模型）的完整生命週期（排隊、啟動、進度更新、取消、等待使用者、重啟收回）。
- 管理安裝工作聚合的記憶體快取與 SQLite 持久化儲存。
- 提供安裝需求與工作狀態的查詢、取消與 SSE（Server-Sent Events）事件串流。

不負責：

- Capture SDK 的設定、來源證明與安裝（屬於擷取整合 Capture Integration）。
- 打包好的 Python 與 Capture Runtime 本機安裝（屬於桌面端 Tauri 宿主，在 Rust 中使用不同的 DTO 與種類處理）。
- 語言模型的推論、選擇、設定檔與執行模式（屬於 AI 供應 AI Providers）。
- 機器硬體盤點（`/llm/machine-inventory` 由 AI 供應的 router 呼叫 `inspect_machine`）。

## 用語

| 中文                 | 程式名稱                           | 意思                                                       |
| -------------------- | ---------------------------------- | ---------------------------------------------------------- |
| 語言模型安裝         | `LLMInstallationJob`           | 安裝或檢查 Ollama 執行環境與語言模型等本機元件的背景工作   |
| 語言模型安裝目標     | `LLMInstallationTarget`        | 安裝工作的需求種類、供應者名稱與模型                       |
| 語言模型安裝階段     | `LLMInstallationPhase`         | 安裝工作的技術階段，例如排隊、執行中、提交中等             |
| 語言模型安裝進度     | `LLMInstallationProgress`      | 安裝工作的進度更新：說明、完成度、總量、階段與是否可取消   |
| 語言模型安裝快照     | `LLMInstallationSnapshot`      | 語言模型安裝工作對外的序列化檢視                           |
| 語言模型安裝已取消   | `LLMInstallationCanceledError` | 安裝工作已取消而拒絕狀態轉換的錯誤                         |
| 語言模型需求種類     | `LLMRequirementKind`           | 可安裝的本機相依類別，例如 Ollama 執行環境或模型           |
| 語言模型安裝狀態     | `LLMInstallationStatus`        | 語言模型安裝工作的生命週期狀態                             |
| 語言模型需求快照     | `LLMRequirementSnapshot`       | 本機語言模型需求的可用性快照                               |
| 語言模型安裝進度訊息 | `LLMInstallProgress`           | 具體安裝器回報的進度訊息                                   |
| 語言模型佈建裝配     | `LLMInstallation`              | 聚合儲存庫、安裝器目錄與背景工作的裝配容器                 |
| 安裝工作儲存庫埠     | `LLMInstallationJobs`          | 管理安裝工作聚合的記憶體快取與 SQLite 持久化介面           |
| 安裝器目錄埠         | `LLMInstallers`                | 設定的安裝通道目錄介面，依需求種類排序與選定模型           |
| 背景工作埠           | `LLMInstallationWork`          | 工作執行緒持有、排程與取消信號介面                         |
| 工作執行緒埠         | `LLMInstallationWorker`        | 背景工作執行緒的等待介面                                   |
| 安裝器介面           | `LLMInstaller`                 | 單一通道的可用性需求與安裝執行規格                         |
| 設定的安裝器目錄     | `ConfiguredLLMInstallers`      | 滿足 `LLMInstallers` 的具體轉接器                      |
| 語言模型安裝器       | `LLMModelInstaller`                | 銜接 AI 供應的語言模型下載與驗證轉接器                     |
| 執行緒背景工作轉接器 | `ThreadLLMInstallationWork`    | 滿足 `LLMInstallationWork` 的具體執行緒與 Event 轉接器 |
| 安裝工作儲存庫       | `LLMInstallationJobRepository` | 滿足 `LLMInstallationJobs` 的儲存庫轉接器              |

## 聚合與不變條件

```mermaid
classDiagram
  class LLMInstallationJob {
    id: str
    target: LLMInstallationTarget
    status: LLMInstallationStatus
    phase: LLMInstallationPhase
    cancellable: bool
    detail: str
    completed: int | None
    total: int | None
    created_at: datetime
    updated_at: datetime
    commit_started_at: datetime | None
    error: str | None
    is_active: bool
    is_terminal: bool
    is_cancellation_requested: bool
    is_canceled: bool
    start(detail, now) LLMInstallationJob
    record_progress(progress, now) LLMInstallationJob
    cancel(now) LLMInstallationJob
    wait_for_user(detail, total, now) LLMInstallationJob
    complete(detail, completed, total, now) LLMInstallationJob
    fail(error, detail, now) LLMInstallationJob
    acknowledge_cancellation(now) LLMInstallationJob
    recover_after_restart(now) LLMInstallationJob
    snapshot() LLMInstallationSnapshot
  }
  class LLMInstallationTarget {
    kind: LLMRequirementKind
    provider: str
    model: str
  }
  class LLMInstallationPhase {
    value: str
  }
  class LLMInstallationProgress {
    detail: str | None
    completed: int | None
    total: int | None
    phase: LLMInstallationPhase | str | None
    cancellable: bool | None
  }
  class LLMInstallationStatus {
    <<enumeration>>
    queued
    running
    cancel_requested
    canceled
    waiting_for_user
    succeeded
    failed
  }
  LLMInstallationJob --> LLMInstallationTarget
  LLMInstallationJob --> LLMInstallationPhase
  LLMInstallationJob --> LLMInstallationStatus
  LLMInstallationJob ..> LLMInstallationProgress : record_progress
```

```mermaid
stateDiagram-v2
  [*] --> queued : 排入新安裝工作
  [*] --> succeeded : 需求已可用，直接建立成功工作
  queued --> running : 執行緒啟動 (starting)
  queued --> canceled : 執行前取消
  running --> running : 記錄進度 (含 committing)
  running --> waiting_for_user : 安裝器回傳等待使用者
  running --> succeeded : 安裝器正常返回
  running --> failed : 安裝拋出例外
  running --> cancel_requested : 接受取消請求 (canceling)
  waiting_for_user --> cancel_requested : 接受取消請求 (canceling)
  cancel_requested --> canceled : 工作確認取消或重啟收回
  waiting_for_user --> succeeded : 輪詢觀察到需求已可用
  queued --> failed : 重啟收回 (interrupted)
  running --> failed : 重啟收回 (interrupted)
```

| 起始狀態 (From)    | 目標狀態 (To)      | 觸發動作／條件 (Trigger)                                             |
| ------------------ | ------------------ | -------------------------------------------------------------------- |
| 無（新工作）       | `queued`           | 需求尚未就緒、可安裝，且無進行中的工作                               |
| 無（新工作）       | `succeeded`        | 需求已就緒；直接建立持久化的成功工作                                 |
| `queued`           | `running`          | 背景工作執行緒啟動；階段設為 `starting`                              |
| `queued`           | `canceled`         | 工作執行前被取消                                                     |
| `running`          | `running`          | 接收到進度更新；包含進入提交邊界（階段設為 `committing` 且不可取消） |
| `running`          | `waiting_for_user` | 安裝器返回等待使用者狀態（例如需手動啟動服務或確認）                 |
| `running`          | `succeeded`        | 安裝器正常返回非 waiting 狀態                                        |
| `running`          | `failed`           | 安裝過程中捕捉到未預期的例外                                         |
| `running`          | `cancel_requested` | 接受取消請求；階段設為 `canceling`                                   |
| `waiting_for_user` | `cancel_requested` | 接受取消請求；階段設為 `canceling`                                   |
| `cancel_requested` | `canceled`         | 工作執行緒收尾確認取消，或應用程式重啟時收回                         |
| `waiting_for_user` | `succeeded`        | 檢視／輪詢工作狀態時，探測發現需求已可用                             |
| `queued`           | `failed`           | 應用程式重啟收回中斷工作；階段設為 `interrupted`                     |
| `running`          | `failed`           | 應用程式重啟收回中斷工作；階段設為 `interrupted`                     |
| `waiting_for_user` | `waiting_for_user` | 應用程式重啟，但重新探測後需求仍未就緒（狀態保持不變）               |

### 故意保留的特殊路徑

- **終態後的延遲進度更新（Late progress after a terminal state returns to running）**：目前進度處理邏輯在工作已進入終態（`succeeded` 或 `failed`）後若仍收到進度回報，不會拋出錯誤，而是會將狀態更新回 `running`（這是安裝進度處理既有的行為，刻意保留）。
- **等待中工作的取消保留在要求取消（Cancelling a waiting job stays `cancel_requested` until restart）**：取消處於 `waiting_for_user` 狀態的工作時，由於沒有活躍的工作執行緒來收尾確認，工作狀態會停留在 `cancel_requested`，直到應用程式重新啟動執行 `recover_llm_installations` 時才會轉為 `canceled`。
- **安裝後探測錯誤發生在處理常式外（Post-install probe errors）**：安裝器正常執行返回後呼叫 `requirement()` 若發生例外，會在工作執行緒的例外捕捉區塊外拋出。
- **正常返回即視為成功（A normal return becomes success even if still unavailable）**：只要安裝器正常執行完畢（且非回傳 `waiting_for_user`），用例即將工作終態標為 `succeeded`，不會強制要求後續探測的 `requirement().available` 必須為 `True`。

### 不變條件與規則

- `committing` 是一個技術階段（`LLMInstallationPhase.COMMITTING`），而非狀態列舉。進入提交階段後，工作變為不可取消（`cancellable = False`），並記錄 `commit_started_at`；後續進度更新維持提交中且不可取消。
- 已提交成功的安裝工作不允許被取消；若對已提交且成功的工作呼叫取消，會引發 `OperationNotCancellableError`。
- 跨工作唯一性：同一個需求種類（`LLMRequirementKind`）同時只能存在一個進行中（active: `queued`, `running`, `cancel_requested`, `waiting_for_user`）的工作。此規則由 `LLMInstallationJobRepository` 的鎖與 SQLite 資料庫的局部唯一索引共同維護，而非由單一聚合自己維護。
- 重試政策：終態後重試會建立一筆新的安裝工作，安裝流程不維護自動重試或退避迴圈。
- 聚合不直接依賴 `Event`、`Lock`、`Thread`、`sqlite3`、UUID 產生或系統時鐘，所有時間與 ID 皆由外部注入。

## 用例

| 用例             | 程式名稱                        | 說明                                                     |
| ---------------- | ------------------------------- | -------------------------------------------------------- |
| 列出語言模型需求 | `list_llm_requirements`     | 依序評估所有已設定的安裝需求                             |
| 開始語言模型安裝 | `start_llm_installation`    | 檢查需求、驗證可安裝性、重用進行中工作或排入新工作       |
| 下載選定的模型   | `download_selected_model`       | 依選定的模型種類進入安裝流程                             |
| 查看語言模型安裝 | `view_llm_installation`     | 讀取工作狀態，若為等待使用者狀態則嘗試重新探測需求       |
| 取消語言模型安裝 | `cancel_llm_installation`   | 要求取消進行中的工作，並呼叫安裝器的取消回呼             |
| 執行語言模型安裝 | `perform_llm_installation`  | 背景工作執行安裝、記錄進度並以聚合更新終態               |
| 收回語言模型安裝 | `recover_llm_installations` | 應用程式啟動時原子收回資料庫中的中斷工作                 |
| 停止語言模型安裝 | `stop_llm_installations`    | 應用程式關閉時請求取消所有進行中工作並等候工作執行緒結束 |

## 主要流程

```mermaid
sequenceDiagram
  participant Client as 呼叫端／前端
  participant Router as LLM provisioning router
  participant Cases as 用例
  participant Jobs as LLMInstallationJobRepository
  participant Work as ThreadLLMInstallationWork
  participant Installer as LLMInstaller
  Client->>Router: POST /llm/installations (kind in JSON body)
  Router->>Cases: start_llm_installation / download_selected_model
  Cases->>Installer: requirement()
  alt 需求已就緒 (available)
    Cases->>Jobs: 建立 succeeded 快照並持久化
    Cases-->>Router: HTTP 202（已完成快照）
  else 需求尚未就緒
    Cases->>Installer: validate_installable()
    Cases->>Jobs: find_active_or_create(target)
    alt 已有進行中工作
      Cases-->>Router: HTTP 202（重用工作快照）
    else 建立新工作
      Cases->>Work: prepare(job_id) 與 schedule(job_id, worker)
      Work-->>Cases: 排入背景工作
      Cases-->>Router: HTTP 202（排隊中工作快照）
      Work->>Cases: perform_llm_installation
      Cases->>Jobs: start(detail)（狀態轉為 running）
      Cases->>Installer: install(progress_callback)
      loop 安裝進度回報
        Installer->>Cases: _record_progress
        Cases->>Jobs: record_progress（更新階段、計數或 committing）
      end
      Installer-->>Cases: 返回狀態
      Cases->>Jobs: complete / wait_for_user / fail
    end
  end
```

`create_app` 把 `LLMInstallationJobRepository`、`ConfiguredLLMInstallers` 與 `ThreadLLMInstallationWork` 組合封裝為 `LLMInstallation` 放在 `app.state.llm_installation`。router 只依 port 呼叫用例。

## 埠與轉接器（Ports and Adapters）

### 埠（Ports）

- `LLMInstallationJobs`：安裝工作聚合儲存庫介面，提供工作的查詢、建立、更新、列表與重啟收回。
- `LLMInstallers`：設定的安裝通道目錄介面，提供按種類順序排列的安裝器清單、指定種類查詢與選定模型種類。
- `LLMInstaller`：單一安裝通道介面，提供可用性需求探測（`requirement()`）與安裝執行（`install()`）；可選支援 `validate_installable()` 與 `cancel()`。
- `LLMInstallationWork`：背景工作技術排程介面，管理執行緒排程、取消信號與工作執行緒 join。
- `LLMInstallationWorker`：工作執行緒介面，提供帶超時的 `join()`。
- 時鐘與 ID 產生：`clock` (`Callable[[], datetime]`) 與 `new_id` (`Callable[[], str]`)。

### 轉接器（Adapters）

- `LLMInstallationJobRepository`：位於 `infrastructure/repository.py`，滿足 `LLMInstallationJobs`，擁有 reentrant lock、記憶體字典快取與可選的 SQLite 持久化。
- `ConfiguredLLMInstallers`：位於 `infrastructure/installers.py`，滿足 `LLMInstallers`，支援預設安裝器、選定模型種類與覆寫。
- `LLMModelInstaller`：位於 `infrastructure/installers.py`，滿足 `LLMInstaller`，銜接 AI 供應的 `ModelDownloadProvider` 與 `ModelOnboardingProvider`，提供模型準備、下載拉取與驗證承諾。
- `ThreadLLMInstallationWork`：位於 `infrastructure/manager.py`，滿足 `LLMInstallationWork`，技術持有 `threading.Thread` 與 `threading.Event` 取消信號。

## 與其他上下文的關係

- **AI 供應（AI Providers）**：透過 `LLMModelInstaller` 銜接 `ModelDownloadProvider` 與 `ModelOnboardingProvider`；`/llm/machine-inventory` 委派給 AI 供應的 `inspect_machine`。AI 供應不依賴語言模型佈建。
- **擷取整合（Capture Integration）**：Capture SDK 的安裝與設定屬於擷取整合（`capture-runtime` 路由），語言模型佈建不處理 Capture SDK 的安裝。
- **桌面端（Tauri）**：打包好的 Python 與 Capture Runtime 本機安裝屬於 Tauri 桌面端，在 Rust 中使用不同的 DTO 與種類處理，不與後端的語言模型安裝混淆。
- **教材來源、題目編寫、練習與複習**：語言模型佈建不直接依賴這些上下文。

## 規則與資料來源

- **資料表**：`llm_installation_jobs`（SQLite 表，定義在 `platform/database.py`，具有部分唯一索引限制同一需求種類只能有一個進行中的工作）。
- **HTTP 路由與對應用例**：
  - `GET /llm/requirements` -> `list_llm_requirements`
  - `GET /llm/machine-inventory` -> 由 AI 供應的 router 呼叫 `inspect_machine`
  - `POST /llm/installations`（JSON 內含 `kind`） -> `start_llm_installation`
  - `GET /llm/installations/{job_id}` -> `view_llm_installation`
  - `DELETE /llm/installations/{job_id}` -> `cancel_llm_installation`
- **SSE 串流路由（定義在 `llm_provisioning/api/operation_events.py`，串流由 `platform/sse.py` 提供，工作進入 `TERMINAL_JOB_STATUSES` 時結束）**：
  - `GET /llm/installations/{job_id}/events` -> 呼叫 `view_llm_installation`，事件名稱為 `llm-installation`
- **列舉與概念集對應**：
  - `LLMRequirementKind` 對應到 `llm-provisioning.requirement-kind.*`
  - `LLMInstallationStatus`（OpenAPI 元件名稱 `LLMInstallationStatus`）對應到 `llm-provisioning.installation-status.*`

## 前端

程式：`apps/cert-prep/src/app/runtime`（C7 已完成）。前端的 `runtime` 含執行環境與 AI 供應的畫面，是教材來源、擷取整合、題目編寫與練習的上游（[決策 D18](../../.agents/PLANS/ddd-refactor/decisions.md)）。每層是一個 Sheriff 模組，標上 `context:runtime` 與 `type:<層>`；其他模組只經該層的 `index.ts` 使用。

| 層        | 公開 API（`index.ts`）                                                                              | 負責                                                                                                                                                                                                                                      |
| --------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `domain`  | 執行環境型別、常數與 `RuntimeHealthViewModel`、`RuntimeHealthViewState`、`RuntimeStatusSectionView` | 桌面執行環境、健康、安裝與下載工作的狀態、更新文字及執行環境健康 view model                                                                                                                                                               |
| `data`    | `DesktopRuntimeStore`、`DesktopRuntimeViewService`、`HealthStore`、`RuntimeHealthViewModelFacade`   | Tauri 宿主狀態、Python 與 Capture Runtime 安裝、更新、後端與模型健康、Ollama 安裝與模型下載的同意與工作；執行環境健康 view model 的 `RuntimeHealthViewModelService` 與 `RuntimeHealthViewModelFacade` 都在此層，保留 `providedIn: 'root'` |
| `ui`      | `RuntimeStatusRowComponent`                                                                         | 只接收狀態的展示元件，不注入 store 或 service                                                                                                                                                                                             |
| `feature` | `RuntimeSettingsComponent`、`RuntimeConsentDialogsComponent`、`RuntimeUpdateNoticeComponent`        | 注入 store 的設定頁「管理執行環境」、安裝同意對話框與更新通知；保留 selector、DI 順序、模板與樣式                                                                                                                                                         |

`DesktopRuntimeStore` 是桌面端（Tauri）的狀態，不是後端 `/llm/installations` 的安裝工作。殼層經 `runtime/feature` 使用三者；設定頁（`/settings`，`core/shell` 的 `SettingsPage`）放「管理執行環境」，本機服務沒有執行時也能打開。擷取整合與題目編寫只經 `runtime/data` 使用執行環境及模型健康 store。沒有反向引用或新增架構例外。

C7 第六部分完成其餘執行環境健康元件與執行環境管理頁搬移；技術資料夾與舊分層規則已移除，Sheriff 的上下文與層規則全面生效。共用測試輔助搬到 `core/testing`，保留獨立的 `layer:testing` 標籤與 `index.ts`；spec 可引用，production 規則不允許引用。
