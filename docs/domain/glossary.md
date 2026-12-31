# 通用語言（Ubiquitous Language）

狀態：**使用中**。這張表是命名的依據：畫面、文件、程式、API 用同一個詞。新增或改名時，同一個 PR 更新這張表；後端測試 `tests/unit/test_ubiquitous_language.py` 檢查 domain 層的公開名稱都在程式名稱欄。

## 學習專案

| 中文     | 程式名稱      | 意思                                     |
| -------- | ------------- | ---------------------------------------- |
| 學習專案 | `Project`     | 一組教材、題目與練習的範圍，例如一次檢定 |
| 專案選單 | Project | 上方列最左邊的選單：選擇開啟的專案；旁邊的「新增專案」按鈕建立新的專案 |
| 主要頁面 | Main pages | 上方列的四個去處：教材 `/sources`、練習 `/practice`、錯題 `/mistakes`、設定 `/settings` |
| 設定 | Settings | `/settings`，介面語言、執行環境與運算裝置，以及這個版本的說明與文件；沒有專案或本機服務時也能打開 |
| 專案名稱 | `ProjectName` | 專案的名稱，不能是空字串                 |

## 教材來源

| 中文             | 程式名稱                                      | 意思                                                           |
| ---------------- | --------------------------------------------- | -------------------------------------------------------------- |
| 教材             | `Source`                              | 匯入的一份 PDF、圖片或錄音                                     |
| 教材類型         | `SourceKind`                                   | `pdf`（PDF）、`image`（圖片）、`recording`（錄音）             |
| 原始檔           | `SourceFile`                                  | 匯入的檔案、它的 SHA-256 與存放位置                            |
| 段落             | `SourceChunk`                               | 教材切成的一段文字，題目由段落產生；錄音的段落有時間區間與翻譯，沒有頁碼 |
| 頁數             | `page_count`                                  | PDF 或圖片的頁數；錄音沒有頁，是空值                           |
| 已處理頁數       | `processed_page_count`                        | 已擷取完成的頁數；錄音沒有頁，是空值                           |
| 頁碼             | `page_number`                                 | 頁面段落所在的頁，從 1 起算；時間段落沒有頁碼，是空值          |
| 教材狀態         | `SourceStatus`                        | 處理中、取消中、已取消、可用，或處理失敗的原因                 |
| 擷取結果         | `PageExtraction` | 一次擷取得到的頁面、狀態                           |
| 擷取頁面         | `ExtractedPage`                               | 擷取出的一頁文字與擷取方式                                     |
| 轉錄結果         | `Transcript`                                  | 一份錄音轉錄出的各段文字、使用的模型、裝置與警告；完成後就存下，不等翻譯 |
| 擷取方式         | `ExtractionMethod`                         | `text_recognition`、`transcription`、`none`，或歷史資料的 `text_layer`                            |
| 擷取警告         | `extraction_warnings`                        | 擷取完成後需要試讀或檢查的提示                         |
| 失敗訊息         | `failure_message`                             | 擷取或錄音處理失敗的原因：Cert 自己的說明，不含 Capture Runtime 的原文。記錄沒有文字的教材時不寫入失敗訊息 |
| 教材匯入後狀態 | `Source.status_after_import_questions` | 匯入產生題目後記錄的教材狀態                       |
| 內容類型         | `ContentProfile`                              | 教材的題型慣例，例如 `jlpt_vocabulary`、`jlpt_grouped`         |
| 文字分類         | `TextClassification`                          | 一段文字判斷出的內容類型與判斷依據                             |
| 行範圍           | `LineMetadata`                                | 段落在原文的起訖行與行數                                       |
| 題目區塊         | `ParsedQuestionBlock`                         | 從教材文字切出的一題：題號、題幹、選項與所屬題組               |
| 考卷頁面 | `ExamPage`、`ExamLine` | 判讀題目與文章時讀的一頁文字與其中一行；每頁重複的頁首、頁碼、側邊標籤與獨立成行的漢字讀音不算內容 |
| 辨識行 | `RecognizedLine` | 文字辨識寫下的一行，以及它的外框：左、右、上、下 |
| 印出的線 | `PrintedLine` | 考卷印出、辨識沒有寫進文字的橫線（空格、表格線或註腳分隔線）；可記下所屬的文字行與字元之間的位置 |
| 有線的頁 | `LinedPage` | 一頁的辨識行、印出的線與頁碼 |
| 文章 | `Passage`、`passage` | 閱讀題與克漏字題所依據的完整文字，連同註解；一定取自教材原文，保留換行。兩篇對照的文章（A 與 B）與公告、表格各算一篇 |
| 題組 | `group_key` | 依同一段指示作答的題目；有多篇短文時，每篇文章的題目自成一組。同一份教材中 `group_key` 相同且有文章的題目，用的是同一篇文章；學習者自行補上文章的題目不屬於題組 |
| 題組指示 | `group_prompt` | 題組的作答指示，例如「問題10 次の文章を読んで…」；不含文章 |
| 文章題 | `PassageQuestion`、`ExamPassages` | 一份教材中依文章作答的題目：題號、題組、文章，或沒有文章的原因 |
| 題目開頭 | `QuestionStart`、`NumberedStart` | 開始一題的那一行。前者用來判斷文章在哪裡結束，選項不完整也算；後者用來讀出題目，記下題號、把握程度與選項到哪一行 |
| 考卷題組 | `ExamGroup` | 一段指示與它下面的各行；聽力部分另外標示，不從中讀題 |
| 考卷題目 | `ExamQuestion`、`ExamQuestions` | 從整份教材的頁面讀出、題號、題幹與四個選項都確定的題目，以及沒有讀出的題數與原因 |
| 沒有讀出的原因 | `QuestionUnreadable` | 找不到選項（`choices_not_found`）、選項缺編號而分界不明（`choice_without_label`）、選項不能使用（`choice_not_usable`）、超過四個選項（`more_than_four_choices`）、最後一個選項在哪裡結束不明（`end_of_choice_not_found`）、沒有題幹（`stem_not_found`）；題號遺失另計為 `number_not_found`。只計數，不進 API |
| 題目中的一行 | `QuestionLine` | 題號之後到下一題之前的一行，以及它是否比整行短 |
| 行首號碼 | `LeadingNumber` | 一行開頭的號碼與印刷形式，例如「45」「45）」「（45）」；也可能是數量 |
| 選項編號 | `ChoiceLabel`、`ChoiceLabels`、`InlineLabel` | 選項前的 1 到 4；在行首，或分欄排列時在行中 |
| 下方選項 | `ChoicesBelow` | 一行下面最先出現的一組選項編號，用來判斷那一行是不是題號 |
| 題幹與選項 | `ReadChoices` | 從一題的各行讀出的題幹與四個選項 |
| 分欄克漏字題 | `ColumnQuestion` | 選項印成兩欄、辨識時先讀完左欄再讀右欄的克漏字題 |
| 沒有文章的原因 | `PassageMissing` | 文字缺漏（`text_missing`）、分界遺失（`boundary_lost`）或過長（`too_long`）；只計數，不進 API |
| 題目形式         | `QuestionItemKind`                            | 一題是單獨的字彙題，還是題組裡的一題，或上方沒有大題指示、但依據一段文字的一題（`about_a_text`），或句子重組題（`word_order`） |
| 句子重組題 | `QuestionItemKind.WORD_ORDER` | 四個選項各填一格空格，問標有「★」的那一格是哪一個選項的題目。不採用模型推論的答案；教材上印出的答案保留。還沒有答案時由學習者填入，並排在題目畫面最前面 |
| 沒有大題指示的題目 | `QuestionWithoutInstruction` | 上方沒有「問題10」這類大題指示的一題，以及頁面上是否有它依據的文字；只用來說明文章沒有讀到，不給出文章 |
| Markdown 匯出    | `MarkdownProjection`                          | 可匯出的 PDF 與用來產生 Markdown 的段落                        |
| 教材無法提供     | `SourceUnavailable`                   | 教材不能以要求的形式提供，例如圖片沒有 Markdown                |
| 匯入作業         | `SourceOperation`                           | 一次匯入、擷取、檢閱或重試，以及它還能不能取消                 |
| 作業狀態         | `SourceOperationStatus`                     | 排隊、執行中、要求取消、已取消、成功、失敗                     |
| 作業階段         | `SourceOperationPhase`                      | 上傳、處理、等待檢閱、轉錄、翻譯、取消中、寫入結果等           |
| 教材檔案遺失 | `source_file_missing` | 找不到可重試的原始檔 |
| 教材重試衝突 | `source_retry_conflict` | 教材已有作業，或作業 ID 與現有作業衝突 |
| 教材無法重試 | `source_retry_not_allowed` | 目前狀態不允許重試 |
| 失敗後的教材狀態 | `SourceFailureState`                        | 作業失敗或取消後，頁面教材留下的狀態，之後可以重試             |

