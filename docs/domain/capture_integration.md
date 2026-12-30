# 擷取整合（Capture Integration）

程式：`apps/cert-prep-backend/src/cert_prep_backend/capture_integration`。

## 負責與不負責

負責：學習者上傳 PDF 或圖片後，請 Capture Runtime 擷取文字、在確認前檢閱、確認後寫成教材段落，並在有段落時排入題目。也負責這個程序裡 runtime 的就緒、來源證明、需求與安裝。

不負責：教材與段落怎麼存（教材來源）、題目怎麼寫（題目編寫）、專案本身（學習專案）、Capture Runtime 的協定與傳輸。SDK 型別留在 infrastructure。不經檢閱的上傳屬教材來源（`import_source`），擷取整合只替它擷取文字。

## 用語

| 中文                  | 程式名稱                              | 意思                                               |
| --------------------- | ------------------------------------- | -------------------------------------------------- |
| 擷取檢閱              | `CaptureReviewSession`                | 一次擷取的確認，從擷取到學習者確認為止             |
| 擷取檢閱狀態          | `CaptureReviewStatus`                 | 等待、確認中、完成、取消，或失敗                   |
| 擷取檢閱的結束        | `CaptureReviewEnding`                 | 要求檢閱進入完成、取消或失敗，以及結束時的事件序號 |
| 擷取檢閱無法轉換      | `CaptureReviewTransitionError`        | 檢閱的狀態不允許這次轉換                           |
| 準備好的擷取來源      | `PreparedCaptureSource`               | 準備後的種類、副檔名與頁數                         |
| 擷取檢閱儲存庫        | `CaptureReviewStore`                  | 讀出、建立、觀察序號與結束檢閱                     |
| 擷取用的教材          | `CaptureSources`                    | 讀教材、來源檔與段落，並在建立時掛上教材           |
| 擷取用的匯入作業      | `CaptureOperations`                   | 佔用、取消、失敗與讀出匯入作業                     |
| 擷取用的檔案庫        | `CaptureFileStore`                    | 準備、存放與讀取上傳檔                             |
| 擷取檢閱流程          | `CaptureReviewWorkflow`               | 摘要、佔用確認、開始擷取與寫入                     |
| 擷取檢閱維護          | `CaptureReviewMaintenance`            | 取消逾期的檢閱，以及程序起停時收回仍在進行的檢閱   |
| 擷取 runtime          | `CaptureRuntime`                      | 檢閱期間對 runtime 的讀取、結構化、取消與刪除      |
| 擷取背景工作          | `CaptureBackgroundWork`               | 把擷取與寫入排進背景                               |
| 擷取檢閱事件          | `CaptureReviewEvents`                 | 叫醒事件串流：runtime 身份、可檢閱、結束           |
| 擷取事件信號          | `CaptureEventSignal`                  | 一輪等待用的修訂號；不放在事件埠上                 |
| 擷取後的題目      | `CaptureQuestionGeneration`             | 寫入後為教材排入題目                           |
| runtime 設定          | `CaptureRuntimeSetup`                 | 就緒、來源證明、需求與安裝；結果保持不透明         |
| 上傳佔用              | `CaptureUploadClaim`                  | 這次請求有沒有佔到作業 id                          |
| 已排入的確認          | `QueuedCaptureCommit`                 | 確認已完成而重播，或已排進背景寫入                 |
| 已記錄的結構化失敗    | `ReportedStructuringFailure`          | 已記下失敗，或重播一個不再進行的檢閱               |
| 已開始的擷取檢閱      | `StartedCaptureReview`                | 新接受的上傳要投影的檢閱與教材                     |
| 結構化失敗回報        | `StructuringFailureNotice`            | runtime 接受失敗回報後的序號與作業                 |
| runtime 取消結果      | `RuntimeCancellation`                 | runtime 接受取消後的序號與作業                     |
| 看到的擷取            | `ViewedCapture`                       | 要顯示的檢閱、教材，以及要不要改報擷取中           |
| 已存的擷取結果        | `StoredCapture`                       | 已完成檢閱的教材、段落與來源顯示                   |
| runtime 上的擷取結果  | `CaptureResultView`                   | 尚未釋放的 runtime 結果                            |
| 一輪串流等待          | `CaptureStreamHold`                   | 一輪等待的檢閱，以及這輪是否仍在等                 |
| OCR 摘要              | `CaptureOcrSummaryRead`               | 穩定的 OCR 證據，也是這條路由的回應模型            |
| OCR 頁面摘要          | `CaptureOcrPageSummaryRead`           | 一頁的辨識結果                                     |
| OCR 失敗              | `CaptureOcrFailureRead`               | 摘要裡的失敗                                       |
| OCR 來源證明          | `CaptureOcrProvenanceRead`            | 已解析或不可用的來源證明                           |
| 已解析的 OCR 來源證明 | `CaptureOcrResolvedProvenanceRead`    | 來源證明已對上                                     |
| 不可用的 OCR 來源證明 | `CaptureOcrUnavailableProvenanceRead` | 來源證明不可用與原因                               |
| OCR 摘要無法採用      | `OcrSummaryValidationError`           | 摘要與投影對不上                                   |
| 拒絕音訊              | `CaptureAudioRejected`                | 擷取檢閱不接受音訊                                 |
| 擷取已取消            | `CaptureExtractionCanceled`           | 作業已取消，擷取停止                               |
| 擷取需求不可用        | `CaptureRequirementUnavailable`       | 來源依賴還沒就緒                                   |
| 擷取失敗              | `CaptureExtractionFailed`             | 擷取失敗，帶著代碼、失敗階段與結束序號             |
| runtime 呼叫失敗      | `CaptureRuntimeCallFailed`            | runtime 呼叫失敗，而且不是已經不在                 |
| 擷取檢閱衝突          | `CaptureReviewConflict`               | 這次確認不被接受；router 回答 409                  |
| 擷取修訂無效          | `CaptureReviewInputRejected`          | 修訂對不上原始擷取；router 回答 422                |
| 確認未能排入          | `CaptureCommitNotQueued`              | 確認的背景工作排不進去；router 回答 503            |
| runtime 未確認        | `CaptureGatewayRejection`             | runtime 沒有確認回報、取消或刪除；router 回答 502  |
| OCR 摘要尚未就緒      | `CaptureOcrNotReady`                  | OCR 證據還不穩定；router 回答 409                  |
| 擷取檢閱已關閉        | `CaptureOcrClosed`                    | 檢閱已關閉，不再提供 OCR；router 回答 410          |
| OCR 摘要不可用        | `CaptureOcrUnavailable`               | OCR 證據不能顯示；router 回答 502                  |
| OCR 傳輸失敗          | `CaptureOcrTransport`                 | OCR 讀取連不上 runtime；router 回答 503            |
| OCR 找不到擷取        | `CaptureOcrMissing`                   | 這次 OCR 沒有對應的擷取；router 回答 404           |
| 擷取結果不符契約      | `CaptureResultProtocolError`          | runtime 結果不符 v2 契約；router 回答 502          |
| 擷取結果不可用        | `CaptureResultUnavailable`            | runtime 結果讀不到；router 回答 502                |
| runtime 結果已不在    | `CaptureResultMissing`                | runtime 結果已刪除，改用存檔                       |
| 擷取事件串流中斷      | `CaptureEventStreamFailed`            | 事件串流失敗；尚未送出且為 404 時可以改走宿主結束  |
| 來源紀錄不見          | `CaptureSourceMissing`                | 已完成擷取的教材失去來源紀錄，不以 404 回答        |
| runtime 設定被拒絕    | `CaptureRuntimeSetupRejected`         | 設定呼叫被拒絕；router 用它重組原本的錯誤回應      |

