# 教材來源（Source Library）

程式：`apps/cert-prep-backend/src/cert_prep_backend/source_library`。教材聚合在 `domain/source.py`，教材資料存取在 `infrastructure/sources.py`。

## 負責與不負責

負責：匯入 PDF、圖片與錄音並保存原始檔；把擷取出的文字切成段落、判斷內容類型；匯入與處理的背景作業（取消、重試、重新開機後復原）；匯出 PDF 的 Markdown、播放錄音；修正錄音的轉錄段落並翻譯成繁體中文。

不負責：OCR 與語音轉文字本身（由擷取整合交給 Capture Runtime）、使用者檢查擷取結果（擷取整合）、由段落產生題目（題目編寫）、用哪個模型翻譯（AI 供應）。

## 用語

| 中文             | 程式名稱                    | 意思                                                   |
| ---------------- | --------------------------- | ------------------------------------------------------ |
| 教材             | `Source`            | 匯入的一份 PDF、圖片或錄音                             |
| 教材類型         | `SourceKind`                 | `pdf`（PDF）、`image`（圖片）、`recording`（錄音）     |
| 原始檔           | `SourceFile`                | 匯入的檔案、它的 SHA-256 與存放位置                    |
| 段落             | `SourceChunk`             | 教材切成的一段文字；錄音的段落有時間區間與翻譯         |
| 教材狀態         | `SourceStatus`      | 處理中、取消中、已取消、可用，或處理失敗的原因         |
| 擷取結果         | `PageExtraction`             | 一次擷取得到的頁面、狀態                   |
| 擷取頁面         | `ExtractedPage`             | 擷取出的一頁文字與擷取方式                             |
| 轉錄結果         | `Transcript`                | 一份錄音轉錄出的各段文字，以及模型與裝置               |
| 擷取方式         | `ExtractionMethod`       | `text_recognition`、`transcription`、`none`，或歷史資料的 `text_layer`                    |
| 內容類型         | `ContentProfile`            | 教材的題型慣例，例如 `jlpt_vocabulary`、`jlpt_grouped` |
| 題目形式         | `QuestionItemKind`          | 一題是單獨的字彙題，還是題組裡的一題，或沒有大題指示、但依據一段文字的一題，或句子重組題 |
| 沒有大題指示的題目 | `QuestionWithoutInstruction` | 一題，以及頁面上是否有它依據的文字          |
| 考卷頁面         | `ExamPage`、`ExamLine`      | 判讀題目與文章時讀的一頁文字與其中一行                 |
| 辨識行           | `RecognizedLine`            | 文字辨識寫下的一行，以及它的外框                       |
| 印出的線         | `PrintedLine`               | 考卷印出、辨識沒寫進文字的橫線；可記下所屬行與字元位置 |
| 有線的頁         | `LinedPage`                 | 一頁的辨識行、印出的線與頁碼                           |
| 文章             | `Passage`                   | 閱讀題與克漏字題所依據的完整文字，取自教材原文         |
| 文章題           | `PassageQuestion`、`ExamPassages` | 一份教材中依文章作答的題目，與各自的文章         |
| 題目開頭         | `QuestionStart`、`NumberedStart` | 開始一題的那一行；後者只用於讀出題目              |
| 考卷題組         | `ExamGroup`                 | 一段指示與它下面的各行                                 |
| 考卷題目         | `ExamQuestion`、`ExamQuestions` | 從整份教材的頁面讀出、各部分都確定的題目           |
| 沒有讀出的原因   | `QuestionUnreadable`        | 選項、編號或題幹不確定；只計數                         |
| 選項編號         | `ChoiceLabel`、`ChoiceLabels`、`InlineLabel` | 選項前的 1 到 4，在行首或行中         |
| 題目中的一行     | `QuestionLine`              | 題號之後到下一題之前的一行                             |
| 行首號碼         | `LeadingNumber`             | 一行開頭的號碼與印刷形式                               |
| 下方選項         | `ChoicesBelow`              | 一行下面最先出現的一組選項編號                         |
| 題幹與選項       | `ReadChoices`               | 從一題的各行讀出的題幹與四個選項                       |
| 分欄克漏字題     | `ColumnQuestion`            | 選項先讀完左欄再讀右欄的克漏字題                       |
| 沒有文章的原因   | `PassageMissing`            | 文字缺漏、分界遺失或過長                               |
| Markdown 匯出    | `MarkdownProjection`        | 可匯出的 PDF 與用來產生 Markdown 的段落                |
| 教材無法提供     | `SourceUnavailable` | 教材不能以要求的形式提供，例如圖片沒有 Markdown        |
| 匯入作業         | `SourceOperation`         | 一次匯入、擷取、檢閱或重試，以及它還能不能取消         |
| 作業狀態         | `SourceOperationStatus`   | 排隊、執行中、要求取消、已取消、成功、失敗             |
| 作業階段         | `SourceOperationPhase`    | 上傳、處理、等待檢閱、轉錄、翻譯、取消中、寫入結果等   |
| 失敗後的教材狀態 | `SourceFailureState`      | 作業失敗或取消後，頁面教材留下的狀態，之後可以重試     |