## 擷取整合

| 中文             | 程式名稱                       | 意思                                               |
| ---------------- | ------------------------------ | -------------------------------------------------- |
| 擷取             | capture                        | 交給 Capture Runtime 做 OCR 或語音轉文字的一次工作 |
| 擷取檢閱         | `CaptureReviewSession`         | 使用者檢查擷取結果、確認後才寫成教材段落           |
| 擷取頁 | Capture Workbench | `/sources/capture`，從 PDF 或圖片擷取教材 |
| 擷取檢閱狀態     | `CaptureReviewStatus`          | 等待、確認中、完成、取消，或失敗                   |
| 擷取檢閱的結束   | `CaptureReviewEnding`          | 要求檢閱進入完成、取消或失敗，以及結束時的事件序號 |
| 擷取檢閱無法轉換 | `CaptureReviewTransitionError` | 檢閱的狀態不允許這次轉換                           |
| 擷取檢閱失敗 | `capture_review_failed` | 擷取檢閱以失敗結束；帶已儲存的教材作業階段與失敗訊息 |
| Capture Runtime 無法使用 | `CaptureRuntimeUnavailable` | Capture Runtime 沒有設定或連不上（`capture_runtime_unavailable`） |
| 擷取需求無法使用 | `CaptureRequirementUnavailable` | runtime 在執行，但來源需要的擷取引擎沒有安裝（`capture_requirement_unavailable`） |
| 語言模型無法使用 | `LanguageModelUnavailable` | Ollama 或模型連不上、沒有安裝，或回應無法使用 |
| 安裝無法執行 | `InstallerUnavailable` | 安裝程式或下載無法執行 |
| 擷取來源證明 | `extractionProvenance` | 擷取的引擎、模型、裝置與 runtime 版本；`recorded` 是寫成教材時存下的，`reconstructed` 是舊教材推回的（模型與版本為空） |
| 安裝產物 | `artifact` | 桌面安裝紀錄裡安裝內容的識別，包括 Capture Runtime 發行版 |