## 聚合與不變條件

```mermaid
classDiagram
  class CaptureReviewSession {
    id
    project_id
    source_id
    operation_id
    runtime_capture_id
    runtime_ingestion_id
    status: CaptureReviewStatus
    review_revision
    expires_at
    confirm_request_id
    confirm_review_digest
    last_event_sequence
    is_active
    is_terminal
    with_runtime_capture(runtime_capture_id, now, runtime_ingestion_id) CaptureReviewSession
    claim_confirmation(review_revision, client_request_id, review_digest, now)
    finished(ending, now) CaptureReviewSession
  }
  class CaptureReviewEnding {
    status: CaptureReviewStatus
    terminal_sequence
  }
  class CaptureReviewStatus {
    <<enumeration>>
    pending
    confirming
    completed
    canceled
    failed
  }
  CaptureReviewSession --> CaptureReviewStatus
  CaptureReviewEnding --> CaptureReviewStatus
  CaptureReviewSession ..> CaptureReviewEnding : finished
```

```mermaid
stateDiagram-v2
  [*] --> pending : 建立
  pending --> confirming : 佔用確認
  pending --> completed : 無辨識文字
  confirming --> completed : 寫入成功
  pending --> canceled : 取消或逾期
  pending --> failed : 擷取或確認失敗
  confirming --> canceled : 取消
  confirming --> failed : 寫入失敗
```