完整對照見 [glossary](glossary.md)；API 的列舉值對應到[概念集](../../packages/cert-prep-contracts/vocabulary/cert-prep-vocabulary-v1.json)。

## 印出的空格

文字辨識寫得出字，寫不出考卷上的空格線。這些線和文字一起送來，但同一種線也可能是表格的橫線或註腳上方的分隔線，所以只在兩種題目裡把線寫進文字。

- **句子重組題**：問星號處該選哪一項的指示之下，直到下一則指示。一題可以跨到下一頁。
- **有 A 到 D 的填空題**：從題號那一行到 `(A)` 或 `A.` 的前一行，而且 B、C、D 在往下八行之內都出現。題號到 A 超過八行就不算，中間是文章或表格。

一條線寫成四個底線 `____`。寫在文字中間時左右各留一個空格；貼在一行的開頭或結尾時不留。同一個位置有好幾條，就寫成 `____ ____`。

線若指明落在哪一行的哪個字元之間，就寫在那裡。沒有指明、自己成一列的空格，寫到它上方最近的一行的結尾，距離不超過三個行高。句子重組題的選項下方的線是分隔線，不寫。辨識在這個位置兩個字以內已經寫了 `_` 或 `＿`，就不再寫一次。

句子重組題若有三條線、文字裡卻沒有讀到星號，而且有一段至少和一條空格一樣寬的空隙，就在那裡補上 `★`。空隙不確定時不補。指示上的星號不算這一題已經讀到星號。

橫放或上下顛倒的頁面，位置是原頁的座標，看不出哪一行在上方、哪裡有空隙。這種頁面只寫入已指明字元位置的線；自成一列的空格與沒有讀到的星號都不補。

這樣出題時才看得到星號問的是哪一個空格，也看得到填空題印出的空格。學習者已經改過的那一頁文字維持原樣，辨識原文仍補上這些空格。沒有送來這些線時，匯入結果與原來相同。

## 聚合與不變條件

```mermaid
classDiagram
  class Source {
    id
    project_id
    filename
    source_kind
    status: SourceStatus
    extraction_method: ExtractionMethod
    content_profile: ContentProfile
    chunks_count
    ensure_markdown_exportable()
    is_transcribed
    ensure_playable()
  }
  class SourceChunk {
    page_number
    text
    start_ms
    end_ms
    source_revision
    translated_text
    translation_stale
  }
  class MarkdownProjection {
    source: Source
    chunks: SourceChunk[]
  }
  class SourceOperation {
    id
    project_id
    source_id
    status: SourceOperationStatus
    phase: SourceOperationPhase
    cancellable
    claim_upload(operation_id, project_id, now)$
    attach_source(source_id, now)
    enter_review(source_id, now)
    begin_review_confirmation(source_id, now)
    begin_translation(source_id, now)
    ensure_translating(source_id)
    begin_commit(source_id, now)
    succeed(now)
    cancel(now)
    acknowledge_cancellation(now)
    fail(error, now)
  }
  Source *-- SourceChunk : 段落
  MarkdownProjection ..> Source
  SourceOperation ..> Source : 處理
```

