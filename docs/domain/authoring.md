# 題目編寫（Question Authoring）

程式：`apps/cert-prep-backend/src/cert_prep_backend/authoring`。

## 負責與不負責

負責：題目的手寫、編修與列出；由教材段落產生題目（先做確定性解析，再請語言模型補上答案與解說、或找出解析不到的題目）；匯入教材後為每個段落產生題目的背景工作、學習者要求為整份教材產生題目的作業，以及它們的取消、重試與重新開機後的復原。

不負責：教材與段落本身（教材來源）、選擇與呼叫語言模型（AI 供應）、練習與作答（練習與複習）、擷取結果的檢閱（擷取整合）。

## 用語

| 中文             | 程式名稱                      | 意思                                                            |
| ---------------- | ----------------------------- | --------------------------------------------------------------- |
| 題目         | `Question`               | 由段落產生或手動建立、可以編修的選擇題                          |
| 手寫題目         | `NewQuestion`            | 學習者自己寫的題目；引用出處時教材與段落要一起給                |
| 文章             | `passage`                | 閱讀題與克漏字題所依據的完整文字，取自教材原文；沒有把握時是空值 |
| 題組、題組指示   | `group_key`、`group_prompt` | 共用一篇文章或一段指示的題目，以及那段指示                   |
| 題目編修         | `QuestionEdit`                   | 學習者對題目的修正；只改有給的欄位，空值清除該欄位，出處不變。答案改了，答案來源才變成學習者，除非修正時另外指定來源；只更正正確選項的文字，答案仍算沒有改。題目解說的文字改了，來源才變成學習者；答案改了而解說沒改時，詞典或模型寫的解說一併移除，學習者自己寫的保留 |
| 答案來源         | `AnswerKeySource`             | 答案由學習者給、教材上的答案，或模型推論                        |
| 題目解說的來源   | `RationaleOrigin`             | 題目解說是模型、讀音詞典或學習者寫的；沒有題目解說時是空值        |
| 題目來源段落     | `SourceChunk`                 | 交給題目編寫器的一段教材文字、頁碼與內容類型                      |
| 題目建議         | `QuestionSuggestion`             | 題目編寫器寫出、尚未儲存的一題                                |
| 已有的題目       | `KnownQuestions`                 | 一份教材已儲存的題目，產生題目時先排除；模型的寫法不同或學習者編修過的也認得 |
| 待檢查的解析題   | `UnavailableQuestionBlock`       | 解析到但沒能補完答案的題目，保留下來讓學習者檢查                |
| 產生結果         | `QuestionGenerationResult`       | 一次產生得到的題目建議與待檢查的解析題                          |
| 找到的題目       | `FoundQuestions`                 | 模型在一次詢問中找到的題目，以及是否已經是全部 |
| 頁面的一部分     | `PagePart`                       | 頁面太長而分次提問時，一次提問的文字範圍 |
| 已問完的頁面     | `SearchedPage`、`searched_pages` | 模型已完整回答的考試頁面，再次產生題目時不再詢問；頁面文字、模型或詢問方式改變時失效 |
| 作業的頁數       | `PageProgress`、`pages_done`、`pages_total` | 手動產生作業已完成的頁數，與這次要處理的頁數 |
| 產生策略         | `QuestionGenerationStrategy`     | 只用確定性解析，或解析加上語言模型                              |
| 題目編寫器         | `QuestionWriter`     | 把段落寫成題目的介面；`question_writer_for` 依設定的供應者挑選 |
| 推理寫題目       | `ReasoningQuestionWriter`      | 請模型從段落找出完整的選擇題                                    |
| 快速首題         | `FastFirstQuestionWriter`      | 請模型為一題解析到的題目補上答案與解說                          |
| 漢字讀音片段     | `ReadingSpan`                 | 詞典提供的原文片段與讀音                                        |
| 讀音解答         | `ReadingSolution`             | 唯一符合的選項索引、原文片段、平假名讀音與固定解說              |
| 讀音詞典         | `ReadingLexicon`              | 提供題幹內含漢字片段讀音的 application port                     |
| 抽出題目         | `ExtractedQuestion`           | 模型從原文頁面抽出的題幹與選項，連同該頁原文，等待收錄判斷      |
| 題目收錄         | `QuestionAdmission`           | 一題抽出題目的收錄結果：清理後的題幹，或拒收原因                |
| 拒收原因         | `AdmissionRejection`          | 抽出題目未被收錄的原因代碼；只記錄與量測，不進 API              |
| Ollama 題目編寫器  | `OllamaQuestionWriter`           | 經 JSON 對話請 Ollama 補答案與解說、或找出解析不到的題目        |
| 預設題目編寫器 | `PlaceholderQuestionWriter`      | 假供應者用的固定題目，讓 app 與測試不需要模型也能跑             |
| 產生工作         | `QuestionGenerationJob`          | 匯入教材後，為一個段落產生題目的背景工作（每個段落與策略一個）  |
| 產生工作狀態     | `QuestionGenerationJobStatus`    | 等待、執行中、要求取消、已取消、成功、因模型或供應者跳過、失敗  |
| 手動產生作業     | `ManualQuestionGeneration`        | 學習者要求為整份教材產生題目；同一份教材同時只有一個進行中      |
| 手動產生作業狀態 | `ManualQuestionGenerationStatus`  | 排隊、執行中、要求取消、已取消、成功、失敗                      |
| 手動產生失敗的原因 | `ManualQuestionGenerationFailure` | 模型尚未安裝、模型無法使用、模型沒有在時限內回答、模型的回答無法使用，或其他原因 |
| 產生已取消       | `QuestionJobCanceledError`       | 取消在開始提交前發生；產生的題目不寫入                          |
| 產生不能取消     | `QuestionJobNotCancellableError` | 已經開始提交題目，不能再取消                                    |

## 聚合與不變條件

```mermaid
classDiagram
  class Question {
    id
    source_id
    chunk_id
    question
    choices
    answer
    answer_key_source
    rationale
    rationale_origin
    edited(edit, now) Question
  }
  class NewQuestion {
    source_id
    chunk_id
    ensure_source_is_complete()
  }
  class QuestionEdit {
    只有給的欄位
  }
  class QuestionGenerationJob {
    chunk_id
    strategy
    status: QuestionGenerationJobStatus
    phase
    cancellable
    retry_count
    start(now)
    cancel(now)
    begin_commit(now)
    fail(detail, now)
  }
  class ManualQuestionGeneration {
    limit
    strategy
    status: ManualQuestionGenerationStatus
    commit_started_at
    pages_done
    pages_total
    queue(...)
    start(now)
    with_progress(pages_done, pages_total, now)
    cancel(now)
    begin_commit(now)
    fail(detail, now)
  }
  NewQuestion ..> Question : 寫成
  QuestionEdit ..> Question : 修正
  QuestionGenerationJob ..> Question : 提交時寫入
  ManualQuestionGeneration ..> Question : 提交時寫入
```

```mermaid
stateDiagram-v2
  [*] --> pending : 匯入後為段落建立
  pending --> running : start
  pending --> canceled : cancel
  pending --> skipped_missing_model : 排程前發現模型不在
  pending --> skipped_provider_unavailable : 排程前發現供應者不能用
  running --> cancel_requested : cancel
  running --> running : begin_commit（committing，不能再取消）
  running --> succeeded : 題目寫入
  running --> failed : fail
  running --> skipped_missing_model
  running --> skipped_provider_unavailable
  cancel_requested --> canceled : 任何結束方式
  failed --> pending : retry
  canceled --> pending : retry
  skipped_missing_model --> pending : retry
  skipped_provider_unavailable --> pending : retry
```