- 狀態只有 pending、confirming、completed、canceled、failed。進行中是前兩個。結束是後三個。
- 只有 pending 能記下 runtime 擷取 id，也只有 pending 能佔用確認。
- 確認中若是同一個請求與同一份摘要，回傳原來的檢閱，不再佔用。同一個請求配上不同摘要會被拒絕。呼叫端寫入的 revision 是 1。
- 進行中的檢閱可以結束為完成、取消或失敗。已經結束的檢閱不改狀態；有給更大的事件序號才把序號往前。
- 有給結束序號時必須是正整數。沒給時，進行中的檢閱用目前序號加一。
- 觀察到的事件序號只會變大，用 MAX 比較，而且必須是非負整數，不能是布林。
- 建立後 1800 秒到期。到期時間不會延長。清理時取消仍在進行且已到期的檢閱。
- 一個專案裡，一份教材一個檢閱，一個匯入作業一個檢閱。
- 檢閱修訂要指向存在的片段，文字不能是空白。和 runtime 原文相同的修訂不留下。
- 確認時候選的 SHA-256 要等於教材。寫入時再對一次來源檔的 SHA-256。
- 工作台建立只接受 PDF 與圖片。
- PDF 區塊必須是頁面定位，音訊區塊必須是時間定位。空的投影不寫入。擷取引擎必須是 `text-recognition`，存成 `text_recognition`。
- 檢閱疊加只能改區塊與文件的 targetText。
- 公布 OCR 需要投影、已解析的來源證明，而且頁面證明要一致。作業 `completed` 且投影 `completed`、每頁皆 `empty` 時同樣公布，不要求有 `recognized` 頁。
- Capture Runtime 0.12.0 在每頁皆為 `empty`、擷取沒有文字或錄音無可辨識語音時直接回傳 `completed`。結果是文字與區塊皆空、`structuringEngine: null` 的結構化文件。工作台遇到這個結果便寫入教材並結束檢閱，跳過 `awaiting_structuring`、確認和宿主結構化。畫面顯示「沒有辨識到文字。」，教材保留零段落，且不產生題目或提供重試。
- Runtime 回報失敗時，Cert 記下 `error.retryable`，並在檢閱狀態、事件和教材重試判斷中使用這個值。

## 用例