教材（`Source`）：

- 只有處理完成的 PDF 能匯出 Markdown，而且至少要有一個段落（`ensure_markdown_exportable`、`MarkdownProjection`）。
- 只有錄音能播放；播放前確認原始檔仍在專案的上傳資料夾、大小在上限內、SHA-256 與匯入時相同；原始檔不見或被改過時是 `SourceUnavailable`（`ensure_playable`、`open_audio_source`）。
- 修正轉錄段落時去掉前後空白，不能是空字串；修正後段落的版本加一，它的翻譯變成過期（`edited_transcript_text`、`SourceChunk.translation_stale`）。匯入時沒有翻譯的段落也算過期，可用「翻譯過期段落」補上。
- 模型的回答是空白、和原文相同，或仍是日文時，不是翻譯（`domain/transcript_translation.py` 的 `is_translation`），段落維持沒有翻譯。匯入與「翻譯過期段落」略過它、繼續下一段；翻譯單一段落時回 `translation_unusable`（`TranslationUnusable`），讓學習者知道沒有成功。譯文裡用假名寫的名字或引用不算日文：假名不到漢字的一半。
- 整份錄音的文字是中文時（`is_chinese`，以整份逐字稿判斷），不問模型：轉成繁體字的原文就是翻譯。
- 只有 PDF 與圖片有頁。錄音的頁數（`page_count`）與已處理頁數（`processed_page_count`）是空值；時間段落沒有頁碼（`page_number` 是空值），以時間區間（`start_ms`、`end_ms`）定位；頁面段落的頁碼從 1 起算。資料庫以 CHECK 約束保證這些規則，錄音的出題工作也沒有頁碼。
- 至少有一個段落的教材才能產生題目：匯入完成時有段落才開始產生，沒有段落的教材手動產生題目是驗證錯誤；匯入產生題目後的教材狀態由 `Source.status_after_import_questions` 決定。

匯入作業（`SourceOperation`）：

- 一個作業 id 只屬於一個專案；別的專案用同一個 id 是衝突。
- 新上傳的作業排隊等待上傳；附上教材後開始處理。只有剛認領、還沒有教材的作業能附上教材。
- 排隊中的作業取消時直接變成已取消。在可以取消的階段（處理、等待檢閱、轉錄、翻譯）取消時，先記為要求取消，工作停下後再確認為已取消。
- 開始寫入結果之後不能取消；取消與寫入同時發生時只有一個成功。
- 等待使用者檢閱時仍可取消；確認後回到處理，同一次檢閱只能確認一次。
- 已要求取消的作業失敗時記為已取消，不記錯誤。失敗或取消的頁面教材回到可以重試的狀態（`failure_state`）；錄音保留已經轉錄的段落與已經完成的翻譯。
- 錄音的匯入分兩步：先在一個交易裡存下完整的轉錄結果（`publish_transcript`），作業從處理進入翻譯（`begin_translation`），教材仍是處理中；再一段一段翻譯，每段完成就存下。存每一段之前，在同一個交易裡確認作業仍在翻譯（`ensure_translating`）。最後由 `finish_translation` 讓作業成功、教材可用；每一段都有翻譯時翻譯狀態才是成功，否則是失敗。
- 逐字稿不依賴翻譯。翻譯時取消，教材是已取消，仍可閱讀、播放、補翻與產生題目；翻譯時 app 意外結束，重新開機後作業是失敗，教材是可用、翻譯狀態是失敗，學習者看到逐字稿，用「翻譯尚未完成的段落」補上其餘翻譯，題目由學習者自行產生。
- 重試要用新的作業 id。教材必須已取消或擷取失敗，且沒有進行中的作業。Capture 回報失敗時，重試資格依 `error.retryable` 決定（`ensure_retry_allowed`）。逐字稿已經完成的錄音（`Source.is_transcribed`）從翻譯開始，段落、學習者的修正與已有的翻譯都保留；其他教材從頭擷取。
- 每一次轉換由 `SourceOperation` 決定；存回時以「仍是決定時的狀態」為條件，狀態已被別的請求改變就失敗，不會覆蓋。