## 題目編寫

| 中文             | 程式名稱                      | 意思                                                            |
| ---------------- | ----------------------------- | --------------------------------------------------------------- |
| 題目         | `Question`               | 由段落產生或手動建立、可以編修的選擇題                          |
| 手寫題目         | `NewQuestion`            | 學習者自己寫的題目；引用出處時教材與段落要一起給                |
| 漢字讀音片段     | `ReadingSpan`                 | 詞典提供的題幹原文片段與平假名讀音                              |
| 讀音解答         | `ReadingSolution`             | 唯一讀音相符的選項、原文片段、讀音與固定的繁體中文解說          |
| 讀音詞典         | `ReadingLexicon`              | 提供題幹內含漢字片段讀音的 application port                      |
| 抽出題目         | `ExtractedQuestion`           | 模型從原文頁面抽出的題幹與選項，連同該頁原文，等待收錄判斷        |
| 題目收錄         | `QuestionAdmission`           | 一題抽出題目的收錄結果：清理後的題幹，或拒收原因                  |
| 拒收原因         | `AdmissionRejection`          | 抽出題目未被收錄的原因代碼；只記錄與量測，不進 API                |
| 讀音題節規則     | `section_asks_for_reading`     | 題目前同段落的指示含「読み方」或「よみかた」才可使用讀音詞典    |
| 題節指示         | `section_instruction`         | 同段落中題目前最近的題節指示，只在解析與題目建議內部傳遞        |
| 題目編修         | `QuestionEdit`                   | 學習者對題目的修正；只改有給的欄位，出處不變              |
| 答案來源         | `AnswerKeySource`             | 答案由學習者給、教材上的答案，或模型推論                        |
| 題目解說         | `rationale`                   | 和題目存在一起、說明答案為什麼正確的文字；可以沒有，沒有時畫面不顯示，仍可練習 |
| 題目解說的來源   | `RationaleOrigin`、`rationale_origin` | 題目解說是誰寫的：模型（`model`）、讀音詞典（`dictionary`）或學習者（`learner`）；沒有題目解說時是空值，只有學習者改了文字才變成 `learner` |
| 題目來源段落     | `SourceChunk`                 | 交給題目編寫器的一段教材文字、頁碼與內容類型                      |
| 題目建議         | `QuestionSuggestion`             | 題目編寫器寫出、尚未儲存的一題                                |
| 已有的題目       | `KnownQuestions`                 | 一份教材已儲存的題目，產生題目時先排除；模型的寫法不同或學習者編修過的也認得 |
| 待檢查的解析題   | `UnavailableQuestionBlock`       | 解析到但沒能補完答案的題目，保留下來讓學習者檢查                |
| 產生結果         | `QuestionGenerationResult`       | 一次產生得到的題目建議與待檢查的解析題                          |
| 找到的題目       | `FoundQuestions`                 | 模型在一次詢問中找到的題目，以及是否已經是全部 |
| 已問完的頁面     | `SearchedPage`、`searched_pages` | 模型已完整回答的考試頁面，再次產生題目時不再詢問；頁面文字、模型或詢問方式改變時失效 |
| 頁面的一部分     | `PagePart` | 頁面太長而分次提問時，一次提問的文字範圍；前後兩部分有相同的文字，每一題只由其中一部分收錄 |
| 作業的頁數       | `PageProgress`、`pages_done`、`pages_total` | 手動產生作業已完成的頁數，與這次要處理的頁數 |
| 產生策略         | `QuestionGenerationStrategy`     | 只用確定性解析，或解析加上語言模型                              |
| 題目編寫器         | `QuestionWriter`     | 把段落寫成題目的介面；`question_writer_for` 依設定的供應者挑選 |
| 推理寫題目       | `ReasoningQuestionWriter`      | 請模型從段落找出完整的選擇題                                    |
| 快速首題         | `FastFirstQuestionWriter`      | 請模型為一題解析到的題目補上答案與解說                          |
| Ollama 題目編寫器  | `OllamaQuestionWriter`           | 經 JSON 對話請 Ollama 補答案與解說、或找出解析不到的題目        |
| 預設題目編寫器 | `PlaceholderQuestionWriter`      | 假供應者用的固定題目，讓 app 與測試不需要模型也能跑             |
| 產生工作         | `QuestionGenerationJob`          | 匯入教材後，為一個段落產生題目的背景工作（每個段落與策略一個）  |
| 背景題目工作排程 | `QuestionJobScheduler`、`QuestionJobWork` | 擷取後安排及執行題目產生工作；工作本身不串流 |
| 教材題目數 | `SourceQuestionCount`、`question_count` | 記錄教材題目數的介面（產生與匯入時也記錄狀態；手寫一題只記錄題目數，狀態、失敗訊息與 `updated_at` 不變），以及 API 的題目數欄位；題目數是該教材所有的題目 |
| 產生工作狀態     | `QuestionGenerationJobStatus`    | 等待、執行中、要求取消、已取消、成功、因模型或供應者跳過、失敗  |
| 手動產生作業     | `ManualQuestionGeneration`        | 學習者要求為整份教材產生題目；同一份教材同時只有一個進行中      |
| 手動產生作業狀態 | `ManualQuestionGenerationStatus`  | 排隊、執行中、要求取消、已取消、成功、失敗                      |
| 手動產生失敗的原因 | `ManualQuestionGenerationFailure` | 模型尚未安裝、模型無法使用、模型沒有在時限內回答、模型的回答無法使用，或其他原因 |
| 產生已取消       | `QuestionJobCanceledError`       | 取消在開始提交前發生；產生的題目不寫入                          |
| 產生不能取消     | `QuestionJobNotCancellableError` | 已經開始提交題目，不能再取消                                    |