- 手寫題目引用出處時，教材與段落要一起給，段落必須屬於這份教材；檢查順序是專案、出處成對、段落存在。
- 編修只改有給的欄位：給 `null` 會清除該欄位，沒給的不變；出處與建立時間不變。
- 文章（`passage`）和每一題存在一起，題組（`group_key`）指出哪些題目共用。學習者修正文章時，同一份教材、同一題組中文字相同的題目在同一個交易一起更新，之後才產生的同組題目也採用修正後的文章，所以一個題組不會有兩種版本。補上文章或移除文章（`null` 或空白）只影響該題：沒有文章的題目無法確定是否同一篇，所以補上文章的題目同時離開題組，它的文章不會給之後產生的題目。修正文章時一併改了 `group_key`，也只影響該題。一個題組因此有不同文章時，之後產生的題目採用教材原文。
- 產生題目時先排除這份教材已有的題目，再套用這次的題數上限，所以再要求一次會依教材的順序取得後面的題目。已儲存的解析題不再向模型要答案。
- 同一段落裡的兩題，符合下列任一項就是同一題（`KnownQuestions`，`domain/known_questions.py`）；產生時與寫入時用同一個判斷，寫入時在寫入鎖內再查一次，所以同時進行的兩次產生也不會重複：
  - 題號相同。
  - 兩題都有題號而題號不同：過半的選項相同，而且題目或原文摘錄相同。同一頁的兩篇文章常用同一句話發問，只有題目相同不算。
  - 其中一題沒有題號：題目相同，而且過半的選項或原文摘錄也相同；或過半的選項相同，而且一題的題目包含另一題的題目，或一題的原文摘錄裡只找得到另一題的題目（題目被改寫過），或兩題的原文摘錄相同、至少有三個選項，而且摘錄裡沒有同時印著兩題的題目。
  - 比較時不計空白、標點、底線、大小寫、全形半形與選項前的編號，因為模型每次的寫法不同。
- 題目不能個別刪除，也沒有拒絕的狀態，API 與畫面都沒有這些功能。資料庫中沒有的題目不算已有：解析器讀到的題目再要求時會重新產生；模型寫出的題目，在它的頁面還沒問完時才會。所以已問完的頁面不記錄題目的去向；以後若能刪除題目，刪除的題目不會因為再次要求而回來，這正是刪除的意思。
- 每個段落與策略只有一個產生工作；同一份教材同時只有一個進行中的手動產生作業。
- 開始提交前都能取消；開始提交後不能取消。要求取消後，任何結束方式都記為已取消。狀態 `cancel_requested` 在取消的請求中就已儲存，畫面從按下「取消」起顯示正在取消，重新載入頁面後也一樣。每次呼叫模型之前都會查一次（`infrastructure/cancelable_model.py`），所以最多再等正在執行的那一次呼叫；已經得到的題目不儲存，工作的位置隨即空出。提交時也會再查。發現已要求取消會丟出 `QuestionJobCanceledError`，由執行的一方記為已取消。
- 只有失敗會計入重試次數；因模型或供應者跳過、失敗或取消的工作可以重試。
- 重新開機時，執行中的工作回到等待、手動作業回到排隊，要求取消的記為已取消，段落已被刪除的工作記為失敗。
- 題目寫入與工作（或作業）成功在同一個交易；每次狀態轉換在鎖定後讀出、由聚合決定、以原狀態為條件寫回。

儲存題目不需要核可，沒有核可狀態或拒絕原因欄位。從有這兩個欄位的版本升級時（migration 33），作者拒絕的題目連同它的作答紀錄一起刪除，其他狀態的題目（包括待核可的）都成為一般題目。答案來源 `source` 表示教材上提供的答案，不限 PDF。

## 用例

| 用例             | 程式名稱                             | 說明                                                                     |
| ---------------- | ------------------------------------ | ------------------------------------------------------------------------ |
| 列出題目         | `list_questions`                        | 專案的所有題目，新的在前                                             |
| 可練習的題目     | `source_questions`                 | 專案的題目，依 id；一份教材則依來源順序                            |
| 查看一題題目     | `find_question`                | 專案裡這一題目前的題目；沒有時是 None                                    |
| 查看這些題目     | `questions_for`                | 這些 id 目前的題目；沒有題目的 id 不在結果裡                             |
| 手寫題目         | `write_question`                        | 寫一題題目，可以引用一份教材的一個段落；有引用時在儲存題目的同一個交易記錄該教材的題目數，狀態、失敗訊息與 `updated_at` 不變 |
| 編修題目         | `edit_question`                         | 修正題目；只改有給的欄位，空值清除該欄位；每題必有的題目、選項、答案來源與題型不接受空值 |
| 為教材產生題目   | `generate_source_questions`           | 立即用整份教材的段落產生還沒有的題目，在儲存題目的同一個交易裡記錄教材的題目數與狀態             |
| 列出產生工作     | `list_generation_jobs`               | 教材各段落的產生工作與狀態                                               |
| 重試產生工作     | `retry_generation_jobs`              | 讓因模型或供應者跳過、失敗或取消的工作重新排隊並執行                     |
| 取消產生工作     | `cancel_generation_job`              | 等待中的工作立即取消，執行中的要求停止；開始提交後不能取消               |
| 丟棄未結束的工作 | `discard_unfinished_generation_jobs` | 給教材來源：教材的處理停止或重試時，刪掉還沒結束的工作；已結束的留作紀錄 |
| 開始手動產生     | `start_manual_generation`            | 在背景為整份教材產生題目；已有進行中的作業時回傳那一個                   |
| 查看手動產生     | `view_manual_generation`             | 一個手動產生作業的狀態、產生數量與待檢查的解析題                         |
| 列出未結束的手動產生 | `list_unfinished_manual_generations` | 教材還沒結束的手動產生作業；沒有時是空的清單。重新載入的頁面用它接續顯示進度或正在取消 |
| 取消手動產生     | `cancel_manual_generation`           | 排隊中的作業立即取消，執行中的要求停止；提交後不能取消                   |
| 匯入後產生題目       | `generate_imported_questions`            | 匯入後有段落的教材：排入產生工作，或依設定立即寫出題目                   |

教材來源的 `import_source` 與 `retry_source_processing` 擷取出段落後，經教材來源的 port `ImportedQuestionGeneration.start_question_generation` 呼叫 `generate_imported_questions`；實作這個 port 的是 `infrastructure/import_questions.py` 的 `ImportedSourceQuestionGeneration`，它依設定（`question_jobs_on_upload`、`question_jobs_strategy`、`question_jobs_chunk_limit`、`question_job_workers`、`write_questions_on_upload`、`write_questions_on_upload_limit`）呼叫用例。匯入時直接產生的題目與教材的題目數及狀態在同一個交易裡寫入。模型無法使用或沒有新題目時，仍記錄教材的題目數與狀態。處理中的教材維持處理中，其他教材有文字與段落時記為可用，否則記為 `no_text_detected`（`Source.status_after_import_questions`）。

## 主要流程

```mermaid
sequenceDiagram
  participant Import as generate_imported_questions
  participant Manager as QuestionJobScheduler
  participant Jobs as question_generation_jobs
  participant Job as QuestionGenerationJob
  participant Writer as 題目編寫器
  participant Questions as repository
  Import->>Manager: 匯入完成，依段落建立工作
  Manager->>Jobs: enqueue_chunk_job（每個段落與策略一個）
  Manager->>Jobs: mark_running
  Jobs->>Job: start(now)（BEGIN IMMEDIATE 後讀出、決定、寫回）
  Manager->>Writer: question_writer_for(供應者) 寫出題目建議
  Manager->>Jobs: begin_commit（已要求取消時丟出 QuestionJobCanceledError）
  Manager->>Questions: append_generated_questions_and_complete_job（同一個交易寫題目、更新教材題目數、工作成功）
```