```mermaid
stateDiagram-v2
  state "排隊／上傳" as uploading
  state "執行中／處理" as processing
  state "執行中／等待檢閱" as review
  state "執行中／翻譯" as translating
  state "執行中／寫入結果" as committing
  state "要求取消" as cancel_requested
  [*] --> uploading : claim_upload
  [*] --> canceled : 開始前就取消
  [*] --> processing : start_retry
  [*] --> translating : start_retry（逐字稿已完成）
  uploading --> processing : attach_source
  uploading --> canceled : cancel
  processing --> review : enter_review
  review --> processing : begin_review_confirmation
  processing --> translating : begin_translation
  processing --> committing : begin_commit
  translating --> committing : begin_commit
  committing --> succeeded : succeed
  processing --> cancel_requested : cancel
  translating --> cancel_requested : cancel
  review --> cancel_requested : cancel
  cancel_requested --> canceled : acknowledge_cancellation、fail
  uploading --> failed : fail
  processing --> failed : fail
  translating --> failed : fail
  review --> failed : fail
  committing --> failed : fail
```

## 用例

| 用例               | 程式名稱                    | 說明                                                                                     |
| ------------------ | --------------------------- | ---------------------------------------------------------------------------------------- |
| 列出教材           | `list_sources`            | 專案的所有教材                                                                           |
| 查看教材           | `view_source`             | 一份教材與它的處理結果                                                                   |
| 匯出 Markdown      | `export_markdown`           | 處理完成的 PDF 依段落產生 Markdown；其他教材是 `SourceUnavailable`               |
| 播放錄音           | `open_audio_source`         | 驗證過完整性的錄音原始檔；原始檔不見或被改過時無法播放                                   |
| 查看作業           | `view_operation`            | 一個匯入作業的狀態與階段                                                                 |
| 取消作業           | `cancel_operation`          | 取消一個作業；還沒開始的作業 id 先記為已取消，之後不能再用                               |
| 取消處理           | `cancel_processing`         | 取消正在處理一份教材的作業                                                               |
| 列出段落           | `list_chunks`               | 教材的段落，依頁碼或時間排列                                                             |
| 查看段落           | `view_chunk`                | 給題目編寫：題目引用的一個段落；教材沒有這個段落時回「Document chunk not found.」        |
| 修正段落           | `edit_chunk`                | 修正一段轉錄文字；它的翻譯變成過期                                                       |
| 翻譯段落           | `translate_chunk`           | 把一段轉錄翻譯成繁體中文                                                                 |
| 翻譯過期段落       | `translate_stale_chunks`    | 翻譯所有還沒有翻譯，或修正後還沒重新翻譯的段落；模型沒有翻譯出來的段落略過               |
| 重新開機復原       | `recover_interrupted_work`  | 確認已要求的取消、讓中斷的作業失敗、整理仍標成處理中的教材                               |
| 接收上傳           | `receive_upload`            | 讀入上傳的檔案，超過大小上限時立即拒絕（`SourceTooLarge`）；擷取檢閱的上傳也用它         |
| 匯入教材           | `import_source`           | 不經檢閱的匯入：認領作業 id、驗證並保存原始檔、附上教材，再擷取文字並開始產生題目        |
| 重試處理           | `retry_source_processing` | 以新的作業 id 從保存的原始檔重新處理教材，逐字稿已完成的錄音只做翻譯；原始檔不見或被改過時無法重試 |
| 查看作業進度       | `view_operation_progress`   | 作業與它處理的教材，作業事件串流的快照                                                   |
| 查看進行中作業     | `view_active_operation`     | 教材仍在排隊、執行或取消中的作業；沒有時是 `NotFoundError`                               |
| 記錄題目數         | `record_question_count`            | 給題目編寫：在儲存學習者要求的題目的同一個交易裡記錄教材題目數；處理中的教材維持處理中，其他變成可用 |
| 記錄匯入後的題目數 | `record_import_question_count` | 給題目編寫：在儲存匯入產生的題目的同一個交易裡記錄教材題目數，即使沒有新題目也會記錄；處理中的教材維持處理中，其他教材有文字與段落時可用，否則 `no_text_detected`     |
| 記錄手寫題目數     | `record_authored_question_count` | 給題目編寫：手寫一題時，在儲存題目的交易裡只記錄教材題目數，狀態、失敗訊息與 `updated_at` 不變 |