| 用例                  | 程式名稱                      | 說明                                              |
| --------------------- | ----------------------------- | ------------------------------------------------- |
| 認領上傳              | `claim_capture_upload`        | 確認專案存在並佔用作業 id；重複的 id 不視為錯誤   |
| 開始擷取檢閱          | `start_capture_review`        | 存檔、建立教材與檢閱，並把擷取排進背景            |
| 放棄上傳              | `abandon_capture_upload`      | 建立失敗時把作業標成失敗；已有檢閱才結束檢閱      |
| 擷取以供檢閱          | `extract_capture_for_review`  | 背景執行擷取；取消、缺需求與失敗各有收尾          |
| 確認擷取檢閱          | `commit_capture_review`       | 比對候選與請求，佔用檢閱，並排入寫入              |
| 寫入已確認的擷取      | `publish_reviewed_capture`    | 背景寫入教材；有段落才排題目                  |
| 回報結構化失敗        | `report_structuring_failure`  | 不再進行中就重播，否則記下失敗                    |
| 取消擷取檢閱          | `cancel_capture_review`       | 取消進行中的檢閱與 runtime 作業                   |
| 丟棄 runtime 擷取     | `discard_capture_runtime`     | 刪除暫存的 runtime 作業；沒有 id 或已刪除則跳過   |
| 逾期擷取檢閱          | `expire_capture_reviews`      | 取消確認期限已過的檢閱                            |
| 收回擷取檢閱          | `recover_capture_reviews`     | 程序起停時取消仍在進行的檢閱                      |
| 查看擷取              | `view_capture`                | 依檢閱與 runtime 狀態決定要顯示哪一份作業         |
| 查看 OCR 摘要         | `view_ocr_summary`            | 在檢閱仍開著時回傳穩定的 OCR 證據                 |
| 查看部分擷取          | `view_partial_capture`        | 檢閱中且已有 runtime id 才回傳部分結果            |
| 查看原始擷取          | `view_raw_capture`            | 檢閱中且已有 runtime id 才回傳原始擷取            |
| 預覽結構化            | `preview_capture_structure`   | 檢查修訂並請 runtime 結構化；不寫入檢閱           |
| 載入已完成的擷取      | `load_completed_capture`      | 完成後讀出教材與段落，供結果投影                  |
| 讀取 runtime 結果     | `read_runtime_result`         | 讀成功才推進序號；runtime 已刪除則改走存檔        |
| 釋放 runtime 結果     | `release_capture_result`      | 結果模型組好之後刪除 runtime 作業，失敗也照樣回傳 |
| 推進擷取事件序號      | `note_capture_event`          | 串流收到一筆事件就記下序號                        |
| 等待擷取串流          | `hold_capture_stream`         | 等 runtime 身份、結束狀態或可檢閱，一次一輪       |
| 查看 runtime 就緒     | `view_runtime_ready`          | 只做 handshake                                    |
| 列出 runtime 需求     | `list_runtime_requirements`   | 列出 runtime 回報的安裝需求                       |
| 開始 runtime 安裝     | `start_runtime_installation`  | 同意與冪等鍵由 router 先檢查，然後開始安裝        |
| 列出 runtime 安裝     | `list_runtime_installations`  | 列出安裝作業                                      |
| 查看 runtime 安裝     | `view_runtime_installation`   | 讀一筆安裝；終態會清掉 discovery 快取             |
| 取消 runtime 安裝     | `cancel_runtime_installation` | 取消一筆安裝                                      |

不經檢閱的上傳是教材來源的 `import_source`；擷取整合以 `infrastructure/source_extraction.py` 的 `CaptureSourceExtraction` 實作它的 port `SourceExtraction`（擷取、寫成段落或存下錄音的逐字稿、刪除 runtime 的副本，把 Capture 的錯誤轉成教材來源的錯誤），不是上表的用例。建立擷取時讀上傳檔案用教材來源的 `receive_upload`。

## 主要流程

```mermaid
sequenceDiagram
  participant Learner as 學習者
  participant Router as 工作台
  participant Cases as 用例
  participant Worker as 背景工作
  participant Runtime as Capture Runtime
  participant Questions as 題目
  Learner->>Router: 建立擷取
  Router->>Cases: claim_capture_upload、start_capture_review
  Cases->>Worker: 排入擷取
  Worker->>Cases: extract_capture_for_review
  Cases->>Runtime: 擷取，等到可以檢閱
  Router-->>Learner: 事件串流（hold_capture_stream），直到可以檢閱
  Learner->>Router: 確認
  Router->>Cases: commit_capture_review（佔用檢閱）
  Cases->>Worker: 排入寫入
  Worker->>Cases: publish_reviewed_capture
  Cases->>Runtime: 確認並寫成教材段落
  Cases->>Questions: 有段落才排入題目
```

`create_app` 把檢閱儲存、流程、維護、runtime、背景工作、事件，以及 `ClientCaptureRuntimeSetup` 放在 `app.state`。router 只依 port 呼叫用例。