提交題目的交易以 `BEGIN IMMEDIATE` 開始：寫入題目、數出教材的題目數，再經 port `SourceQuestionCount` 請教材來源記錄題目數與教材狀態（匯入時直接產生與背景工作用 `record_import_question_count`，學習者要求的同步產生與手動作業用 `record_question_count`）。背景工作與手動作業也在這個交易裡標為成功。`bootstrap/authoring_links.py` 的 `bind_source_question_count` 把這個交易的連線交給教材來源的 repository，任何一步失敗時全部復原。以前這是題目編寫自己的一個 SQL 更新，題目數在同一句裡數；現在數和寫在同一個寫入鎖裡，結果相同。

手寫一題在儲存題目的同一個交易裡記錄題目數：`create_question` 以 `BEGIN IMMEDIATE` 寫入題目後，有引用教材時經 `BindSourceQuestionCount` 呼叫 `record_authored_question_count`，只寫題目數，狀態、失敗訊息與 `updated_at` 不變。`question_repository`（`bootstrap/authoring_links.py`）把 `bind_source_question_count` 交給 `SqliteQuestionRepository`。題目不屬於任何教材時不記錄。

`create_app` 建立 `QuestionJobScheduler`（接上 `bind_source_question_count`、`authoring_projects` 與 `authoring_sources`）、`SqliteQuestionRepository`、`SqliteQuestionGenerationJobRepository`、`QuestionJobWork`、`SourceLibraryQuestionSources`、`ProviderQuestionWriting`、`ImportedSourceQuestionGeneration`，放在 `app.state.question_repository`、`question_generation_job_repository`、`question_generation_work`、`question_sources`、`question_writing`、`imported_question_generation`；題目編寫對專案與教材的檢查分別經 port `StudyProjects`、`ProjectSources` 與 `QuestionSources`，不直接引用其他上下文的 infrastructure；router 只依 `application/ports.py` 的 port 呼叫用例。

### 漢字讀音解答

批次、手動作業與背景首題共用 `OllamaQuestionWriter.write_fast_first_question`。候選題尚無答案，而且同段落中最近的前置題節指示含「読み方」或「よみかた」時，才用 `domain/reading_solver.py` 比對讀音；沒有指示、其他題型或棄答均沿用既有 JSON 對話。題節指示以內部 `section_instruction` 傳遞，不寫入序列化、HTTP 或資料表，不借用前一段落的指示，也不改變既有題組資訊；模型預檢的時機不變。設定 `reading_solver_enabled` 預設開啟，可用 `CERT_PREP_READING_SOLVER_ENABLED=false` 關閉。

`SudachiReadingLexicon` 實作 application 的 `ReadingLexicon`，以 core 詞典的 A、C 分詞模式，列舉每個含漢字（含「々」）的 1–4 token 連續片段。讀音只取單一詞素或 `Dictionary.lookup` 中原文完全相同的完整詞條，不拼接多個詞素的讀音。數詞也棄答：core 詞典即使將「三百」視為一個詞素，仍會提供未處理音變的讀音。單一 adapter 在首次使用時載入 tokenizer，鎖定至片段完全物化，供批次與背景工作共用；套件、詞典載入或分詞失敗只記錄一次警告，之後回傳空片段以沿用模型。

純規則去掉選項的半形／全形數字前綴與空白（含 U+3000），並將片假名轉成平假名。任一選項正規化後少於兩字、沒有選項匹配，或多個選項匹配時均棄答；多個片段符合同一選項仍算唯一解，依原文與讀音排序以固定解說。不依賴 PDF 底線或指定的目標詞。

成功時保留候選題的原始選項與來源資訊，答案直接使用該選項的完整文字、信心為 1.0，解說為 `「{surface}」的讀音是「{reading}」，所以答案是 {n}。`。答案來源仍是 `ai_inferred`，學習者可沿用既有的標示與修正。題目解說的來源（`rationale_origin`）是 `dictionary`；純字典結果的工作／作業 `effective_provider`、`effective_model` 留空，混合結果保留實際模型歸屬。

### PDF 匯入的出題順序（混合策略）

前端「產生題目」與上傳後的背景產生都預設 `hybrid_reasoning`。PDF 的文字一律來自 Capture Runtime 的 OCR（PDFium 轉圖、PaddleOCR 辨識，沒有內嵌文字層捷徑），所以每一步都要容忍 OCR 錯誤。每一頁依下列順序處理：

```mermaid
flowchart TD
  Pages[整份教材的 OCR 文字] --> Read[確定性解析器<br/>source_library exam_questions]
  Read --> Blocks{這一頁有題目?}
  Blocks -->|有| Reading{題節指示含「読み方」?}
  Reading -->|是，且唯一讀音相符| Dict[Sudachi 讀音解答<br/>不呼叫模型]
  Reading -->|否或棄答| Fast[模型補答案<br/>write_fast_first_question]
  Blocks -->|沒有| Extract[模型抽題<br/>write_reasoning_questions]
  Extract --> Admit[題目收錄規則<br/>domain/question_admission]
  Dict --> Questions[題目]
  Fast --> Questions
  Admit -->|收錄| Questions
  Admit -->|拒收| Log[只記錄原因的計數]
```

- 解析器：只有一種讀法，見下節。不確定的題目不產生，只在記錄中依原因計數。
- 產生題目時（`question_writing.py`），有完整題目的頁面只補答案；沒有完整題目的頁面才交給模型抽題，每次作業每頁一次；解析器在整份教材都沒有讀到題目時也一樣。考試頁面一頁一頁交，每一頁的全部文字都交給模型（見「較長的頁面」）。講義等其他教材的頁面，在一次 3,000 字、六頁的上限內把相鄰的幾頁一起交：模型對幾頁短文會出題，對單獨一頁常回答沒有題目。一次呼叫失敗（回覆無法解讀、逾時）時略過那些頁面；這次沒有得到任何題目，而且每一次呼叫都失敗時，作業才記為失敗（以前的作業已存有題目時也一樣），因為這不代表教材沒有題目。已有的題目數加進這一頁要求的題數，所以同一頁後面的題目也拿得到。已問完的考試頁面不再交給模型（見「已問完的頁面」）；其他教材的頁面與錄音每次作業都會再交，因為模型為它們自行出題，再要求一次是要新的題目。紙本聽力頁不交給模型，因為從中抽出的題目一律拒收。錄音的段落是一句話，單獨看沒有題目，所以全部一起交，仍受同一個長度上限。
- 匯入後的背景工作（`question_jobs.py`）在混合策略下只處理讀得出題目的頁面，每頁先寫一題；模型補不出答案時，再以這一題的文字向模型要一次。讀不出題目的頁面不排入背景工作，要等使用者產生題目時才交給模型。
- 模型抽出的題目依頁碼與頁內順序取得 `source_order`，練習順序與原卷一致。
- 提示詞以固定的代號（`chunk-1`、`chunk-2`）稱呼段落，不含資料庫的識別碼。識別碼每次匯入都不同，提示詞一變，模型就回答不同的題目。模型回覆的代號再換回段落；沒有寫代號時看頁碼，代號不存在時拒收。
- 抽題提示詞列出解析器讀取的確切鍵名；`qwen3.5:9b` 仍常回 `question_stem`，所以解析器同時接受 `question`、`question_stem`、`stem`。