匯入與重試的規則：

- 認領作業 id 前先確認專案存在。id 已被使用時，已取消或要求取消的是「上傳已取消」，其他是衝突；兩者都不改變那個作業。
- 錄音（上傳前依檔名的副檔名判斷）的大小上限是 `max_recording_upload_bytes`（`CERT_PREP_MAX_RECORDING_UPLOAD_BYTES`）；頁面教材使用 `max_page_source_upload_bytes`（`CERT_PREP_MAX_PAGE_SOURCE_UPLOAD_BYTES`）。語言提示不是已知的值時記為 `auto`（`language_hint_or_auto`）。
- 驗證與保存之後各確認一次作業仍在等待上傳（`SourceOperation.ensure_awaiting_upload`）；這時被取消的上傳停止，不附上教材。
- 拒絕檔案時，錯誤代碼讓畫面以自己的語言說明原因與做法。`source_password_protected`：PDF 要輸入密碼才能開啟（`PasswordProtectedSourceError`）。`source_too_large`：`details.limit_mb` 是以 MB 表示的上限。`source_already_added`（409）：專案已有相同內容的教材，`details` 是它的 `source_id` 與 `filename`。擷取檢閱的上傳也回前兩種代碼。
- 相同的檔案以 SHA-256 判斷，範圍是同一個專案（`SourceRepository.source_with_content`、`Source.has_content`），檔名不同也認得。失敗、已取消或取消中的教材不算，學習者可以重新加入。上傳帶有 `allow_same_file` 時照常加入。比對與附上教材之間沒有等待，所以同時上傳兩份相同的檔案時，後到的一份會被拒絕。經擷取檢閱加入的檔案不比對。
- 認領之後，檔案太大、格式不符、專案已有相同內容的教材、擷取無法使用或其他失敗都讓作業失敗；取消、衝突、專案或教材不存在不改變作業。
- 處理在背景（`SourceWork`，即 source worker pool）或在請求內執行。排隊中被取消的工作直接確認取消；開始處理後，作業不再是「處理這份教材、可以取消」（`SourceOperation.is_processing`）或 app 正在關閉時，擷取或翻譯停止並確認取消。
- 擷取經 port `SourceExtraction`（擷取整合的 `CaptureSourceExtraction`）寫入段落。擷取完成但沒有文字時，作業成功，教材記為 `no_text_detected` 且沒有段落。畫面顯示「沒有辨識到文字。」，不產生題目或提供重試。之後記錄題目數時不寫入失敗訊息。擷取失敗則記下 Cert 的訊息及 Capture 回報的重試資格（`SourceExtractionFailed`）。
- 三個步驟由 `ProcessingSteps` 帶入：擷取、翻譯（只有錄音）、產生題目。
- 錄音擷取完成後，經 port `ChunkTranslator` 的 `translate_transcript` 逐段翻譯（`infrastructure/audio.py`）。沒有伺服器或沒有模型（`LanguageModelUnavailable`）時立刻停止，不逐段等待逾時；連續三段沒有得到回答（逾時或錯誤）也停止。兩種情形匯入都成功，剩下的段落沒有翻譯。單獨一段沒有得到回答時繼續下一段。翻譯中的教材狀態顯示「正在翻譯逐字稿」。
- 有段落時經 port `ImportedQuestionGeneration`（題目編寫的 `generate_imported_questions`）開始產生題目。

