# 練習與複習（Practice and Review）

程式：`apps/cert-prep-backend/src/cert_prep_backend/practice`。

## 負責與不負責

負責：用可練習的題目開始練習（隨機抽題、整份教材、錯題重練），記錄每一次作答與對錯，判斷練習何時完成，整理錯題，依間隔複習決定錯題何時訂正，並在題目解說可靠時請 AI 解說錯題。

不負責：題目怎麼產生（題目編寫）、教材與頁碼（教材來源）、用哪個 LLM 解說（AI 供應）。練習只讀它們的結果。

## 用語

| 中文     | 程式名稱             | 意思                                                     |
| -------- | -------------------- | -------------------------------------------------------- |
| 練習     | `PracticeSession`    | 一次作答；模式有整份、隨機抽題、錯題重練                 |
| 練習題目 | `PracticeQuestion`   | 練習問的一題：開始時的快照，包括它的文章；之後改題目不影響已開始的練習 |
| 選題     | `QuestionSelection`  | 新練習問哪些題、題數，以及隨機抽題的種子                 |
| 同一篇的題目接續 | `passages_together` | 選出的題目中，同一篇文章的題目依教材順序接連出現 |
| 作答     | `PracticeAttempt`    | 對一題的一次作答與對錯，以及作答前是否刪去過選項、當天是否先看過答案 |
| 作答前的幫助 | `HelpBeforeAnswer` | 作答前是否刪去過選項、當天是否先看過答案             |
| 看答案   | `AnswerLook`         | 學習者沒有作答就看了錯題的答案；每題只留最近一次         |
| 作答紀錄 | `AnsweredQuestion`   | 一次作答與當時問的題目                                   |
| 錯題     | `WrongAnswer`        | 答錯過、間隔複習還沒完成的題目                           |
| 間隔複習 | `SpacedReview`  | 一題錯題的答錯次數、已答對的天數與下次複習日             |
| 作答對複習的影響 | `ReviewedAnswer` | 一次作答是否計入複習、為什麼，以及下次複習日 |

完整對照見 [glossary](glossary.md)；API 的列舉值對應到[概念集](../../packages/cert-prep-contracts/vocabulary/cert-prep-vocabulary-v1.json)。

## 聚合與不變條件

```mermaid
classDiagram
  class PracticeSession {
    id
    project_id
    question_ids
    status: PracticeSessionStatus
    mode: PracticeSessionMode
    questions: PracticeQuestion[]
    start(selection, candidates, now)$
    answer(question, selected_answer, now) PracticeAttempt
    complete_if_all_answered(answered_question_ids, now)
    abandon(now)
  }
  class PracticeQuestion {
    question
    choices
    correct_answer
    is_playable()
  }
  class PracticeAttempt {
    question_id
    selected_answer
    is_correct
    choice_removed
    answer_shown
  }
  class SpacedReview {
    miss_count
    days_done
    due_on
    answer_shown_on
    is_due(day)
    review_after(attempts, day_of)$
  }
  class ReviewedAnswer {
    effect: ReviewEffect
    days_done
    next_day
    last_miss: PracticeAttempt
    reviewed_answers(attempts, day_of)$
  }
  PracticeSession *-- PracticeQuestion : 題目快照
  PracticeSession ..> PracticeAttempt : 作答
  SpacedReview ..> PracticeAttempt : 由作答紀錄算出
  ReviewedAnswer ..> PracticeAttempt : 由作答紀錄算出
```