### 作業的進度

手動產生作業執行時，畫面顯示「已完成 3 頁，共 12 頁」。工作有兩種：為讀到的題目補答案（一題一次呼叫），以及請模型在一頁裡找題目（一頁一到兩次呼叫）。兩種都以頁計算，因為學習者認得的是教材的頁數，不必知道題目由誰讀出（`infrastructure/page_progress.py` 的 `PageProgress`）：

- 一頁的最後一件工作結束時，這一頁才算完成。有六題要補答案的頁面，六題都處理後才加一。一起交給模型的幾頁講義一起完成。
- 只計算這次要處理的頁面。空白頁、紙本聽力頁、已問完的頁面，以及題目都已儲存的頁面不計入，所以總數可以少於教材的頁數。讀到的題目已經足夠這次的題數時，只計算這些題目的頁面。
- 總數在第一次呼叫之前就已算好。只有一種情形會增加：原本只需補答案，但有題目沒有得到答案，因此還要請模型找題目。得到足夠的題目時，作業會提前結束，所以總數是上限。
- 模型沒有回答的頁面不算完成。作業成功、沒有新題目，而完成的頁數少於總數時，畫面請學習者重試。
- 錄音沒有頁碼。只處理錄音的作業總數是 0，畫面顯示「正在產生題目…」。

頁數存在作業的 `pages_done` 與 `pages_total`，經作業原有的事件串流送出。重新開機後重新執行的作業從 0 開始。

### 較長的頁面

一頁單獨交給模型時，一次最多約 1,080 token 的文字：英文 4,000 字元，日文或中文 2,400 字（`domain/page_parts.py`）。一般的考卷頁面都放得下。決定上限的是回覆的長度，不是提示詞：模型要把每一題的題幹、選項與摘錄寫回來，還要加上解說，回覆的 token 最多是頁面的 2.8 倍。回覆的硬性上限是 4,096 token，但超過約 3,000 時，模型開始以「...」縮短題幹，也會漏掉題目。

更長的頁面（例如兩頁掃描成一張）分次提問。文字辨識後看不出題目確實在哪裡結束，所以不在題目之間找分界，而是讓前後兩次有 1,200 字的文字相同，比一題加上選項還長：

- 在相同文字的前 200 字之內或更早開始的題目，由前一次收錄，那時它是完整的。後一次可能只看到它的後半，所以後一次寫出的不收錄。
- 更後面才開始的題目，前一次可能只看到前幾個選項，所以由後一次收錄。
- 沒有收錄、而另一次也沒有找到的題目，使這一頁不算問完。
- 頁面上有好幾題用同樣的題幹時，以後面印有這一題選項的位置為準；仍分不出來時不收錄。

題目引用的仍是這一頁，收錄規則也以整頁文字判斷。進度把這一頁算成一頁，最後一次提問結束時才完成。題組的文章在前一次、題目在後一次時，模型推論答案時看不到文章；儲存的文章仍來自教材，不受影響。

量測（2026-12-30，`qwen3.5:9b`、RTX 4060，虛構的證照考卷：30 題、四頁、每頁 3,340 至 3,773 字元。其中 4 題要選兩個答案，收錄規則不接受兩個答案）：

| 提問方式 | 找到 | 題幹損壞 | 時間 |
| --- | --- | --- | --- |
| 只給前 3,000 字元 | 19 至 21 | 1 | 224 至 230 秒 |
| 整頁一次（現在） | 26 至 27 | 0 | 226 秒 |
| 每頁分成兩次，每次約 2,300 字元 | 23 | 0 | 202 秒 |
| 兩頁合成一頁，每次 5,000 字元 | 20 | 2 | 356 秒 |
| 兩頁合成一頁，每次 4,000 字元（現在） | 22 | 0 | 347 秒 |

「只給前 3,000 字元」時損壞的 1 題，題幹在提到選項的地方被切斷，現在不再切（見「題目收錄規則」的 `choices_only`）。合成的頁面找到的較少，因為模型把印在頁面下方的頁碼當成 `citation_page`，而頁碼不符的題目一律拒收。

### 失敗的原因

手動產生作業失敗時，`error` 是原因的代碼（`ManualQuestionGenerationFailure`），畫面依它說明學習者能做什麼。例外的文字只寫入記錄，不儲存也不顯示；以前的版本存下的文字讀成 `unexpected`。

| 代碼 | 情形 |
| --- | --- |
| `model_missing` | 模型尚未安裝，或呼叫時已被移除 |
| `model_unavailable` | Ollama 沒有回應，或執行模型時發生錯誤 |
| `model_timed_out` | 每一次詢問都沒有得到可用的回覆，最後一次是逾時 |
| `answer_unreadable` | 每一次詢問都沒有得到可用的回覆，最後一次的回覆無法解讀 |
| `unexpected` | 其他錯誤 |

- 取消不是失敗。重新開機時，執行中的作業回到排隊並重新執行，所以中斷本身也不是失敗。
- 作業成功、沒有新題目，但有待檢查的解析題時，畫面說明模型沒有給出可用的答案，而不是教材沒有選擇題。
- 匯入後的產生工作失敗或跳過時，畫面說明可以重試，並提供「重試」。學習者的要求執行中或已成功時兩者都不出現，因為要求也處理那些頁面。
- 事件串流中斷時作業可能仍在進行，畫面說明目前不知道進度，而不是產生失敗。

### 已問完的頁面

模型已完整回答的考試頁面記為已問完（`SearchedPage`，資料表 `searched_pages`），以後的手動產生作業不再詢問。全部頁面都問完、找到的題目也都已儲存時，再要求一次會立即結束，畫面顯示沒有找到更多題目，以及目前的題數。

- 只限考試頁面（`is_of_an_exam`）。
- 完整回答：模型最後一次回覆的題數少於要求的題數，不論收錄規則是否收錄；而且找到的新題目沒有因為這次的題數上限而捨棄。否則頁面上可能還有題目，下次再問。
- 沒有拒收的真題：收錄規則拒收了一個項目，而它過半的選項印在這一頁、又不是已知的題目時，這一頁不算問完，因為模型下次可能寫對。選項沒有印在頁面上的項目，或把大題指示當成題幹的項目（`section_instruction`），是模型編造的，不影響：閱讀題的文章頁幾乎每次都有這種項目，若因此不算問完，每次作業都要白問一次。
- 頁面的全部文字都問過。分次提問的頁面，每一次都要得到完整回答；有一次失敗，或題數已足夠而沒有問到最後，這一頁就不算問完。
- 呼叫失敗、取消、失敗的作業與中斷的作業不留下紀錄。紀錄與題目在同一個交易寫入：只有紀錄而沒有題目時，那些題目就再也拿不到。
- 紀錄包含頁面文字的 SHA-256、模型名稱與詢問方式的編號，三者都相同才有效。重新擷取而段落重建時，紀錄隨段落刪除。
- 詢問方式的編號是 `EXAM_PAGE_SEARCH_VERSION`，寫在 `infrastructure/ollama_question_writer.py` 的提示詞旁。提示詞、回覆的判讀或收錄規則改變，而且可能因此找到別的題目時，把它加一。`tests/unit/authoring/test_exam_page_search.py` 記有這些程式的摘要，程式一改就會失敗，提醒判斷是否要加一。
- API 的同步產生（`generate_source_questions`）與匯入時直接產生不使用也不寫入這份紀錄；畫面只使用手動產生作業。

### 從頁面讀出題目