## 主要流程

```mermaid
sequenceDiagram
  participant API as source_library.api
  participant UC as source_library.application
  participant Repo as SqliteSourceOperationRepository
  participant Op as SourceOperation
  participant Pool as SourceWorkerPool
  API->>UC: cancel_processing(project_id, source_id)
  UC->>Repo: cancel_processing_of(project_id, source_id)
  Repo->>Repo: BEGIN IMMEDIATE，讀出作業
  Repo->>Op: cancel(now)
  Op-->>Repo: 下一個狀態（或領域錯誤）
  Repo->>Repo: UPDATE … WHERE 仍是原狀態
  UC->>Pool: cancel(operation_id)（還在排隊就移除）
  UC->>Repo: operation(...)（排隊的工作被移除時重新讀取）
  UC-->>API: SourceOperation
```

`create_app` 經 `bootstrap/source_library_links.py` 的 `source_repository` 與 `source_operation_repository` 建立 `SqliteSourceRepository`、`SqliteSourceOperationRepository`，再建立 `LocalSourceFileStore`、`SourceChunkTranslator`、`PoolSourceWork`，放在 `app.state.source_repository`、`source_operation_repository`、`source_file_store`、`chunk_translator`、`source_work`；擷取與題目產生的 port 由下游的上下文實作，放在 `app.state.source_extraction`（Capture Runtime 沒有設定時是 `None`，匯入與重試回 503）與 `imported_question_generation`。router 只依 `application/ports.py` 的 port 呼叫用例。作業的每一次轉換是一個交易，在 repository 裡讀出作業、交給 `SourceOperation` 決定、以原狀態為條件寫回。作業失敗、取消或重試時，同一個交易也重設教材、刪掉它的段落，並刪掉它還沒結束的題目產生工作（見下節「題目編寫」）。

## 與其他上下文的關係

- 學習專案：教材與作業屬於一個專案；專案不存在時是 404。`projects` 屬學習專案。repository 在呼叫儲存函式之前經教材來源的 port `StudyProjects` 呼叫學習專案的 `project_exists`（`bootstrap/source_library_links.py` 接線），用自己的連線，在作業的交易之前，和以前查 `projects` 資料表時一樣。
- 擷取整合：不經檢閱的匯入經 port `SourceExtraction` 交給擷取整合的 `CaptureSourceExtraction`；擷取檢閱的上傳用 `receive_upload`。擷取結果寫成段落與檢閱流程經擷取整合的 port（`CapturePublication`、`BindCaptureReviewCommit`、`CaptureOperations`），由 `bootstrap/capture_links.py` 組裝，不直接呼叫 `source_library.infrastructure`。
- 題目編寫：匯入或重試出段落後，經 port `ImportedQuestionGeneration` 開始產生題目；教材來源不依賴題目編寫。
- 題目編寫：作業失敗、取消或重試時，教材還沒結束的題目產生工作（`pending`、`running`、`cancel_requested`）要刪掉，已結束的留作紀錄。`question_generation_jobs` 屬題目編寫，所以教材來源經自己的 port `SourceQuestionJobs` 呼叫 `discard_unfinished_generation_jobs`。`SqliteSourceOperationRepository` 把作業交易（`BEGIN IMMEDIATE`）的連線交給題目編寫的 repository，工作和作業、教材、段落在同一個交易裡寫入或一起復原。擷取整合的檢閱復原與確認失敗也經 `SourceOperationRepository` 停止作業，所以同樣刪掉這些工作。
- 題目編寫：同步產生、匯入時直接產生、背景工作與手動作業寫入題目時，題目編寫經它的 port `SourceQuestionCount` 呼叫 `record_question_count` 或 `record_import_question_count`；實作把題目編寫寫入交易的連線交給 `SqliteSourceRepository`，教材的狀態與題目數和題目一起寫入。手寫一題時，在同一個交易的連線上呼叫 `record_authored_question_count`，只寫教材題目數，狀態、失敗訊息與 `updated_at` 不變。
- 題目編寫：讀段落經題目編寫的 port `QuestionSources` 與教材來源用例 `list_chunks`、`view_chunk`，教材存在檢查經 `ProjectSources`，不直接呼叫 `source_library.infrastructure`。
- 練習與複習：整份教材模式經 `view_source` 確認教材屬於這個專案。這次讀取用自己的連線，在練習的寫入交易之前。
- AI 供應：經 `application/ports.py` 的 `TraditionalChineseTranslator` 翻譯文字；`ChunkTranslator` 仍負責段落翻譯操作。`bootstrap/source_library_links.py` 注入 AI 供應的 `OllamaTraditionalChineseTranslator`，教材來源負責段落版本檢查、取消、翻譯結果的保存與批次結束時釋放資源。