## 練習與複習

| 中文         | 程式名稱                  | 意思                                                               |
| ------------ | ------------------------- | ------------------------------------------------------------------ |
| 練習         | `PracticeSession`         | 一次作答；模式有整份、隨機抽題、錯題重練                           |
| 練習狀態     | `PracticeSessionStatus`   | 進行中、完成（每題都答過）、放棄                                   |
| 練習模式     | `PracticeSessionMode`     | 隨機抽題、整份教材（`full_source`）、錯題重練                                       |
| 題目範圍 | Questions from（`PracticeScopeStore`） | `/practice` 開始練習前的選擇：全部題目（All questions，`random_draw`）、一份教材（One source，`full_source`）、今天要複習的錯題（Mistakes due today，`review_retry`，與「開始複習」相同） |
| 答案卡 | Answer sheet（`AnswerSheetColumn`） | 練習時下緣的一排題號，每題一欄、每個選項一格：選了是灰色，評分後是綠色或紅色 |
| 錯題頁 | Mistakes（`MistakesPage`） | `/mistakes`，今天要複習幾題、依教材與頁碼排列的全部錯題，以及所選的一題 |
| 開始複習 | Start review | 在錯題頁開始只有今天到期的錯題的練習（`review_retry`） |
| 刪去一個錯誤選項 | Remove one wrong choice（`removableChoice`） | 錯題重練時，作答前刪去一個選項：不會是正確答案，也不會是上次選錯的；每題一次，刪去後這次答對不計入複習日。作答前只記在這台電腦（`RemovedChoicesService`） |
| 再練同一篇文章的一題、再練同一頁的一題、再練這段錄音的一題 | Another question on this passage、One more from the same page、One more from this part of the recording | 把同一篇文章的另一題，或引用同一頁（錄音是同一段時間）的另一題加進這次的錯題重練，排在剛作答的題目之後 |
| 上次選錯的答案 | Last wrong answer（`last_miss_answer`） | 最近一次答錯時選的答案；複習答對後和正確答案並排 |
| 複習日 | `ReviewDay` | 一題錯題要答對的三天之一：已答對、下次或之後；只有下次的日期是已知的 |
| 更正標準答案 | Correct the answer key（`AnswerKeyCorrectionStore`） | 學習者替題目選另一個正確答案，不是改自己的作答；詞典或模型寫的題目解說一併移除，學習者自己寫的保留，並重評每次作答 |
| 練習題目     | `PracticeQuestion`        | 練習問的一題：開始時的快照，之後改題目不影響已開始的練習           |
| 選題         | `QuestionSelection`       | 新練習問哪些題、題數，以及隨機抽題的種子                           |
| 同一篇的題目接續 | `passages_together`   | 一次練習選到同一篇文章的多題時，依教材順序接連出現；選到哪些題不變 |
| 空格         | Blank（`askedBlank`）     | 克漏字題沒有自己的題幹，只存題號；畫面以「空格 41」稱呼它          |
| 空格沒有讀到 | `blanks_not_read` | 句子重組題的一列空格沒有辨識出來，看不出「★」是第幾格。只表示空格；畫面請學習者對照原始檔。和克漏字題的「空格」不同，那一種只有題號 |
| 文章沒有讀到 | `QuestionPassage`（`text` 是空值） | 題目沒有文章，但題組指示要求看文章作答，或教材頁面顯示它依據一段文字（`about_a_text`）；畫面請學習者對照原始檔。單句的文法題也是題組題目，但本來就沒有文章，不算 |
| 作答         | `PracticeAttempt`         | 對一題的一次作答與對錯，以及作答前是否刪去過選項、當天是否先看過答案 |
| 刪去選項     | `choice_removed`          | 作答前刪去一個錯誤選項；刪去過選項的答對不計入複習。間隔複習之前的作答沒有這項紀錄，是空值 |
| 作答前的幫助 | `HelpBeforeAnswer`        | 作答前刪去過選項，或當天先看過答案；有其中一項時答對不計入複習，寫進那次作答 |
| 看答案       | `AnswerLook`、`answer_shown` | 學習者按「直接看答案」（Show the answer，`AnswerLookStore`），在作答前看了錯題的正確答案；當天答對不計入複習，隔天才到期。每題只留最近一次看答案的時間，作答則記下當天是否先看過；有這項紀錄之前的作答是空值 |
| 作答紀錄     | `AnsweredQuestion`        | 一次作答與當時問的題目；專案的作答紀錄由新到舊排列                 |
| 錯題         | `WrongAnswer`             | 答錯過、間隔複習還沒完成的題目；所選答案是最近一次答錯時選的       |
| 間隔複習     | `SpacedReview`       | 一題錯題複習到哪裡：答錯次數、已答對的天數，以及下次複習日；答錯後隔 1 天、再隔 3 天、再隔 7 天各答對一次就訂正，中途答錯則重新開始 |
| 作答對複習的影響 | `ReviewedAnswer`    | 一次作答對該題的間隔複習做了什麼：影響、已答對的天數、下次複習日，以及到這次為止最近一次答錯。由作答紀錄算出，不另外儲存 |
| 複習影響     | `ReviewEffect`            | 成為錯題（`new_mistake`）、重新開始（`started_over`）、計入（`counted`）、訂正（`cleared`）、還沒到期而不計入（`not_due`）、刪去過選項而不計入（`choice_removed`）、當天答案已經顯示過而不計入（`answer_seen`） |
| 下次複習日   | `next_review_on`          | 從這一天起答對才計入；到期或已過期的題目今天就該複習（`is_due`）。到期當天看過答案的題目，改為隔天 |
| 學習者的日曆 | `LearnerCalendar`         | 今天是哪一天、一個時間落在哪一天，依這台電腦的時區；複習的間隔以日曆日計算 |
| 同段的另一題 | `same_passage_question`、`OneMoreQuestion` | 與錯題同一篇文章的另一題（`has_same_passage`）；沒有時是同教材同頁（錄音為同一時間區間）的另一題。沒答過的優先，其次是最久沒答的；沒有也是正常結果 |
| 練習規則違反 | `PracticeRuleViolation`   | 作答或開始練習違反規則，例如選項不在題目裡                         |
| 練習狀態衝突 | `PracticeSessionConflict` | 練習的狀態不允許這個要求，例如已放棄的練習不能再作答               |
| AI 解說      | explanation               | 學習者要求時，由 LLM 依題目與題目解說說明錯題的文字；題目解說來自詞典或學習者時才有，目前只在中文介面提供 |
| 解說被拒     | `ExplanationRefused`      | 題目解說由模型撰寫（`rationale_written_by_model`）或不存在（`rationale_missing`），因此不請 AI 解說 |