`source_library/domain/exam_questions.py` 把整份教材的頁面一起讀一次，結果附在每個段落上（`SourceChunk.questions`，由 `authoring/domain/exam_chunks.py` 的 `chunks_with_exam_content` 附上），所以跨頁的題目也讀得到。單獨的段落（錄音、來源不明）各自讀，題本的版本說明頁不讀。`exam_content.py` 再補上題組、指示與順序。判讀順序：

1. 去掉頁面印刷的內容（`exam_pages.py`）：重複的頁首、頁碼、側邊標籤與漢字讀音。頁首不包括題目與選項：相同的題幹可以出現在兩頁的第一行。單獨一行的數字要和頁次同步，或前後都有橫線，才算頁碼；只有前面一條橫線的可能是負數。頁碼沒有和頁次同步時（只有一頁，或只有這一頁印了頁碼），最後一行正好是這一頁的頁碼也算頁碼。這個數字可能是文字時不去掉，只做記號（`can_be_page_number`）：上一行只有選項編號、它可以是下一個選項的編號、上一行以「は」「of」這類字詞結尾，或上一行沒有句號而且已是這一頁最寬的一行。四個選項排成欄時（一行四個，或兩行各兩個），下面的數字不是選項編號。
2. 以大題指示分出題組（`exam_instructions.py`）；指示最遲在第一題之前結束。聽力部分不讀，「3番」這類題號下只有選項，沒有題目；「質問 1 の答えはどれか」這樣的問句不是這種題號。
3. 決定哪些行首號碼是題號（`exam_numbering.py`）：選出彼此連續、且每一號之後都有選項的一串號碼。題號可寫成「45」「45.」「45）」「（45）」，半形或全形，後面可以沒有空格。選項編號、文章裡的數字、日期與「（1）」這類文章編號因此不會成為題號。題號只辨識出第一個數字，或完全遺失時，兩題之間的選項組數必須和缺少的題號一樣多，才補上題號；有文章的題組不補完全遺失的題號，因為那裡可能是下一篇文章。
4. 讀出四個選項（`exam_choice_labels.py`、`exam_choices.py`）：編號在行首或行中，一欄、兩欄或四欄。「2泊分」這類數量不算編號，「（注1）」不算選項。
5. 四個編號遺失一個時，只在另外三個依序出現、且看得出缺少的選項從哪裡開始時補上：前一行以句號結束，或比整行短。選項必須和其他三個相似，否則那一行屬於題幹。
6. 最後一個選項在段落結束處結束，之後的頁碼、文章與指示不算在內。那一行比整行短、又沒有句號時，看下一行：
   - 屬於選項：下一行以小寫字母開頭、只剩一兩個假名，或接上後和其他三個選項有相同的結尾。
   - 不屬於選項：下一行是文章編號、另一組編號、「第二部」「Part 2」這類標題、「page 2 of 5」這類頁尾、放不進上一行的較長文字，或下面接著一段文字的短標題。短標題要有另一個選項的行較長才算：這表示欄位還有空間，選項不是在這裡換行。
   - 兩者都看不出來時沒有題目（`end_of_choice_not_found`），因為選項被截斷時畫面上看不出來。
   - 題目裡有一行可能是頁碼時也沒有題目（`page_number_not_certain`）。只有一種情形保留：編號下面只有這個數字，而且另有選項也是數字，這時它就是選項。其他三個選項都以數字結尾、最後一個卻沒有，而且這一頁在它下面只剩一個數字時，也沒有題目：「第 13 章」「第 14 章」「第 15 章」之後的數字可能屬於最後一個選項。
7. 克漏字題只有題號與選項，題幹就是題號；指示必須要求填空，而且題號出現在文章裡。其他題目沒有題幹時沒有題目。兩欄選項被讀成先左後右時（`exam_columns.py`），各題缺少的編號必須和最後一題之後的編號完全相同，才分配給各題。

題號、題幹或任何一個選項不確定時沒有題目。原因（`QuestionUnreadable`）的題數寫入記錄：`Read N questions from the pages; not certain and left out, by reason: {...}`。五個選項與以字母標示選項的題目（「A.」「a)」「[A]」「A:」等）不在讀取範圍內，也不會被當成別題的選項（`exam_lettered_choices.py`）。字母要在標籤的位置才算標籤：每行的開頭，或同一行裡依序排到 D 而且各項不以逗號結束。「A: 10, B: 20」與「Class A」是題目的文字，這樣的題目照常讀取。題幹裡以「A. … B. … C. … D. …」列出步驟的題目也沒有題目，因為看起來相同。

題組取自題目上方最近的一段指示。同一頁有閱讀題組與字彙題組時，各題只屬於自己的題組。

以前有兩層：逐頁的正規表示式，以及題目不足時的容錯備援。現在合併為一種讀法。`exam_question_starts.py` 保留給文章使用，因為文章的結尾也需要選項不完整的題目。

量測（2026-12-29，三次 N1 考試的五份題本，每份 66 題，共 330 題；標準答案在修改解析器之前寫成）。「正確」指題號、題幹與四個選項都和頁面文字相同：

| 題型 | 題數 | 修改前：找到／正確 | 修改後：找到／正確 |
| --- | --- | --- | --- |
| 文字、語彙 | 125 | 62／37 | 124／124 |
| 文法 | 50 | 20／12 | 47／47 |
| 句子重組 | 25 | 9／6 | 19／19 |
| 克漏字 | 20 | 3／0 | 16／16 |
| 閱讀 | 100 | 46／41 | 100／100 |
| 公告 | 10 | 4／1 | 9／8 |
| 合計 | 330 | 144／97 | 315／314 |
| 不存在的題目 | | 28 | 0 |

沒有找到的 15 題：兩個以上的選項編號遺失（4 題）、句子重組題的兩欄文字交錯（5 題）、克漏字題的選項與編號混亂（4 題）、題號排在選項之後（1 題）、最後兩個選項的分界不明（1 題）。修改前正確的 97 題全部保留；其中 75 題每個欄位相同，19 題的原文摘錄不再混入前一題、文章或頁碼，3 題補上同頁的指示。2011 至 2023 年的十份題本由 451 題增為 651 題，減少的都是聽力選項、附註或與前後題混合的項目。

單獨一頁的頁碼另外量測：十五份題本的每一頁各自單獨讀，再把該頁的頁碼（另試 1 至 5）加在最後一行，與沒有頁碼時比較，共 4,959 題。以前有 340 題讀不到，9 題的內容改變，另有 13 題多了以頁碼充當的選項；現在有 83 題讀不到，讀到的題目全部相同。這 83 題的最後一個選項以「は」「て」等字結尾，或是該頁最寬的一行，看不出數字屬於選項或頁碼。

模型抽題時，解析器已讀出的題目不再收錄（`already_read`），跨頁的題目在兩頁都算已讀。只有題幹相同還不算同一題，因為考卷常用同一句話問不同的文章：選項大多相同，且題號或題幹相同；或題號與題幹都相同，且至少有一個選項相同。模型從文章頁寫出的克漏字題，題號（沒有題號時是句子）與大多數的選項要和已讀出的空格相同；題號或句子裡的數字相同還不夠。以上述 330 題模擬模型寫出的題目（有題號、沒有題號各一次）檢查：已讀出的 315 題都不再收錄，沒有讀出的 15 題都保留。

### 閱讀題的文章

文章由 `source_library/domain/exam_passages.py` 讀整份教材的頁面：文章可能在題目的前一頁，也可能跨頁。`SourceLibraryQuestionSources.chunks_of` 把整份教材的文章也附在每個段落上（`SourceChunk.passages`），解析器與模型寫出的題目都經 `domain/question_passages.py` 的 `with_passage` 取得文章、題組與題組指示。文章一定來自教材，不採用模型寫的內容。