其他上下文只能經 `source_library.application` 與 `source_library.domain` 使用教材來源（import-linter「Other contexts reach Source Library only through its application and domain」），該契約的所有已知例外已在 C5 第三部分完全消除。

## 規則與資料來源

- 資料表：`sources`、`source_chunks`、`source_operations` 屬教材來源；migration 在 `platform/database.py`。`projects` 與 `question_generation_jobs` 由所屬上下文的用例使用，教材來源的 infrastructure 不查那些資料表。
- 原始檔：`<data_dir>/uploads/<project_id>/<sha256><副檔名>`（`infrastructure/storage.py`）。
- HTTP：`/projects/{project_id}/sources`、`/projects/{project_id}/source-operations`（`api/router.py`；DTO 在 `source_library/api/schemas.py` 與 `cert_prep_contracts.sources`）。作業的即時狀態經 `api/operation_events.py` 的 server-sent events（`…/source-operations/{operation_id}/events`、`…/sources/{source_id}/source-operation/events`）；串流由 `platform/sse.py` 提供，事件為 `source-operation`，快照含 `operation` 與 `source`，來自 `view_operation_progress`，作業結束時串流結束。
- Cert API 的教材引用欄位為 `source_id`。匯入的錯誤代碼為 `source_password_protected`、`source_too_large`、`source_already_added`，重試錯誤代碼為 `source_file_missing`、`source_retry_conflict`、`source_retry_not_allowed`。
- API 的 `SourceKind`、`SourceStatus`、`ExtractionMethod`、`ContentProfile`、`QuestionItemKind`、`SourceOperationStatus`、`SourceOperationPhase` 列舉值對應到概念集的 `source-library.*`。

## 前端

程式：`apps/cert-prep/src/app/source-library`（C7 第二部分）。規則在 `sheriff.config.ts`：每一層是一個 Sheriff 模組，標上 `context:source-library` 與 `type:<層>`，別的模組只能經它的 `index.ts` 引用。

| 層        | 公開（`index.ts`）                                                                                                                                          | 內容                                                                                                                                                                                                                                                                             |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `domain`  | 全部（`export *`） | 上傳佇列與匯入作業的型別（`SourceUploadItem`、`LanguageHint`、`UploadReport`）、可上傳與可裁切的檔案（`source-files.ts`）、教材與上傳檔案各狀態能做什麼（`source-states.ts`）、匯入面板的動作與 view model（`SourceImportAction`）、裁切圖片的型別與常數 |
| `data`    | `SourceLibraryStore`、`SourceProcessingStore`、`SourceUploadQueueStore`、`SourceTranscriptStore`、`ImageCropReviewStore`、`SourceAudioPreviewService` | 見下方「狀態的分工」。前四個是 `providedIn: 'root'`；`ImageCropReviewStore` 與讀錄音的 `SourceAudioPreviewService` 由匯入面板自己提供 |
| `ui`      | `SourceUploadQueueComponent`、`SourceStatusComponent`、`SourceEvidencePreviewComponent`、`SourceImageCropDialogComponent` | 只收 view model、送出 `SourceImportAction` 的元件：上傳佇列、教材狀態、段落與錄音預覽、上傳前裁切圖片的對話框；`SourceImageCropService` 做裁切的計算與畫布轉換                                                                                                                   |
| `feature` | `SourceImportPanelComponent`                                                                                                                                | 匯入面板（`app-source-import-panel`）：注入 store、組出 view model、處理 `ui` 的動作                                                                                                                                                                                             |