## 與其他上下文的關係

- 教材來源：經擷取整合自己的 `CaptureSources`、`CaptureOperations`、`CaptureFileStore`、`CapturePublication` 與 `BindCaptureReviewCommit`。教材來源的 adapter 滿足這些 Protocol，教材來源不 import 擷取整合。`review_workflow` 停止作業（檢閱確認失敗、復原檢閱）時經教材來源的 port `SourceOperationRepository`（`create_app` 傳入 `app.state.source_operation_repository`），所以作業停止時也刪掉教材未結束的題目產生工作；`persistence` 與 `review_workflow` 的成果發布與確認提交經 `CapturePublication`、`BindCaptureReviewCommit` 與 `CaptureOperations`（由 `bootstrap/capture_links.py` 組裝），不直接呼叫教材來源的 infrastructure。
- 題目編寫：寫入後經 `CaptureQuestionGeneration` 排入題目。
- 學習專案：建立擷取時用 `require_project` 確認專案存在。
- Capture Runtime：anticorruption layer（D8）。`application` 不得 import `capture_runtime_client`。SDK 型別留在 infrastructure，以及 router 的回應模型。
- 教材來源的不經檢閱匯入：`CaptureSourceExtraction` 呼叫 coordinator 與 `publish_capture_document`，不建立檢閱；教材來源只認得它的 port `SourceExtraction`。

擷取整合不依賴練習與複習、語言模型佈建（import-linter「Capture Integration, Practice and LLM Provisioning do not depend on each other」）。

## 規則與資料來源

- 資料表：`capture_review_sessions`。migration 25 建立表，26 加上 `confirm_request_id` 與 `confirm_review_digest`，28 加上 `last_event_sequence`，31 加上 `runtime_ingestion_id`（同一個 migration 也加入教材的 `extraction_provenance`；兩欄在舊資料列都是 NULL）。都在 `platform/database.py`。
- HTTP：`/projects/{project_id}/capture-reviews` 與 `/capture-runtime`。事件是工作台下的 `GET /{capture_id}/events`，`text/event-stream`。
- 工作台的路由由 `api/router.py` 的同一個 router 依原本的順序登記：上傳在 `review_uploads.py`；狀態、取消、刪除與宿主作業的投影在 `review_lifecycle.py`；OCR 摘要、partial 與 raw 在 `review_extraction.py`；事件串流的入口在 `review_events.py`（串流本身在 `capture_event_stream.py`）；structure、commit 與 failure 在 `review_structuring.py`；結果在 `review_results.py`。共用的回應模型在 `schemas.py`，共用的 provider 與 runtime 檢查在 `dependencies.py`。`/capture-runtime` 在 `runtime_router.py`。
- OpenAPI 標籤是 `capture-reviews`。宿主的 `captureId` 是擷取檢閱的 id；`ingestionId` 在 runtime 回報攝取 id 時就是它，否則是擷取檢閱的 id，從不是教材 id（教材 id 是 `sourceId`）。
- 錄音處理失敗時，狀態標題為「Recording could not be processed」。匯入與檢閱都依失敗階段選擇說明。擷取不使用語言模型：每一種教材的結構化都由 `infrastructure/structuring.py` 的 `CertPrepCaptureStructuringAdapter` 把辨識出的每一段原樣交回（引擎 `capture-document-pass-through-v1`），不帶目標語言。錄音的翻譯在擷取之後，由教材來源逐段進行。
- `capture_runtime_unavailable` 只表示 Capture Runtime 沒有設定或連不上；`capture_requirement_unavailable` 表示 runtime 在執行，但來源需要的擷取引擎沒有安裝。擷取檢閱失敗時的代碼是 `capture_review_failed`，帶已儲存的教材作業階段與失敗訊息；沒有儲存的原因時才用固定句子。
- 擷取結果附上 Cert 自己的 `extractionProvenance`：`recorded` 是擷取寫成教材時存下的引擎、模型、裝置與 runtime 版本（`sources.extraction_provenance`）；`reconstructed` 是 migration 31 之前的教材，引擎由擷取方式推回，模型與 runtime 版本為空，不編造版本。Capture 的 `CaptureEngine.model` 不接受空值，所以這些舊教材在工作台的 `extractionEngine.model` 是 `unknown`。
- 安裝請求的 `consent: true` 與 UUID `X-Idempotency-Key` 留在 router。安裝進入 `completed`、`failed`、`cancelled` 或 `manual_action_required` 時，client 清掉 discovery 快取。
- `CaptureReviewStatus` 不是 OpenAPI 的列舉，概念集沒有對應項目。
- 已知例外仍在 `apps/cert-prep-backend/pyproject.toml`：runtime router 對 `host_models`（`RuntimeReady` 也由 infrastructure 的 Capture SDK client 解析）；`persistence` 與 `review_workflow` 對教材來源的 infrastructure。