## AI 供應

| 中文               | 程式名稱                                   | 意思                                                           |
| ------------------ | ------------------------------------------ | -------------------------------------------------------------- |
| 供應者             | `LLMProvider`                              | 使用者設定的語言模型：哪個供應者、哪個模型、目前能不能用       |
| 供應者健康狀態     | `ProviderHealth`                           | 供應者與模型是否可用、為什麼不能用、用哪個設定檔與執行模式；Ollama 時包含實際載入的裝置 |
| 供應者能力         | `provider_capability`                      | 供應者除了回報健康之外能做的事；延遲建立的供應者在查詢時才建立 |
| JSON 對話          | `JsonChatProvider`、`JsonChat`             | 以 JSON 模式和設定的模型對話；一個工作階段內模型只檢查一次     |
| 結構化 JSON        | `StructuredJsonGenerationProvider`         | 依 JSON schema 產生一個候選結果，原樣回傳不修正                |
| 模型下載           | `ModelDownloadProvider`                    | 使用者確認後下載設定的模型                                     |
| 模型上線檢查       | `ModelOnboardingProvider`                  | 下載前檢查執行環境、下載後確認模型能回應                       |
| 產生歸屬           | `GenerationAttributionProvider`            | 最近一次成功的產生實際用了哪個供應者與模型                     |
| 釋放資源           | `ResourceReleasingProvider`                | 背景產生工作結束後讓模型卸載                                   |
| 背景產生參數           | `BackgroundGenerationOptionsProvider`       | 背景產生時供應者自己的呼叫參數，例如用完就卸載模型             |
| 產生時才啟動       | `StartsOnGenerationProvider`               | 產生時才啟動還沒執行的供應者執行環境                           |
| 需要安裝的執行環境 | `LLMInstallationProvider`              | 供應者需要在本機安裝的執行環境（Ollama）                       |
| 延遲建立的供應者   | `LazyLLMProvider`                          | 第一次用到時才依設定建立的供應者                               |
| 供應者偏好         | `LLMProviderPreference`                    | 使用者設定的偏好：自動、Ollama 或假供應者                      |
| 供應者選擇         | `LLMProviderSelection`、`select_provider`  | 偏好選中的供應者、實際使用的供應者，以及它需要安裝什麼         |
| 執行模式           | `LLMExecutionMode`                         | 模型用加速器（自動）或只用 CPU                                 |
| 模型設定檔         | `OllamaModelProfile`                       | 一個 Ollama 模型與它的參數、需要的記憶體與磁碟空間             |
| 設定檔選擇         | `OllamaProfileSelection`                   | 為這台機器選中的設定檔、備用設定檔與原因                       |
| 機器盤點           | `MachineInventory`、`MachineInventoryRead` | CPU、記憶體、儲存空間與加速器；用來選設定檔與執行模式          |
| 裝置政策           | `OllamaDevicePolicy`                       | 依機器盤點決定的 Ollama 執行裝置目標、後端與環境變數           |
| 伺服器協調者       | `OllamaServerCoordinator`                 | 管理 Cert Prep 啟動與擁有的 Ollama 伺服器生命週期、環境與重啟 |
| 裝置執行狀態       | `DeviceExecution`                          | 模型載入時日誌解析驗證出的實際裝置、後端、層數與驗證狀態       |
| Ollama 伺服器歸屬  | `OllamaServerOwnership`                    | 健康檢查看到誰在跑 Ollama：owned、external、not_running        |
| 裝置目標           | `DeviceTarget`                             | 政策要求的執行目標：dedicated_gpu、integrated_gpu、cpu、unmanaged |
| 裝置後端           | `DeviceBackend`                            | cuda、rocm、vulkan、cpu；日誌裡的 CUDA0 等標籤會正規化成這四個 |
| 裝置驗證           | `DeviceVerification`                       | pending、verified、mismatch、unknown、not_observable           |
| 要求的裝置         | `RequestedDevice`                          | 健康檢查回報的目標、後端與顯示卡名稱                           |
| 觀察到的裝置       | `ObservedDevice`                           | 伺服器日誌裡的後端、顯示卡名稱與卸載層數                       |
| Ollama 裝置狀態    | `OllamaDeviceStatus`                       | 一次 Ollama 健康檢查的伺服器歸屬、要求、驗證、觀察與矯正重啟次數 |
| 裝置偏好           | `DevicePreference`                         | 存下來的 Ollama 裝置選擇；沒有資料列就是自動                   |
| 裝置偏好模式       | `DevicePreferenceMode`                     | auto、cpu、adapter                                             |
| 裝置偏好狀態       | `DevicePreferenceStatus`                   | active、pending、external_server、adapter_missing、not_applicable |
| 裝置偏好被拒       | `DevicePreferenceRejected`                 | 這台機器不能儲存這個選擇，例如顯示卡不在可選清單裡             |