判讀順序：

1. 去掉每頁重複的頁首、頁碼、側邊標籤與獨立成行的漢字讀音（`exam_pages.py`，規則同上節）。頁首與標籤只依「在多頁重複」判斷，不依文字內容。
2. 以大題指示分出題組，只處理提到文章或另一頁的題組；聽力部分除外。同一頁有兩個題組的題號相同或都已遺失時，第二個的 `group_key` 加上序號。
3. 找出題目開頭（`exam_question_starts.py`）：題號連續、與下一題之間有選項。選項的編號遺失一兩個也可以；文章裡以數字開頭的行（空格編號、「50年前…」）與下一題之間沒有選項，不算題目。
4. 「(1)」「(2)」等記號把題組分成各篇文章；記號只出現在題組開頭或前一篇的題目之後，其他位置的是文章裡的條列。文章是指示或記號之後、到第一題之前的文字，包括註解。提到「右のページ」而題目在前時，文章是最後一題之後的文字。

分界不確定時沒有文章：記號或指示遺失（題目的選項之後還有大段文字）、題號遺失使題目混入文章、文章中間有單獨一行的「(2)」、缺頁、文字少於 50 字或超過 6,000 字。不會改用別組的文章；`chunks_of` 只記錄各原因的題數。

有文章的題目，最後一個選項與原文摘錄在下一篇文章或下一段指示開始處結束，題幹從自己的題號開始。模型寫出的題目另外去掉選項後面的頁碼；頁碼前面必須有空白，「2013」不會因為在第 13 頁而少了「13」。其他題目的解析結果不變。

模型推論答案時，`fast_first_prompt` 把文章放在題目之前；超過 2,400 字的文章不放入：提示詞的上下文是 4,096 token，而只給一半可能導致錯誤的答案。在量測的題本上，提示詞的中位數由 676 字增為 1,411 字，最長 2,142 字（1,121 token）；文章達到上限時約 1,650 token。模型抽題（`write_reasoning_questions`）的提示詞不變，仍只看該頁文字。

克漏字題的題幹只有題號，因此提示詞改為指明空格，並以 `domain/cloze_sentence.py` 把每個選項放進空格所在的句子（空格在句首或句尾時，連同相鄰的一句）。題號在文章中不是剛好出現一次，或文章沒有放入時，題目維持原樣。沒有文章的題目，若有題節指示（`section_instruction`），則放在題目之前（`Task:`）；詢問讀音的提示詞不變。

量測（2026-12-30，十一份 N1 題本、702 題，答案取自題本所附的答案表；產品設定（溫度 0）一次，溫度 0.5 以固定種子另作）：克漏字題 45 題由每次 20 至 22 題正確增為 25 至 26 題（各五次）；近義詞題 65 題由 50 至 52 題增為 54 至 56 題，詞語用法題 64 題由 37 至 45 題增為 47 至 52 題（各三次）。其他題型的差異在 3 題以內。只指明空格的編號沒有幫助（19 題），先寫理由再作答也沒有（20 題）。句子重組題的正確率低於隨機猜測（53 題中 7 題），不受此影響。

量測（2026-12-29，三次 N1 考試的五份題本，每份 26 題閱讀與克漏字題，共 130 題；文字由 Capture Runtime 的辨識方式取得）：

| 項目 | 沒有文章時 | 加入文章後 |
| --- | --- | --- |
| 解析器找到的題目 | 51 | 51 |
| 其中文章完整（98% 以上的字） | 0 | 51 |
| 其中有別篇文章 | 0 | 0 |
| 最後一個選項混入文章或指示 | 6 | 0 |
| 混入頁碼或頁面標籤 | 21 | 1 |

之後解析器改為上節的讀法，找到 130 題中的 125 題，每一題都有完整的文章，沒有別篇文章。其餘的題目由模型抽題；以全部 130 題的題幹與題號驗證，130 題都對應到完整的文章。只有題幹而沒有題號時，108 題有完整的文章，其餘 22 題（主要是克漏字題）沒有文章，沒有一題對應到別篇。另以 2011 至 2023 年的十份題本檢查：找到 228 題，其中 217 題有文章，沒有發現別組的文章，但有一篇公告混入後一題的題目文字；一份省略大題指示的題本完全沒有文章。最長的文章是 1,422 字。

#### 沒有大題指示的題目

題目上方沒有「問題N …」這類大題指示時，無法確定文章從哪裡開始，所以不給文章，但要說明文章沒有讀到。`source_library/domain/exam_unread_texts.py` 判斷這樣的題目是否依據一段文字，結果附在每個段落上（`SourceChunk.without_instruction`）；`with_passage` 把題目形式設為 `about_a_text`，練習時顯示「這一題的文章沒有讀到，請對照原始檔。」。選項以數字或字母標示都可以，一行一個或排在同一行都讀；解析器沒有讀出的題目也算，因為模型仍可能抽出它。模型寫的題目以題幹在頁面上尋找；它有題號時，題號也必須相同。頁面上有幾題題幹相同時，每一題都符合才算。模型不能自己宣稱 `about_a_text`。

算是依據一段文字：

- 上方的完整句子有 70 個漢字或假名以上（英文 140 個字母）。沒有列出的作答說明很少這麼長，所以長度是主要的依據。標題、姓名與班級欄、頁首頁尾不算；從含有「選出」「作答」「choose」「questions」等作答用語的句子起，到那一段結束也不算，因為作答說明常接續好幾句。A 與 B 的對話算文字。
- 上方有要求閱讀文章的指示，例如「請閱讀下列短文」「refer to the following notice」；「次の文を読んで」指的是一個句子，「根據上下文意」指的是同一句的前後文，都不算；要求看對話或課文的指示也不算，因為字彙與文法題也這樣問。
- 下面接續的題目，包括下一頁的，直到另一段指示、「二、詞彙」「Part 2」這類標題，或題號重新開始。
- 模型抽出的題目漏掉印在問句與選項之間的表格（50 字以上）。題幹在句子中間中斷時不算，因為受損的是題目本身。

不確定時不說明：

- 前一題延續的部分、選項編號遺失的題目，以及題號之後的長題幹，都不算上方的文字。最後一個選項最多可以延續三行，也可以換頁；只有它是短語、那一行明顯還有空間時，才確定在那一行結束。有選項的編號遺失時，每個選項都算三行。
- 第一題是第 1 題時，之前各頁的文字可能是考卷的說明。
- 同一段文字下面超過 15 題時，它是整份考卷的引言。
- 整段文字都沒有句號，或文章與題目不在相鄰的頁面。
- 緊接在作答說明之後、中間沒有換段的文字，會和說明一起略過。不含任何作答用語的長篇考試規則，仍可能被當成文字；編號的公告（「1.」「2.」「3.」）則可能被當成選項而不說明。

量測（2026-12-30，十五份題本）：整份讀取時每份都有大題指示，966 題的結果與以前完全相同，337 題的文章都保留。每一頁單獨讀取（如同逐頁拍照匯入）時，885 題中有 77 題顯示這項說明，逐題對照頁面都正確；五份有標準答案的題本中，字彙、文法與句子重組題都沒有。

已儲存的題目沒有文章（migration 40 之前）。教材的頁面文字仍在 `source_chunks.raw_text`，因此可以不重新擷取就補上文章，但目前沒有這個功能；學習者可以自行補上。

### 題目收錄規則