- 只有可練習的題目能進入新練習：題目與至少兩個選項不是空白、正確答案在選項裡，並有頁碼或原文摘錄（`PracticeQuestion.is_playable`）；題目解說可以沒有，畫面上就不顯示。句子重組題沒有模型推論的答案（教材上印出的除外），所以要等學習者填入答案才能練習。練習與錯題的畫面只在空格沒有讀到時說明這一點，並附上出處。錯題重練直接用錯題本身，不再檢查。
- 開始時決定題目並保存快照（`select_questions`）：隨機抽題預設 10 題，用保存的種子抽；整份教材（`full_source`）依教材順序；錯題重練依錯題順序。一個專案同時只能有一個進行中的練習。
- 選出的題目中，同一份教材、同一篇文章的題目接連出現，依教材順序排列，位置是其中最先選到的那一題（`passages_together`）。三種模式都一樣。抽到哪些題仍是隨機的，題數不變；同一個種子仍得到同一份練習。已不在教材裡的錯題排在同一篇的其他題之後。
- 題目的出處是頁碼，或錄音題目的時間區間（`citation_start_ms`、`citation_end_ms`）；快照與錯題都保留時間區間，畫面以教材證據預覽的格式（`3:12 – 3:40`）顯示，兩者皆無時仍顯示 `Page n/a`。
- 作答的題目必須屬於這次練習，選的答案必須是題目的選項；已放棄的練習不能再作答，已完成的仍可作答。
- 每一題都有作答後，進行中的練習變成完成；已完成的練習不能放棄，已放棄的再放棄維持原樣。
- 答錯的題目成為錯題，隔 1 天、再隔 3 天、再隔 7 天各答對一次才訂正（`review_after`）。間隔從上一次計入的作答算起；答錯就重新開始；還沒到期的答對與刪去過選項的答對都不計入。
- 顯示過答案的那一天不計入：學習者看了答案（`show_correct_answer`），或刪去過選項而不計入的答對在評分時顯示了答案。原本到期的題目改為隔天到期；還沒到期的題目維持原來的日期。電腦時鐘曾經調快的題目也是隔天到期。
- 幾個原因同時成立時只說一個：已到期的題目先說看過答案（`answer_seen`），再說刪去過選項（`choice_removed`），因為看過答案後，當天怎麼答都不計入；還沒到期的題目先說刪去過選項，再說還沒到期（`not_due`），不說看過答案，因為看答案沒有讓它少算。
- 複習進度每次都由作答紀錄算出，不另外儲存；只多記錄每次作答前是否刪去過選項（`choice_removed`）、當天是否先看過答案（`answer_shown`），以及每題最近一次看答案的時間（`practice_answer_looks`，隨題目與專案一起刪除）。因為作答自己記下是否先看過，之後再看答案不會改變它的結果；沒有 `answer_shown` 的舊作答照當時的規則計入。間隔複習之前的作答沒有 `choice_removed`：那時答對一次就訂正，已訂正的題目因此保持已訂正。
- 每次作答都帶著它對複習的影響（`reviewed_answers`，API 的 `PracticeAttemptRead.review`）：當天的結果，之後的作答不會改變它；重評答案後才會重算。答對一題不是錯題的題目沒有影響，是空值。畫面只轉述它，不自行計算。
- 「天」是學習者的日曆日（`LearnerCalendar`）。作答時間以 UTC 儲存，讀取時換算成這台電腦的時區；服務在學習者自己的電腦上執行，所以就是學習者的時區。換了時區，所有作答都用新的時區重算；Windows 在程式啟動時決定時區，所以下次啟動 App 時生效。例外是 `answer_shown`：看答案與作答是否在同一天，在作答時就決定，換時區後不再重算。
- 作答依寫入順序排列，不依時間：電腦時鐘可能曾經調快。上一次計入的日期晚於今天時，這題視為到期。
- 同段的另一題（`same_passage_question`）優先選與錯題同一篇文章的題目，也可以在另一頁；沒有時選同教材同頁的，錄音則是同一時間區間。回答會說明是哪一種（`has_same_passage`），畫面依此稱它「同一篇文章」或「同一頁」的一題；只有空白的文章不算文章。加入正在進行的練習時排在那一題之後。已完成的練習加題後恢復進行中，全部答過後再次完成。

```mermaid
stateDiagram-v2
  [*] --> active : start_practice
  active --> completed : 每題都有作答
  active --> abandoned : abandon_practice
  completed --> completed : 仍可作答
  completed --> active : 加入同段的另一題
  abandoned --> abandoned : 再放棄維持原樣
```

## 用例