## 語言模型佈建（LLM Provisioning）

| 中文             | 程式名稱                      | 意思                                                           |
| ---------------- | ----------------------------- | -------------------------------------------------------------- |
| 語言模型安裝     | `LLMInstallationJob`      | 安裝或檢查 Ollama 執行環境與語言模型等本機元件的背景工作 |
| 語言模型安裝目標 | `LLMInstallationTarget`   | 安裝工作的需求種類、供應者名稱與模型                           |
| 語言模型安裝階段 | `LLMInstallationPhase`    | 安裝工作的技術階段，例如排隊、執行中、提交中等                 |
| 語言模型安裝進度 | `LLMInstallationProgress` | 安裝工作的進度更新：說明、完成度、總量、階段與是否可取消       |
| 語言模型安裝快照 | `LLMInstallationSnapshot` | 語言模型安裝工作對外的序列化檢視                               |
| 語言模型安裝已取消 | `LLMInstallationCanceledError` | 安裝工作已取消而拒絕狀態轉換的錯誤                             |
| 語言模型需求種類 | `LLMRequirementKind`      | 可安裝的本機相依類別，例如 Ollama 執行環境或模型               |
| 語言模型安裝狀態 | `LLMInstallationStatus`   | 語言模型安裝工作的生命週期狀態                                 |