模型抽出的每一題依序檢查，第一個不通過的檢查就是拒收原因（`AdmissionRejection`）。前半是模型 JSON 的結構檢查（`infrastructure/reasoning_parser.py`），後半是內容規則（`domain/question_admission.py`）。

| 順序 | 原因代碼                | 規則                                                                                  | 為什麼需要                                                 |
| ---- | ----------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| 1    | `incomplete_item`       | 要有題幹、至少兩個選項與答案                                                          | 模型偶爾回傳空項目                                         |
| 2    | `invalid_confidence`    | 信心值要是 0–1 的數字                                                                 | 結構檢查                                                   |
| 3    | `unresolved_source`     | `chunk_id` 或 `citation_page`（接受 `8`、`"8"`、`"page-8"`、`8.0`）要對到提示中的頁面 | 模型以 `"page-8"` 標頁；`null` 頁碼改依 `chunk_id`         |
| 4    | `listening_page`        | 原文為紙本聽力頁（「聴解／聽解」、「問題用紙」與「聞いて」，或單獨一行的「3番」或「番」）時拒收                  | 聽力題本只印選項，沒有音檔無法作答；只用於印刷的頁面，不用於錄音的段落 |
| 5    | `choices_only`          | 題幹尾端若有本題的選項接連出現（帶有編號，或全部選項連成一列）就切掉（`domain/copied_choices.py`）；切完為空則拒收。後面還有句子時不切，題幹的句子只是提到選項時也不切。選項抄在句子的空格裡時還原為空格，見下 | 模型常把選項抄進題幹；題幹也可能本來就提到選項                                       |
| 6    | `section_instruction`   | 含「1・2・3・4」列舉，或以「次の」開頭並要求選擇者拒收                                | 模型把大題指示當題幹；引用「選んでください」的真題不受影響 |
| 7    | `stem_is_a_choice`      | 題幹（去除句讀）等於或包含在某選項中時拒收                                            | 文章文法頁只有片段，模型以選項充當題幹                     |
| 8    | `stem_not_in_source`    | 考試頁面上，題幹至少 60% 的字元（三字以上連續片段）要出現在原文；題幹不是整句印在頁面上時，本題選項的文字（六字以上）不算原文，否則模型把選項改寫成題幹也會通過；題幹以「...」或「…」略去頁面上的文字時，或選項抄在句子中間而頁面不是這樣印時，也拒收 | 擋下模型改寫、翻譯、縮短或捏造的題幹；哪些頁面是考試頁面見下 |
| 9    | `choices_not_in_source` | 考試頁面上，過半的選項要印在同一頁（不計空白、大小寫與選項編號；四個字元以上、不含數字的選項可以有一個字元不同） | 文章在這一頁、題目在下一頁時，模型會自行出題並編造選項；頁面過長而選項被截斷時也會 |
| 10   | `answer_not_in_choices` | 答案（可為選項文字、編號或 A–D 字母）要對到選項                                       | 結構檢查                                                   |
| 11   | `excerpt_not_in_source` | 原文摘錄要能在頁面中找到（忽略空白）。找不到，但題幹有空格（「_」），而且空格前後的文字在頁面上相連時，摘錄改取頁面上的同一句 | 確保出處可追溯                                             |
| 12   | `not_a_question_item`      | 排除版本說明、著作權等非題目文字                                                      | 既有規則                                                   |
| 13   | `already_read`          | 解析器已讀出同一題（比對題號、題幹與選項，見「從頁面讀出題目」）或同一個克漏字空格時拒收 | 同一題不應出現兩次                                         |
| 14   | `choice_cut_short`      | 選項在頁面上位於自己的編號（如「C.」「(c)」「3)」）之後，且在以空白分詞的文字中間結束時，補到同樣式的下一個編號為止；最後一個選項補到空白行、下一題的題號或頁尾。無法確定結尾就拒收：出現兩處、空白行或下一題之前找不到或不只一個下一個編號、行尾有連字號、最後一個選項下面還有別的行、超過 200 字，或補齊後兩個選項相同。頁面上不是以選項印出的文字不受影響 | 模型有時在單字中間停下，截斷的常是答案；錯的選項比少一題更糟 |

考試頁面（`domain/exam_chunks.py` 的 `is_of_an_exam`）是印有考試內容的頁面，和它的前後各一頁。考試內容指：大題指示（「問題3」「選びなさい」「最もよいもの」「Mondai 3」，或句首的「Choose」）、字母選項，或解析器讀到的題目。只含「環境問題」「you can choose」這類詞語的頁面不算。閱讀題的文章常自成一頁，看起來和課本的章節一樣，只能由隔壁的題目頁認出。錄音的段落不是頁面，不受考試頁面的規則限制。兩邊的代價：十五份題本與兩次 N1 匯入中，要交給模型的 68 頁全部認得出來；連續三頁以上的長文，中間的頁面認不出來，模型可能為它編題。課本裡，習題頁的前後各一頁不能由模型自行出題，其他章節可以。以前只要整份教材讀到一題，每一頁都算考試頁面。

填空題的空格（`domain/stem_blanks.py`）：文字辨識常遺失句子的空格，模型於是把選項寫進空格的位置，例如「He went to (A) visit (B) paint (C) forget (D) borrow the well.」。符合下列全部條件時，這個位置換成「____」：

- 題幹依照選項的順序，在同一處寫出本題的全部選項，每個選項前都有不同的編號。
- 空格前後的文字，在頁面上依同樣的順序相連（不計空白、標點與大小寫）。
- 選項後面還有文字。後面只有句號時，表示句子以空格結尾；前面已是完整的句子（以「?」「。」等結束），或後面什麼都沒有時，看不出是不是空格，照舊切掉選項，題幹和頁面印的一樣。

其他情形照舊判斷，摘錄對不到原文時拒收。

量測（2026-12-30，虛構的英文考卷，23 題）：以前各次匯入找到 7 至 22 題；現在每次都找到全部 23 題，沒有損壞的題幹或選項。

量測依據（2026-10-30，`qwen3.5:9b`、RTX 4060、三份 N1 題本、210 題標準答案）：修正抽題前，混合策略找回 40 題、答對 33 題；開放未解析頁抽題後找回 55 題、答對 46 題，但模型抽出的 65 題中有 50 題對不到標準題目。以記錄的這 65 題重算，收錄規則保留全部 15 題正確抽題、拒收 35 題（聽力頁 17、題幹就是選項 8、大題指示 6、題幹不在原文 4），另有約 7 題在切除黏著選項後與標準題目完全相同。

量測（2026-12-29，證照、英文與 N1 考卷，模型寫出、沒有題號的 70 多題）：考卷上確實有的題目，題幹至少 82% 出現在原文，選項幾乎都印在同一頁；模型編造的題目題幹為 0% 至 64%，選項都不在頁面上。例外是選項在 3,000 字的上限之後才出現的一題，題幹完整而選項是編造的，現在也拒收。沒有「聴解」字樣的聽力續頁印有真正的選項，模型會以頁首充當題幹，所以改以單獨一行的「3番」辨認：十五份題本中有這種行的 48 頁都是聽力頁，沒有一頁有讀到的題目。

已知限制：句子重組題抽出的題幹缺少「＿＿ ★ ＿＿」空格；同頁偶有題幹與選項配錯；註解編號「（注1）」有時被當成題目的選項。這些仍會收錄，需要學習者以既有的標示與修正處理。

診斷：每次抽題後記錄一行 `Reasoning extraction admitted N of M items; rejected by reason: {...}`，只含計數，不含題目或原文。新增規則時，在 `domain/question_admission.py` 加原因代碼與判斷、在 `tests/unit/authoring/test_question_admission.py` 加測試，並更新此表；先以記錄的抽題結果重算前後差異再上線。