| 用例       | 程式名稱               | 說明                                                         |
| ---------- | ---------------------- | ------------------------------------------------------------ |
| 開始練習   | `start_practice`       | 依模式選題、保存題目快照；錯題重練沒有指定題目時只取今天到期的；已有進行中的練習時衝突             |
| 列出進行中 | `list_active_practice` | 專案進行中的練習（最多一個）                                 |
| 查看練習   | `view_practice`        | 練習、題目快照與作答                                         |
| 放棄練習   | `abandon_practice`     | 進行中的練習改為放棄；已完成的不能放棄                       |
| 作答       | `answer_question`      | 評分並記錄作答，每題都答過時完成練習                         |
| 重評作答   | `regrade_question`     | 用題目目前的答案重評這個專案裡該題的每一次作答               |
| 列出錯題   | `list_wrong_answers`   | 目前的錯題，由新到舊                                         |
| 看答案     | `show_correct_answer`  | 記下學習者看了一題錯題的答案，回傳看過之後的錯題；可以重複，不是目前的錯題時是 404 |
| 找同段的另一題 | `find_same_passage_question` | 練習中某一題的同段另一題；沒有也是正常結果 |
| 加入同段的另一題 | `add_same_passage_question` | 把它排在那一題之後；沒有時練習不變，已有其他進行中的練習時衝突 |
| 請求解說   | `request_explanation`  | 依題目與題目解說，用 LLM 解說一次答錯的作答；題目解說來自模型或不存在時拒絕，LLM 無法使用時回報錯誤 |

## 主要流程

```mermaid
sequenceDiagram
  participant API as practice.api
  participant UC as practice.application
  participant Repo as SqlitePracticeRepository
  API->>UC: answer_question(session_id, question_id, answer, now)
  UC->>Repo: writing()（BEGIN IMMEDIATE）
  UC->>Repo: session(...)
  UC->>Repo: question_for_answer(session, question_id)
  UC->>UC: session.answer(...) → PracticeAttempt
  UC->>Repo: add_attempt(attempt)
  UC->>Repo: answered_question_ids(session)
  UC->>UC: session.complete_if_all_answered(...)
  UC->>Repo: save_status(completed)（每題都答過時）
  UC->>Repo: attempts_for_question(question_id)
  UC->>UC: reviewed_answers(...) → ReviewedAnswer
  UC-->>API: GradedAnswer（作答與它對複習的影響）
```

`create_app` 建立 `SqlitePracticeStore` 放在 `app.state.practice_store`，並接上 `bind_practice_reads` 與 `practice_sources`；router 只依 `PracticeStore` 這個 port 呼叫用例。寫入的用例在同一個 `BEGIN IMMEDIATE` 交易裡讀、判斷、寫，兩個請求同時開始練習時只有一個成功。這個交易裡對專案與題目的讀取用同一條連線。確認教材（`require_source`）在寫入交易之前，用自己的連線。

## 與其他上下文的關係

- 學習專案：練習屬於一個專案；專案不存在時是 404。練習經 port `StudyProjects` 呼叫 `project_exists`，讀的是練習這次交易的連線。
- 題目編寫：練習經 port `PracticeQuestions` 讀教材或專案的題目（`source_questions`、`find_question`、`questions_for`），同一條連線。
- 教材來源：整份教材模式經 `view_source` 確認教材屬於這個專案。
- AI 供應：解說錯題用 LLM provider，型別是 AI 供應的 `LLMProvider` port；router 從 `create_app` 放在 `app.state.llm_provider` 的實作取得。

其他上下文只能經 `practice.application` 與 `practice.domain` 使用練習（import-linter「Other contexts reach Practice and Review only through its application and domain」）。

## 規則與資料來源

- 資料表：`practice_sessions`、`practice_session_questions`（題目快照）、`practice_attempts`、`practice_answer_looks` 屬練習與複習；migration 在 `platform/database.py`。專案、題目與教材由所屬上下文的用例讀取，練習的 infrastructure 不查那些資料表。
- 只有題目解說來自詞典或學習者時才請 AI 解說；提示與量測時相同（`.agents/RESEARCH/mistake-analysis-local-model-2026-12-28.md`），引用的詞句由程式核對，不在題目裡就不回傳。
- HTTP：`/projects/{project_id}/practice-sessions`、`/projects/{project_id}/practice-sessions/{session_id}/questions/{question_id}/same-passage`（GET 查詢、POST 加入）、`/projects/{project_id}/wrong-answers`、`POST /projects/{project_id}/wrong-answers/{attempt_id}/show-correct-answer`、`POST /projects/{project_id}/practice-questions/{question_id}/regrade`（DTO 在 `practice/api/schemas.py`，教材引用欄位為 `source_id`）。
- API 的 `PracticeSessionStatus`、`PracticeSessionMode` 列舉值對應到概念集的 `practice.session-status.*`、`practice.session-mode.*`。