### 狀態的分工

每個 store 只有自己的狀態，別的 store 經方法請它改變，不直接改它的 signal。相依只有一個方向：上傳佇列 → 處理進度 → 教材清單，逐字稿 → 教材清單，裁切檢查 → 上傳佇列。

| Store | 狀態 | 何時改變 |
| ----- | ---- | -------- |
| `SourceLibraryStore` | 專案的教材、目前的教材、它的段落與教材活動 | 讀到清單、目前的教材或段落；學習者選教材；別的 store 送來新的教材狀態。清單、教材與段落各有一個 effect，一個回應不會把另外兩個較舊的回應放回來 |
| `SourceProcessingStore` | 正在跟隨的匯入作業，以及進度是否不明（`streamError`） | 目前的教材正在處理時跟隨作業事件；換了教材或專案就停止；事件中斷時說明，並能重新跟隨、停止或重新處理。停止由 `SourceCancellationService` 執行：等到服務回報結束，換了教材也一樣，並把教材的新狀態放回清單 |
| `SourceUploadQueueStore` | 選擇的檔案、每個檔案的上傳狀態、教材語言 | 學習者選檔案、上傳、取消、重試；換專案時作廢。檔案成為教材後，它的狀態取自 `SourceLibraryStore` 的教材，不另存一份 |
| `SourceTranscriptStore` | 沒有自己的狀態，一次只做一項變更 | 修正或翻譯錄音的段落 |
| `ImageCropReviewStore` | 要不要裁切、正在檢查第幾張圖片 | 選了圖片、套用裁切或保留原圖；全部檢查完才加入上傳佇列 |

上傳由 `SourceUploadLifecycle` 送出：同時兩個檔案，空出位置就送下一個。沒有收到回應或要取消時，`SourceUploadReconciliationService` 以原來的作業 id 向服務查詢結果，不會重送檔案。換專案後還沒有結果的上傳由 `DetachedOperationTombstoneTracker` 取消。三者都經 `SourceOperationEventsService` 讀作業事件。

教材來源只引用自己、學習專案（`projects/data` 的 `ProjectStore`）與 `core`（`core/data` 的 `CERT_PREP_API`、`CertPrepHttpResourceClient`、`CertPrepSseClient`、`OperationStore`，`core/domain` 的型別，`core/ui` 的圖示與按鈕）。

教材來源是題目編寫的上游，不知道題目：`SourceLibraryStore.sourceActivity`（`SourceActivity`，目前專案的 id）在學習者上傳、選教材（再選同一份也算），以及有教材變成目前的教材時換成新的物件。題目編寫的 題目 store 監看它並重新載入專案的題目，所以上傳之後才完成的教材不會被當成專案沒有題目（[決策 D19](../../.agents/PLANS/ddd-refactor/decisions.md)）。匯入面板只呼叫 store，不送出事件；教材頁（`/sources`，`core/shell` 的 `SourcesPage`）只排版兩個面板。

下游經 `source-library/data` 讀 `SourceLibraryStore`：題目編寫（題目 store、背景題目工作 store、題目面板）、練習（目前仍以別名 `SourceImportStore` 引用）、擷取整合（`capture/feature` 的 `CaptureWorkbenchPage`）與殼層（教材數量；`WorkspaceFacade` 切換專案時重設並載入最新的教材，也作廢上傳）。題目編寫與擷取整合在產生題目或擷取完成後，用 `SourceProcessingStore.refreshSource` 重新讀那份教材。