## 與其他上下文的關係

- 教材來源：為教材產生題目時，經 `source_library.application` 的 `list_chunks` 與 `view_source` 讀段落與教材。同步產生、匯入時直接產生、背景工作與手動作業提交題目時，經 port `SourceQuestionCount` 在同一個交易裡呼叫教材來源的 `record_import_question_count`、`record_question_count`。手寫一題時，同一個 port 的 `record_authored_question_count` 在儲存題目的交易裡只寫題目數，狀態、失敗訊息與 `updated_at` 不變。`SourceLibraryQuestionSources` 經教材來源的用例 `list_chunks`、`view_chunk` 讀取段落。
- 教材來源：教材的作業失敗、取消或重試時，教材來源經它的 port `SourceQuestionJobs` 呼叫 `discard_unfinished_generation_jobs`；`bootstrap/source_library_links.py` 把作業交易的連線交給 `SqliteQuestionGenerationJobRepository`，工作和教材的重設一起寫入或一起復原。
- AI 供應：`question_writer_for` 依設定的供應者挑選題目編寫器；Ollama 經 JSON 對話寫題目；背景產生使用背景產生參數、產生歸屬與釋放資源（見 [ai_providers.md](ai_providers.md)）。
- 學習專案：確認專案存在仍直接呼叫 `projects.infrastructure`（已知例外，C5 處理）。
- 練習與複習：練習經自己的 port `PracticeQuestions` 呼叫 `source_questions`、`find_question`、`questions_for`。實作把練習交易的連線交給 `SqliteQuestionRepository`，所以讀到的是這次交易裡的題目。
- 教材匯入：教材來源匯入或重試教材、擷取出段落後，經它的 port `ImportedQuestionGeneration` 呼叫 `generate_imported_questions`；題目編寫實作這個 port，教材來源不依賴題目編寫。

題目編寫不依賴擷取整合、練習與複習、語言模型佈建（import-linter「Question Authoring does not depend on its downstream contexts」）。

## 規則與資料來源

- 資料表：`questions`、`question_generation_jobs`、`manual_question_generations` 屬題目編寫；migration 在 `platform/database.py`。題目編寫的 SQL 不再寫 `sources` 或讀 `source_chunks`。
- 確定性解析：`domain/deterministic_parser.py`、`domain/exam_chunks.py`，與教材來源的 `exam_questions`、`exam_content`。
- HTTP：`/projects/{project_id}/questions`、`/projects/{project_id}/sources/{source_id}/questions`、`…/question-jobs`、`…/question-generations`（DTO 在 `authoring/api/schemas.py`）；產生工作與手動作業的即時狀態經 `authoring/api/operation_events.py` 的 server-sent events（`…/question-jobs/events`、`…/question-generations/{operation_id}/events`）；事件名稱為 `question-jobs` 與 `question-generation`。串流與心跳由 `platform/sse.py` 提供，快照來自 `list_generation_jobs` 與 `view_manual_generation`，所有工作都結束時（`all_jobs_ended`）或作業結束時串流結束。
- API 的 `AnswerKeySource`、`QuestionGenerationStrategy`、`QuestionGenerationJobStatus`、`ManualQuestionGenerationStatus` 列舉值對應到概念集的 `authoring.*`。

## 前端

程式：`apps/cert-prep/src/app/authoring`（C7 第四部分）。規則在 `sheriff.config.ts`：每一層是一個 Sheriff 模組，標上 `context:authoring` 與 `type:<層>`，別的模組只能經它的 `index.ts` 引用。

| 層        | 公開（`index.ts`）                                                   | 內容                                                                                                                                                                                                                                                                            |
| --------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `domain`  | 全部（`export *`）                                                   | 題目編修、產生策略與背景產生工作摘要的型別（`QuestionEdit`、`QuestionGenerationStrategy`、工作摘要）、題目面板的動作與 view model（產生與編修動作）與文字格式化，以及顯示選項時去掉原卷題號的 `displayChoice`        |
| `data`    | 題目 store                                                   | 專案的題目（`/questions` 的 HTTP resource）、編修中的題目、可練習的判斷（可練習性服務）、手動產生作業與它的事件串流、匯入後背景產生工作與它的事件串流（背景題目工作 store）；都是 `providedIn: 'root'` |
| `ui`      | 產生狀態與題目編修元件 | 只收 view model、送出動作的元件：產生狀態與產生、重試、取消的按鈕；一題題目的檢視與編修卡片                                                                                                                                                                                     |
| `feature` | 題目面板元件                                          | 題目面板：注入 store、組出 view model、處理 `ui` 的動作                                                                                                                                                                                             |

題目編寫只引用自己、教材來源（`source-library/data` 的 `SourceLibraryStore`：目前的教材、教材活動；`SourceProcessingStore`：產生或重試後重新讀教材）、學習專案（`projects/data` 的 `ProjectStore`）、執行環境（`runtime/data` 的 `HealthStore`：AI 供應不能用時開啟 Ollama 安裝或模型下載的同意對話框）與 `core`。它不引用練習，所以沒有要反轉的呼叫。下游經 `authoring/data` 用 題目 store：練習（`PracticeStore`、練習面板、錯題複習）與殼層（`WorkspaceFacade` 切換專案時重設並載入題目）；練習面板與錯題複習經 `authoring/domain` 用 `displayChoice`。

### 題目的重新載入

`題目 store 的載入方法` 載入目前專案的題目：第一次打開查詢，之後重新查詢。查詢還沒有回應時又要重新查詢，就放棄那一次、重新查詢，因為它的回應可能是上傳之前的（`core/data` 的 `askAnew`）。它在這些時候被呼叫：

- 殼層的 `WorkspaceFacade` 切換專案時。
- 教材來源的 `SourceLibraryStore.sourceActivity` 換成新的值時：學習者上傳、選教材（再選同一份也算），以及有教材變成目前的教材。上傳在第一次查詢題目之後才完成時，教材變成目前的教材，題目再查一次，所以不會被當成專案沒有題目（[決策 D19](../../.agents/PLANS/ddd-refactor/decisions.md)）。
- 手動產生或重試完成，以及背景產生工作的事件串流報告進度時。
- 練習的 `PracticeStore` 與練習面板需要最新的題目時。

背景題目工作 store 在目前的教材可用時讀一次它的產生工作。匯入後的工作在教材可用之後才建立，所以 app 看到教材從處理中變成可用時，會開啟事件串流等待這些工作；題目寫入後就出現在面板，並提供開始練習的入口。同時匯入多份教材時，各份分別記住；之後再選到同一份教材時不再等待。其他可用的教材只有在工作還沒結束時才開啟串流。已知沒有未結束工作的教材失去串流時不顯示錯誤；工作讀取失敗時，畫面說明無法更新進度，並提供重試。

題目 store 在 app 啟動時由 `WorkspaceFacade` 建立，在每一頁都監看教材活動：在其他頁切換專案時，最新的教材變成目前的教材，題目也會再查一次；回到 `/sources` 時不再重新查詢。教材頁（`/sources`，`core/shell` 的 `SourcesPage`）只排版教材來源的匯入面板與題目面板，沒有狀態也沒有邏輯。題目重新載入的路由測試 以真的路由、殼層與 store 對 `HttpTestingController` 記錄每個請求與事件串流的順序：打開 `/sources`、第一次查詢回空之後才完成的上傳、選另一份教材、再選同一份、切換專案。