## 前端

程式：`apps/cert-prep/src/app/practice`（C7 第五部分）。每層是一個 Sheriff 模組，其他模組只經該層的 `index.ts` 使用；只建立有內容的層。

| 層        | 公開 API（`index.ts`）                                                                                                                                                      | 負責                                                                                                                               |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `domain`  | 全部型別與常數（`export *`） | 練習模式與題數上限、建立練習的 payload、畫面上的題目、答案卡（`answerSheet`）、依教材與頁碼排列的錯題（`mistakesBySource`）、複習日（`reviewDays`、`calendarDayLabel`）、可以刪去的選項（`removableChoice`）、沒有重複整個題目的教材原文（`quoteBeyondQuestion`）、複習影響（`ReviewEffect`）、AI 能不能解說（`aiCanExplain`）、解說與答案更正狀態、題目的文章或文章沒有讀到（`questionPassage`）、文章的段落（`passageParagraphs`）、只有題號的題目問的是哪個空格（`askedBlank`）、教材標籤與初始狀態 |
| `data`    | `PracticeStore`、`RunningPracticeStore`、`ReviewStore`、`PracticeScopeStore`、`UnfinishedPracticeStore`、`WrongAnswersStore`、`AnswerLookStore`、`WrongAnswerExplanationStore`、`AnswerKeyCorrectionStore`、`ReviewRetryNavigationService`、`ReviewDisplayService`、`QuestionPassageService`、`UnreadBlanksService` | 開始、繼續練習與送出答案（`PracticeStore`）；畫面上的題目、評分與結果（`RunningPracticeStore`）；錯題重練才有的刪去選項與同段的另一題（`ReviewStore`，刪去的選項由 `RemovedChoicesService` 記在這台電腦）；題目範圍與題數（`PracticeScopeStore`）；沒做完的練習停在哪一題與放棄（`UnfinishedPracticeStore`）；錯題與今天到期的錯題，換日後再看視窗時重新讀取（`WrongAnswersStore`）、告訴服務學習者看了答案，服務記下後才顯示（`AnswerLookStore`）、AI 解說（`WrongAnswerExplanationStore`）、更正答案（`AnswerKeyCorrectionStore`）；複習導覽與顯示標籤；題目的文章（`QuestionPassageService`：快照裡的文章，沒有時依題目目前的題組判斷是否沒有讀到）；題目的空格是否沒有讀到（`UnreadBlanksService`，依目前的題目） |
| `ui`      | `ChoiceListComponent`、`AnswerExplanationComponent`、`AnswerComparisonComponent`、`SourceQuoteComponent`、`RationaleComponent`、`AnswerSheetComponent`、`MistakeListComponent`、`PassageComponent`、`ReviewDaysComponent`、`PracticeKeysDirective`、`ScrollStopDirective` | 練習與錯題共用的展示元件，只有輸入與輸出，不注入 store：選項、解說、上次選的答案與正確答案並排、教材出處、答案卡、錯題清單、文章、複習日、鍵盤（題目自行捲動時可用 Tab 到達） |
| `feature` | `PracticePage`、`MistakesPage` | 兩個路由頁面與它們的容器 |

練習只經上游的公開 API 使用題目編寫（`authoring/data` 的 題目 store、`authoring/domain` 的 `displayChoice`）、教材來源（`source-library/data` 的 `SourceLibraryStore`，目前仍以別名 `SourceImportStore` 引用）、學習專案（`projects/data` 的 `ProjectStore`）及 `core` 的 API、作業狀態、型別與展示元件。沒有反向呼叫，也沒有新增架構例外。

殼層的 `loadComponent` 改經 `practice/feature` 公開 API；頁面路由為 `/practice`（選擇題目範圍，練習時在同一頁一次一題）與 `/mistakes`（錯題：今天到期的、全部的，以及所選的一題）。執行環境健康（`RuntimeHealthViewModel*`）與「管理執行環境」屬於 `runtime` 上下文（見[語言模型佈建](llm_provisioning.md)）；`api`、`utils`、`testing` 不搬移。