## 前端

程式：`apps/cert-prep/src/app/capture`（C7 第三部分）。規則在 `sheriff.config.ts`：每一層是一個 Sheriff 模組，標上 `context:capture` 與 `type:<層>`，別的模組只能經它的 `index.ts` 引用。

| 層        | 公開（`index.ts`）                                      | 內容                                                                                                                                                                                                                                                                                                                                    |
| --------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `domain`  | 全部（`export *`）                                      | 擷取紀錄、SSE frame 與事件串流的型別，OCR 運算預檢（`OcrComputePreflight`）與帶預檢的 runtime 就緒（`CaptureRuntimeReady`），以及事件串流的事件種類與大小上限                                                                                                                                                                           |
| `data`    | `CertPrepCaptureClient`、`CaptureRuntimePreflightStore` | `CertPrepCaptureClient` 把工作台的 streaming v2 client 與結構化介面接到已驗證的 Cert Prep 後端（`/capture-runtime` 與 `/capture-reviews`），連同 API 回應與 SDK 型別互轉的 `cert-prep-capture-protocol` 與事件串流；`CaptureRuntimePreflightStore` 讀 runtime 就緒與 OCR 運算預檢，決定能不能匯入。都是 `providedIn: 'root'` |
| `feature` | `CaptureWorkbenchPage`                             | 擷取頁 `/sources/capture`（`app-capture-page`，殼層路由 lazy 載入）：Capture Runtime 可用後載入預檢、註冊 `@gx-capture/capture-workbench-ui` 的 Web Component、擷取完成後重新整理教材，並下載 Markdown                                                                                                              |

沒有 `ui`：畫面是工作台套件的 Web Component。

擷取整合只引用自己、教材來源（`source-library/data`：擷取完成後 `SourceProcessingStore.refreshSource` 與 `SourceLibraryStore.loadLatestSource`）、學習專案（`projects/data` 的 `ProjectStore`）、執行環境（`runtime/data` 的 `DesktopRuntimeStore`：桌面端 Capture Runtime 的狀態、安裝與啟動）與 `core`。它不引用題目編寫或練習，所以沒有要反轉的呼叫。

Capture Runtime 的就緒、來源證明、需求與安裝屬於擷取整合（見上文「負責與不負責」），所以 OCR 預檢的 store 在 `capture/data`，不在 `runtime`。它原本在 `stores/capture-runtime`，反向引用擷取頁的 client 與型別（最後兩項 Sheriff 已知例外）；client 搬到同一層、型別搬到 `capture/domain` 後，store 經同層與 `../domain` 引用，兩項例外移除。

`cert-prep-capture-protocol` 以 Cert Prep 的採用版本（`@cert-prep/capture-runtime-version`，`tools/capture-runtime-version.mts`）檢查 runtime 的 minor 版本。Sheriff 把 `tools` 標成 `layer:capture-runtime-version`，只有 `type:data` 與 `context:capture` 可以引用。`tools/capture-runtime-consumer-source.mts` 與 `tools/capture-runtime-version-check.mts` 用 `capture/data/cert-prep-capture-client.ts` 的路徑檢查採用的 SDK。

The `acceptance-real` target covers JPEG and scanned PDF text recognition.
`acceptance-real-recorded` records that same OCR journey; it does not add speech recognition.
Speech recognition and Cert-owned Ollama require separate installed-app journeys and device evidence.
