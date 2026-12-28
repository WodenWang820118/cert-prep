-- A database of version 37, written by commit a4b68051; see tests/integration/test_spaced_review_migration.py.
BEGIN TRANSACTION;
CREATE TABLE app_metadata (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
INSERT INTO "app_metadata" VALUES('schema_name','cert-prep-backend','2026-12-28 13:00:06');
CREATE TABLE "capture_review_sessions" (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
            operation_id TEXT NOT NULL REFERENCES source_operations(id) ON DELETE CASCADE,
            runtime_capture_id TEXT,
            status TEXT NOT NULL,
            review_revision INTEGER NOT NULL DEFAULT 0,
            expires_at TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            confirm_request_id TEXT,
            confirm_review_digest TEXT,
            last_event_sequence INTEGER NOT NULL DEFAULT 0 CHECK(last_event_sequence >= 0),
            runtime_ingestion_id TEXT,
            UNIQUE(project_id, source_id),
            UNIQUE(operation_id)
        );
CREATE TABLE llm_installation_jobs (
            id TEXT PRIMARY KEY,
            kind TEXT NOT NULL,
            provider TEXT NOT NULL,
            model TEXT NOT NULL,
            status TEXT NOT NULL,
            phase TEXT NOT NULL,
            cancellable INTEGER NOT NULL,
            detail TEXT NOT NULL,
            completed INTEGER,
            total INTEGER,
            error TEXT,
            commit_started_at TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
CREATE TABLE "manual_question_generations" (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
            limit_count INTEGER NOT NULL,
            strategy TEXT NOT NULL,
            status TEXT NOT NULL,
            phase TEXT NOT NULL,
            cancellable INTEGER NOT NULL,
            provider TEXT NOT NULL,
            model TEXT NOT NULL,
            effective_provider TEXT,
            effective_model TEXT,
            fallback_reason TEXT,
            generated_count INTEGER NOT NULL DEFAULT 0,
            unavailable_blocks_json TEXT NOT NULL DEFAULT '[]',
            error TEXT,
            commit_started_at TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
CREATE TABLE ollama_device_preference (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            mode TEXT NOT NULL CHECK (mode IN ('auto', 'cpu', 'adapter')),
            adapter_key TEXT,
            adapter_name TEXT,
            pci_vendor_id TEXT,
            pci_device_id TEXT,
            updated_at TEXT NOT NULL
        );
CREATE TABLE "practice_attempts" (
            id TEXT PRIMARY KEY,
            session_id TEXT NOT NULL REFERENCES practice_sessions(id) ON DELETE CASCADE,
            project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
            selected_answer TEXT NOT NULL,
            is_correct INTEGER NOT NULL,
            created_at TEXT NOT NULL
        );
INSERT INTO "practice_attempts" VALUES('fafa768f-214d-4ba8-b601-379c9e2831bc','8e6bdb42-492a-42f4-9800-5284cba7b6ff','95388d29-338f-43ac-aa04-24c8c49d5962','3ac12a7b-31d0-46c0-896b-0244c1cf82a9','1 ぜっこう',0,'2026-12-01T01:01:00+00:00');
INSERT INTO "practice_attempts" VALUES('ceb74f4b-bc90-49fd-928a-def52de68452','8e6bdb42-492a-42f4-9800-5284cba7b6ff','95388d29-338f-43ac-aa04-24c8c49d5962','3ac12a7b-31d0-46c0-896b-0244c1cf82a9','2 ぜっきょう',1,'2026-12-01T01:02:00+00:00');
INSERT INTO "practice_attempts" VALUES('f3df20b0-ee10-4a6f-9633-041b9ff4a4a4','8e6bdb42-492a-42f4-9800-5284cba7b6ff','95388d29-338f-43ac-aa04-24c8c49d5962','0cac44ed-22d3-4984-afec-18ddc9c544bb','2 いちひき',0,'2026-12-01T01:03:00+00:00');
INSERT INTO "practice_attempts" VALUES('93dd9cc7-89b3-453d-8929-9e9d6dfaa546','8e6bdb42-492a-42f4-9800-5284cba7b6ff','95388d29-338f-43ac-aa04-24c8c49d5962','0cac44ed-22d3-4984-afec-18ddc9c544bb','1 いっぴき',1,'2026-12-01T01:04:00+00:00');
INSERT INTO "practice_attempts" VALUES('d980077d-0189-469f-80a9-2b3dcc02d7cf','8e6bdb42-492a-42f4-9800-5284cba7b6ff','95388d29-338f-43ac-aa04-24c8c49d5962','0cac44ed-22d3-4984-afec-18ddc9c544bb','2 いちひき',0,'2026-12-01T01:05:00+00:00');
INSERT INTO "practice_attempts" VALUES('1925a6f5-c41c-4fcd-a8ff-3de7bd7bc2ee','8e6bdb42-492a-42f4-9800-5284cba7b6ff','95388d29-338f-43ac-aa04-24c8c49d5962','55662826-3373-45dd-b9a4-e29eb3f5efd4','1 さんびゃく',0,'2026-12-01T01:06:00+00:00');
INSERT INTO "practice_attempts" VALUES('4ca64360-b6f5-443f-a86c-a4ed931b686f','8e6bdb42-492a-42f4-9800-5284cba7b6ff','95388d29-338f-43ac-aa04-24c8c49d5962','239f320e-620e-4505-9231-a90a23e1a6ef','Drop it',0,'2026-12-01T01:07:00+00:00');
INSERT INTO "practice_attempts" VALUES('56aa5e1d-d443-49e2-9608-05d293e76e0e','8e6bdb42-492a-42f4-9800-5284cba7b6ff','95388d29-338f-43ac-aa04-24c8c49d5962','32c7bfce-3aa0-499f-a0e8-698d1b1ca39b','1 ながらも',1,'2026-12-01T01:08:00+00:00');
INSERT INTO "practice_attempts" VALUES('cc14e3c4-cf16-48bd-9310-f0d4b8078028','8e6bdb42-492a-42f4-9800-5284cba7b6ff','95388d29-338f-43ac-aa04-24c8c49d5962','35d8f61b-0327-45ef-ba41-f2b84f4a9ac3','Keep it',1,'2027-06-01T01:00:00+00:00');
INSERT INTO "practice_attempts" VALUES('892241f5-1f92-459c-b9ad-ca90ede21900','8e6bdb42-492a-42f4-9800-5284cba7b6ff','95388d29-338f-43ac-aa04-24c8c49d5962','35d8f61b-0327-45ef-ba41-f2b84f4a9ac3','Drop it',0,'2026-12-01T01:09:00+00:00');
INSERT INTO "practice_attempts" VALUES('9fabec5c-e2fd-4e71-a100-065e9ddd4975','900bda7a-4dff-4cb7-a5de-a1d3256d7c34','95388d29-338f-43ac-aa04-24c8c49d5962','239f320e-620e-4505-9231-a90a23e1a6ef','Keep it',1,'2026-12-03T01:00:00+00:00');
INSERT INTO "practice_attempts" VALUES('2f8ff521-9c2b-4ea6-866d-aaa54d5777b0','900bda7a-4dff-4cb7-a5de-a1d3256d7c34','95388d29-338f-43ac-aa04-24c8c49d5962','2a72c838-3aa7-4fc5-ba70-fc28576b30c4','1 あめ',0,'2026-12-03T01:01:00+00:00');
CREATE TABLE "practice_session_questions" (
            session_id TEXT NOT NULL REFERENCES practice_sessions(id) ON DELETE CASCADE,
            project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            question_id TEXT NOT NULL,
            question_order INTEGER NOT NULL,
            question TEXT NOT NULL,
            choices_json TEXT NOT NULL,
            correct_answer TEXT,
            rationale TEXT,
            citation_page INTEGER,
            source_excerpt TEXT,
            created_at TEXT NOT NULL,
            source_id TEXT, citation_start_ms INTEGER, citation_end_ms INTEGER,
            PRIMARY KEY (session_id, question_id)
        );
INSERT INTO "practice_session_questions" VALUES('8e6bdb42-492a-42f4-9800-5284cba7b6ff','95388d29-338f-43ac-aa04-24c8c49d5962','2a72c838-3aa7-4fc5-ba70-fc28576b30c4',0,'「雨」と逆の意味になる語はどれか。','["1 \u3042\u3081", "2 \u306f\u308c", "3 \u304f\u3082\u308a", "4 \u3086\u304d"]','2 はれ','「雨」的相反是「晴れ」。',1,'1 「雨」と逆の意味になる語はどれか。
1 あめ 2 はれ 3 くもり 4 ゆき','2026-12-01T01:00:00+00:00','66f532da-292a-470d-9363-27d1906915a1',NULL,NULL);
INSERT INTO "practice_session_questions" VALUES('8e6bdb42-492a-42f4-9800-5284cba7b6ff','95388d29-338f-43ac-aa04-24c8c49d5962','239f320e-620e-4505-9231-a90a23e1a6ef',1,'Written by the learner?','["Keep it", "Drop it"]','Keep it','The learner''s own words.',1,'Reference page.','2026-12-01T01:00:00+00:00','66f3d893-a8a5-4978-97c8-ca54dd3fcecc',NULL,NULL);
INSERT INTO "practice_session_questions" VALUES('8e6bdb42-492a-42f4-9800-5284cba7b6ff','95388d29-338f-43ac-aa04-24c8c49d5962','32c7bfce-3aa0-499f-a0e8-698d1b1ca39b',2,'彼は忙しい（　）、毎日勉強を続けている。','["1 \u306a\u304c\u3089\u3082", "2 \u3070\u304b\u308a\u306b", "3 \u304b\u3089\u306b\u306f", "4 \u3060\u3051\u3042\u3063\u3066"]','1 ながらも','Selected from the extracted JLPT source.',1,'彼は忙しい（　）、毎日勉強を続けている。','2026-12-01T01:00:00+00:00','66f3d893-a8a5-4978-97c8-ca54dd3fcecc',NULL,NULL);
INSERT INTO "practice_session_questions" VALUES('8e6bdb42-492a-42f4-9800-5284cba7b6ff','95388d29-338f-43ac-aa04-24c8c49d5962','0cac44ed-22d3-4984-afec-18ddc9c544bb',3,'庭に一匹の猫が来た。','["1 \u3044\u3063\u3074\u304d", "2 \u3044\u3061\u3072\u304d", "3 \u3044\u3063\u3072\u304d", "4 \u3044\u3061\u3073\u304d"]','1 いっぴき','Qwen inferred the answer from the visible stem and choices.',1,'1 庭に一匹の猫が来た。
1 いっぴき 2 いちひき 3 いっひき 4 いちびき','2026-12-01T01:00:00+00:00','d827463c-8a74-44bf-ac86-550078a3182d',NULL,NULL);
INSERT INTO "practice_session_questions" VALUES('8e6bdb42-492a-42f4-9800-5284cba7b6ff','95388d29-338f-43ac-aa04-24c8c49d5962','35d8f61b-0327-45ef-ba41-f2b84f4a9ac3',4,'Answered while the clock was ahead?','["Keep it", "Drop it"]','Keep it','Written, too.',1,'Reference page.','2026-12-01T01:00:00+00:00','66f3d893-a8a5-4978-97c8-ca54dd3fcecc',NULL,NULL);
INSERT INTO "practice_session_questions" VALUES('8e6bdb42-492a-42f4-9800-5284cba7b6ff','95388d29-338f-43ac-aa04-24c8c49d5962','55662826-3373-45dd-b9a4-e29eb3f5efd4',5,'切符は三百円だった。','["1 \u3055\u3093\u3073\u3083\u304f", "2 \u3055\u3093\u3072\u3083\u304f", "3 \u3055\u3093\u3074\u3083\u304f", "4 \u307f\u3072\u3083\u304f"]','2 さんひゃく','「三百」的讀音是「さんひゃく」，所以答案是 2。',1,'1 切符は三百円だった。
1 さんびゃく 2 さんひゃく 3 さんぴゃく 4 みひゃく','2026-12-01T01:00:00+00:00','67ae39ab-34b0-42f0-b8cb-44bb285f8835',NULL,NULL);
INSERT INTO "practice_session_questions" VALUES('8e6bdb42-492a-42f4-9800-5284cba7b6ff','95388d29-338f-43ac-aa04-24c8c49d5962','3ac12a7b-31d0-46c0-896b-0244c1cf82a9',6,'絶叫が会場に響いた。','["1 \u305c\u3063\u3053\u3046", "2 \u305c\u3063\u304d\u3087\u3046", "3 \u305b\u3063\u304d\u3087\u3046", "4 \u305c\u3064\u304d\u3087\u3046"]','2 ぜっきょう','「絶叫」的讀音是「ぜっきょう」，所以答案是 2。',1,'1 絶叫が会場に響いた。
1 ぜっこう 2 ぜっきょう 3 せっきょう 4 ぜつきょう','2026-12-01T01:00:00+00:00','cfbe3ffc-20b6-4e0e-972d-51b1719857ff',NULL,NULL);
INSERT INTO "practice_session_questions" VALUES('900bda7a-4dff-4cb7-a5de-a1d3256d7c34','95388d29-338f-43ac-aa04-24c8c49d5962','2a72c838-3aa7-4fc5-ba70-fc28576b30c4',0,'「雨」と逆の意味になる語はどれか。','["1 \u3042\u3081", "2 \u306f\u308c", "3 \u304f\u3082\u308a", "4 \u3086\u304d"]','2 はれ','晴れ is the opposite of rain.',1,'1 「雨」と逆の意味になる語はどれか。
1 あめ 2 はれ 3 くもり 4 ゆき','2026-12-01T01:00:00+00:00','66f532da-292a-470d-9363-27d1906915a1',NULL,NULL);
INSERT INTO "practice_session_questions" VALUES('900bda7a-4dff-4cb7-a5de-a1d3256d7c34','95388d29-338f-43ac-aa04-24c8c49d5962','239f320e-620e-4505-9231-a90a23e1a6ef',1,'Written by the learner?','["Keep it", "Drop it"]','Keep it','The learner''s own words.',1,'Reference page.','2026-12-01T01:00:00+00:00','66f3d893-a8a5-4978-97c8-ca54dd3fcecc',NULL,NULL);
INSERT INTO "practice_session_questions" VALUES('900bda7a-4dff-4cb7-a5de-a1d3256d7c34','95388d29-338f-43ac-aa04-24c8c49d5962','32c7bfce-3aa0-499f-a0e8-698d1b1ca39b',2,'彼は忙しい（　）、毎日勉強を続けている。','["1 \u306a\u304c\u3089\u3082", "2 \u3070\u304b\u308a\u306b", "3 \u304b\u3089\u306b\u306f", "4 \u3060\u3051\u3042\u3063\u3066"]','1 ながらも','Selected from the extracted JLPT source.',1,'彼は忙しい（　）、毎日勉強を続けている。','2026-12-01T01:00:00+00:00','66f3d893-a8a5-4978-97c8-ca54dd3fcecc',NULL,NULL);
INSERT INTO "practice_session_questions" VALUES('900bda7a-4dff-4cb7-a5de-a1d3256d7c34','95388d29-338f-43ac-aa04-24c8c49d5962','0cac44ed-22d3-4984-afec-18ddc9c544bb',3,'庭に一匹の猫が来た。','["1 \u3044\u3063\u3074\u304d", "2 \u3044\u3061\u3072\u304d", "3 \u3044\u3063\u3072\u304d", "4 \u3044\u3061\u3073\u304d"]','1 いっぴき','Qwen inferred the answer from the visible stem and choices.',1,'1 庭に一匹の猫が来た。
1 いっぴき 2 いちひき 3 いっひき 4 いちびき','2026-12-01T01:00:00+00:00','d827463c-8a74-44bf-ac86-550078a3182d',NULL,NULL);
INSERT INTO "practice_session_questions" VALUES('900bda7a-4dff-4cb7-a5de-a1d3256d7c34','95388d29-338f-43ac-aa04-24c8c49d5962','35d8f61b-0327-45ef-ba41-f2b84f4a9ac3',4,'Answered while the clock was ahead?','["Keep it", "Drop it"]','Keep it','Written, too.',1,'Reference page.','2026-12-01T01:00:00+00:00','66f3d893-a8a5-4978-97c8-ca54dd3fcecc',NULL,NULL);
INSERT INTO "practice_session_questions" VALUES('900bda7a-4dff-4cb7-a5de-a1d3256d7c34','95388d29-338f-43ac-aa04-24c8c49d5962','55662826-3373-45dd-b9a4-e29eb3f5efd4',5,'切符は三百円だった。','["1 \u3055\u3093\u3073\u3083\u304f", "2 \u3055\u3093\u3072\u3083\u304f", "3 \u3055\u3093\u3074\u3083\u304f", "4 \u307f\u3072\u3083\u304f"]','2 さんひゃく','「三百」的讀音是「さんひゃく」，所以答案是 2。',1,'1 切符は三百円だった。
1 さんびゃく 2 さんひゃく 3 さんぴゃく 4 みひゃく','2026-12-01T01:00:00+00:00','67ae39ab-34b0-42f0-b8cb-44bb285f8835',NULL,NULL);
INSERT INTO "practice_session_questions" VALUES('900bda7a-4dff-4cb7-a5de-a1d3256d7c34','95388d29-338f-43ac-aa04-24c8c49d5962','3ac12a7b-31d0-46c0-896b-0244c1cf82a9',6,'絶叫が会場に響いた。','["1 \u305c\u3063\u3053\u3046", "2 \u305c\u3063\u304d\u3087\u3046", "3 \u305b\u3063\u304d\u3087\u3046", "4 \u305c\u3064\u304d\u3087\u3046"]','2 ぜっきょう','「絶叫」的讀音是「ぜっきょう」，所以答案是 2。',1,'1 絶叫が会場に響いた。
1 ぜっこう 2 ぜっきょう 3 せっきょう 4 ぜつきょう','2026-12-01T01:00:00+00:00','cfbe3ffc-20b6-4e0e-972d-51b1719857ff',NULL,NULL);
CREATE TABLE "practice_sessions" (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            question_ids_json TEXT NOT NULL,
            status TEXT NOT NULL,
            created_at TEXT NOT NULL,
            completed_at TEXT,
            mode TEXT NOT NULL DEFAULT 'random_draw',
            source_id TEXT REFERENCES sources(id) ON DELETE SET NULL,
            requested_question_count INTEGER NOT NULL DEFAULT 10,
            random_seed INTEGER,
            abandoned_at TEXT
        );
INSERT INTO "practice_sessions" VALUES('8e6bdb42-492a-42f4-9800-5284cba7b6ff','95388d29-338f-43ac-aa04-24c8c49d5962','["2a72c838-3aa7-4fc5-ba70-fc28576b30c4", "239f320e-620e-4505-9231-a90a23e1a6ef", "32c7bfce-3aa0-499f-a0e8-698d1b1ca39b", "0cac44ed-22d3-4984-afec-18ddc9c544bb", "35d8f61b-0327-45ef-ba41-f2b84f4a9ac3", "55662826-3373-45dd-b9a4-e29eb3f5efd4", "3ac12a7b-31d0-46c0-896b-0244c1cf82a9"]','abandoned','2026-12-01T01:00:00+00:00',NULL,'random_draw',NULL,100,7,'2026-12-01T02:00:00+00:00');
INSERT INTO "practice_sessions" VALUES('900bda7a-4dff-4cb7-a5de-a1d3256d7c34','95388d29-338f-43ac-aa04-24c8c49d5962','["2a72c838-3aa7-4fc5-ba70-fc28576b30c4", "239f320e-620e-4505-9231-a90a23e1a6ef", "32c7bfce-3aa0-499f-a0e8-698d1b1ca39b", "0cac44ed-22d3-4984-afec-18ddc9c544bb", "35d8f61b-0327-45ef-ba41-f2b84f4a9ac3", "55662826-3373-45dd-b9a4-e29eb3f5efd4", "3ac12a7b-31d0-46c0-896b-0244c1cf82a9"]','active','2026-12-01T01:00:00+00:00',NULL,'random_draw',NULL,100,7,NULL);
CREATE TABLE projects (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
INSERT INTO "projects" VALUES('95388d29-338f-43ac-aa04-24c8c49d5962','Reading','','2026-12-28T13:00:06.344179+00:00','2026-12-28T13:00:06.344179+00:00');
CREATE TABLE "question_generation_jobs" (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
            chunk_id TEXT REFERENCES source_chunks(id) ON DELETE SET NULL,
            source_chunk_id TEXT NOT NULL,
            page_number INTEGER,
            strategy TEXT NOT NULL,
            status TEXT NOT NULL,
            phase TEXT NOT NULL DEFAULT 'queued',
            cancellable INTEGER NOT NULL DEFAULT 1,
            provider TEXT NOT NULL DEFAULT '',
            model TEXT NOT NULL DEFAULT '',
            effective_provider TEXT,
            effective_model TEXT,
            fallback_reason TEXT,
            generated_count INTEGER NOT NULL DEFAULT 0,
            retry_count INTEGER NOT NULL DEFAULT 0,
            last_error TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            CHECK(chunk_id IS NULL OR chunk_id = source_chunk_id),
            UNIQUE(source_id, chunk_id, strategy)
        );
INSERT INTO "question_generation_jobs" VALUES('fd5975d9-d341-4c99-a7e0-2894bf42864a','95388d29-338f-43ac-aa04-24c8c49d5962','cfbe3ffc-20b6-4e0e-972d-51b1719857ff','8ff4fae0-6bd0-457d-b54e-f8cb78b0eaef','8ff4fae0-6bd0-457d-b54e-f8cb78b0eaef',1,'hybrid_reasoning','succeeded','completed',0,'ollama','qwen3.5:4b',NULL,NULL,NULL,1,0,NULL,'2026-12-28T13:00:06.434394+00:00','2026-12-28T13:00:06.499045+00:00');
INSERT INTO "question_generation_jobs" VALUES('867f4198-c779-4b92-918e-0cf485bf22c4','95388d29-338f-43ac-aa04-24c8c49d5962','d827463c-8a74-44bf-ac86-550078a3182d','821721e4-c8ea-46d5-bc3c-e753d0b2a266','821721e4-c8ea-46d5-bc3c-e753d0b2a266',1,'hybrid_reasoning','succeeded','completed',0,'ollama','qwen3.5:4b','ollama','qwen3.5:4b',NULL,1,0,NULL,'2026-12-28T13:00:06.547445+00:00','2026-12-28T13:00:06.560316+00:00');
INSERT INTO "question_generation_jobs" VALUES('c42326a1-509f-4224-88ac-bac10e7026d9','95388d29-338f-43ac-aa04-24c8c49d5962','66f532da-292a-470d-9363-27d1906915a1','92151a58-0a51-4375-9f7d-2c8b1776a6d6','92151a58-0a51-4375-9f7d-2c8b1776a6d6',1,'hybrid_reasoning','succeeded','completed',0,'ollama','qwen3.5:4b','ollama','qwen3.5:4b',NULL,1,0,NULL,'2026-12-28T13:00:06.605319+00:00','2026-12-28T13:00:06.618131+00:00');
INSERT INTO "question_generation_jobs" VALUES('f9bbeac3-fc6d-4780-8589-a5a290bf348f','95388d29-338f-43ac-aa04-24c8c49d5962','67ae39ab-34b0-42f0-b8cb-44bb285f8835','57a9d5e0-85db-4799-83ab-5fc9c604988a','57a9d5e0-85db-4799-83ab-5fc9c604988a',1,'hybrid_reasoning','succeeded','completed',0,'ollama','qwen3.5:4b','ollama','qwen3.5:4b',NULL,1,0,NULL,'2026-12-28T13:00:06.663113+00:00','2026-12-28T13:00:06.675905+00:00');
CREATE TABLE "questions" (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            source_id TEXT REFERENCES sources(id) ON DELETE SET NULL,
            chunk_id TEXT REFERENCES source_chunks(id) ON DELETE SET NULL,
            question TEXT NOT NULL,
            choices_json TEXT NOT NULL,
            answer TEXT,
            answer_key_source TEXT NOT NULL DEFAULT 'manual',
            rationale TEXT,
            citation_page INTEGER,
            citation_locator_kind TEXT NOT NULL DEFAULT 'page',
            citation_start_ms INTEGER,
            citation_end_ms INTEGER,
            source_excerpt TEXT,
            confidence REAL,
            source_order INTEGER,
            source_question_number TEXT,
            item_kind TEXT NOT NULL DEFAULT 'unknown',
            group_key TEXT,
            group_prompt TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
INSERT INTO "questions" VALUES('3ac12a7b-31d0-46c0-896b-0244c1cf82a9','95388d29-338f-43ac-aa04-24c8c49d5962','cfbe3ffc-20b6-4e0e-972d-51b1719857ff','8ff4fae0-6bd0-457d-b54e-f8cb78b0eaef','絶叫が会場に響いた。','["1 \u305c\u3063\u3053\u3046", "2 \u305c\u3063\u304d\u3087\u3046", "3 \u305b\u3063\u304d\u3087\u3046", "4 \u305c\u3064\u304d\u3087\u3046"]','2 ぜっきょう','ai_inferred','「絶叫」的讀音是「ぜっきょう」，所以答案是 2。',1,'page',NULL,NULL,'1 絶叫が会場に響いた。
1 ぜっこう 2 ぜっきょう 3 せっきょう 4 ぜつきょう',1.0,10001,'1','vocabulary_single',NULL,NULL,'2026-12-28T13:00:06.498466+00:00','2026-12-28T13:00:06.498466+00:00');
INSERT INTO "questions" VALUES('0cac44ed-22d3-4984-afec-18ddc9c544bb','95388d29-338f-43ac-aa04-24c8c49d5962','d827463c-8a74-44bf-ac86-550078a3182d','821721e4-c8ea-46d5-bc3c-e753d0b2a266','庭に一匹の猫が来た。','["1 \u3044\u3063\u3074\u304d", "2 \u3044\u3061\u3072\u304d", "3 \u3044\u3063\u3072\u304d", "4 \u3044\u3061\u3073\u304d"]','1 いっぴき','ai_inferred','Qwen inferred the answer from the visible stem and choices.',1,'page',NULL,NULL,'1 庭に一匹の猫が来た。
1 いっぴき 2 いちひき 3 いっひき 4 いちびき',0.7,10001,'1','vocabulary_single',NULL,NULL,'2026-12-28T13:00:06.559796+00:00','2026-12-28T13:00:06.559796+00:00');
INSERT INTO "questions" VALUES('2a72c838-3aa7-4fc5-ba70-fc28576b30c4','95388d29-338f-43ac-aa04-24c8c49d5962','66f532da-292a-470d-9363-27d1906915a1','92151a58-0a51-4375-9f7d-2c8b1776a6d6','「雨」と逆の意味になる語はどれか。','["1 \u3042\u3081", "2 \u306f\u308c", "3 \u304f\u3082\u308a", "4 \u3086\u304d"]','2 はれ','ai_inferred','晴れ is the opposite of rain.',1,'page',NULL,NULL,'1 「雨」と逆の意味になる語はどれか。
1 あめ 2 はれ 3 くもり 4 ゆき',0.7,10001,'1','vocabulary_single',NULL,NULL,'2026-12-28T13:00:06.617630+00:00','2026-12-28T13:00:06.826644+00:00');
INSERT INTO "questions" VALUES('55662826-3373-45dd-b9a4-e29eb3f5efd4','95388d29-338f-43ac-aa04-24c8c49d5962','67ae39ab-34b0-42f0-b8cb-44bb285f8835','57a9d5e0-85db-4799-83ab-5fc9c604988a','切符は三百円だった。','["1 \u3055\u3093\u3073\u3083\u304f", "2 \u3055\u3093\u3072\u3083\u304f", "3 \u3055\u3093\u3074\u3083\u304f", "4 \u307f\u3072\u3083\u304f"]','2 さんひゃく','ai_inferred','「三百」的讀音是「さんひゃく」，所以答案是 2。',1,'page',NULL,NULL,'1 切符は三百円だった。
1 さんびゃく 2 さんひゃく 3 さんぴゃく 4 みひゃく',1.0,10001,'1','vocabulary_single',NULL,NULL,'2026-12-28T13:00:06.675420+00:00','2026-12-28T13:00:06.675420+00:00');
INSERT INTO "questions" VALUES('32c7bfce-3aa0-499f-a0e8-698d1b1ca39b','95388d29-338f-43ac-aa04-24c8c49d5962','66f3d893-a8a5-4978-97c8-ca54dd3fcecc','cb2cf5b8-0965-4185-9fb5-e3247eb346cd','彼は忙しい（　）、毎日勉強を続けている。','["1 \u306a\u304c\u3089\u3082", "2 \u3070\u304b\u308a\u306b", "3 \u304b\u3089\u306b\u306f", "4 \u3060\u3051\u3042\u3063\u3066"]','1 ながらも','ai_inferred','Selected from the extracted JLPT source.',1,'page',NULL,NULL,'彼は忙しい（　）、毎日勉強を続けている。',0.8,1,'1','unknown',NULL,NULL,'2026-12-28T13:00:06.719591+00:00','2026-12-28T13:00:06.719591+00:00');
INSERT INTO "questions" VALUES('239f320e-620e-4505-9231-a90a23e1a6ef','95388d29-338f-43ac-aa04-24c8c49d5962','66f3d893-a8a5-4978-97c8-ca54dd3fcecc','cb2cf5b8-0965-4185-9fb5-e3247eb346cd','Written by the learner?','["Keep it", "Drop it"]','Keep it','manual','The learner''s own words.',1,'page',NULL,NULL,'Reference page.',NULL,NULL,NULL,'unknown',NULL,NULL,'2026-12-28T13:00:06.734031+00:00','2026-12-28T13:00:06.734031+00:00');
INSERT INTO "questions" VALUES('35d8f61b-0327-45ef-ba41-f2b84f4a9ac3','95388d29-338f-43ac-aa04-24c8c49d5962','66f3d893-a8a5-4978-97c8-ca54dd3fcecc','cb2cf5b8-0965-4185-9fb5-e3247eb346cd','Answered while the clock was ahead?','["Keep it", "Drop it"]','Keep it','manual','Written, too.',1,'page',NULL,NULL,'Reference page.',NULL,NULL,NULL,'unknown',NULL,NULL,'2026-12-28T13:00:06.742518+00:00','2026-12-28T13:00:06.742518+00:00');
INSERT INTO "questions" VALUES('eae132c0-539f-49f7-ae31-1bc55b31862e','95388d29-338f-43ac-aa04-24c8c49d5962','66f3d893-a8a5-4978-97c8-ca54dd3fcecc','cb2cf5b8-0965-4185-9fb5-e3247eb346cd','Never answered?','["Keep it", "Drop it"]','Keep it','manual','',1,'page',NULL,NULL,'Reference page.',NULL,NULL,NULL,'unknown',NULL,NULL,'2026-12-28T13:00:06.749490+00:00','2026-12-28T13:00:06.749490+00:00');
CREATE TABLE schema_migrations (
                        version INTEGER PRIMARY KEY,
                        applied_at TEXT NOT NULL
                    );
INSERT INTO "schema_migrations" VALUES(1,'2026-12-28T13:00:06.248470+00:00');
INSERT INTO "schema_migrations" VALUES(2,'2026-12-28T13:00:06.248947+00:00');
INSERT INTO "schema_migrations" VALUES(3,'2026-12-28T13:00:06.249320+00:00');
INSERT INTO "schema_migrations" VALUES(4,'2026-12-28T13:00:06.249705+00:00');
INSERT INTO "schema_migrations" VALUES(5,'2026-12-28T13:00:06.250059+00:00');
INSERT INTO "schema_migrations" VALUES(6,'2026-12-28T13:00:06.250653+00:00');
INSERT INTO "schema_migrations" VALUES(7,'2026-12-28T13:00:06.251175+00:00');
INSERT INTO "schema_migrations" VALUES(8,'2026-12-28T13:00:06.251595+00:00');
INSERT INTO "schema_migrations" VALUES(9,'2026-12-28T13:00:06.252785+00:00');
INSERT INTO "schema_migrations" VALUES(10,'2026-12-28T13:00:06.253707+00:00');
INSERT INTO "schema_migrations" VALUES(11,'2026-12-28T13:00:06.254274+00:00');
INSERT INTO "schema_migrations" VALUES(12,'2026-12-28T13:00:06.254767+00:00');
INSERT INTO "schema_migrations" VALUES(13,'2026-12-28T13:00:06.255262+00:00');
INSERT INTO "schema_migrations" VALUES(14,'2026-12-28T13:00:06.255788+00:00');
INSERT INTO "schema_migrations" VALUES(15,'2026-12-28T13:00:06.256422+00:00');
INSERT INTO "schema_migrations" VALUES(16,'2026-12-28T13:00:06.257023+00:00');
INSERT INTO "schema_migrations" VALUES(17,'2026-12-28T13:00:06.257379+00:00');
INSERT INTO "schema_migrations" VALUES(18,'2026-12-28T13:00:06.258028+00:00');
INSERT INTO "schema_migrations" VALUES(19,'2026-12-28T13:00:06.258459+00:00');
INSERT INTO "schema_migrations" VALUES(20,'2026-12-28T13:00:06.258861+00:00');
INSERT INTO "schema_migrations" VALUES(21,'2026-12-28T13:00:06.259895+00:00');
INSERT INTO "schema_migrations" VALUES(22,'2026-12-28T13:00:06.261080+00:00');
INSERT INTO "schema_migrations" VALUES(23,'2026-12-28T13:00:06.263729+00:00');
INSERT INTO "schema_migrations" VALUES(24,'2026-12-28T13:00:06.264129+00:00');
INSERT INTO "schema_migrations" VALUES(25,'2026-12-28T13:00:06.264847+00:00');
INSERT INTO "schema_migrations" VALUES(26,'2026-12-28T13:00:06.265643+00:00');
INSERT INTO "schema_migrations" VALUES(27,'2026-12-28T13:00:06.266138+00:00');
INSERT INTO "schema_migrations" VALUES(28,'2026-12-28T13:00:06.266674+00:00');
INSERT INTO "schema_migrations" VALUES(29,'2026-12-28T13:00:06.267019+00:00');
INSERT INTO "schema_migrations" VALUES(30,'2026-12-28T13:00:06.269146+00:00');
INSERT INTO "schema_migrations" VALUES(31,'2026-12-28T13:00:06.270432+00:00');
INSERT INTO "schema_migrations" VALUES(32,'2026-12-28T13:00:06.270811+00:00');
INSERT INTO "schema_migrations" VALUES(33,'2026-12-28T13:00:06.273579+00:00');
INSERT INTO "schema_migrations" VALUES(34,'2026-12-28T13:00:06.278868+00:00');
INSERT INTO "schema_migrations" VALUES(35,'2026-12-28T13:00:06.282007+00:00');
INSERT INTO "schema_migrations" VALUES(36,'2026-12-28T13:00:06.282780+00:00');
INSERT INTO "schema_migrations" VALUES(37,'2026-12-28T13:00:06.283555+00:00');
CREATE TABLE "source_chunks" (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
            page_number INTEGER,
            chunk_index INTEGER NOT NULL,
            text TEXT NOT NULL,
            source_excerpt TEXT NOT NULL,
            created_at TEXT NOT NULL,
            extraction_method TEXT NOT NULL DEFAULT 'none',
            raw_text TEXT NOT NULL DEFAULT '',
            line_start INTEGER,
            line_end INTEGER,
            line_count INTEGER NOT NULL DEFAULT 0,
            content_profile TEXT NOT NULL DEFAULT 'unknown',
            locator_kind TEXT NOT NULL DEFAULT 'page',
            start_ms INTEGER,
            end_ms INTEGER,
            source_revision INTEGER NOT NULL DEFAULT 1,
            translated_text TEXT,
            translation_source_revision INTEGER,
            CHECK(
                (locator_kind = 'time'
                    AND page_number IS NULL AND start_ms IS NOT NULL AND end_ms IS NOT NULL)
                OR (locator_kind != 'time' AND page_number IS NOT NULL AND page_number >= 1)
            )
        );
INSERT INTO "source_chunks" VALUES('8ff4fae0-6bd0-457d-b54e-f8cb78b0eaef','95388d29-338f-43ac-aa04-24c8c49d5962','cfbe3ffc-20b6-4e0e-972d-51b1719857ff',1,0,'問題1 漢字の読み方を四つの候補から選びなさい。
1 絶叫が会場に響いた。
1 ぜっこう 2 ぜっきょう 3 せっきょう 4 ぜつきょう','Reference page.','2026-12-28T13:00:06.414123+00:00','text_recognition','問題1 漢字の読み方を四つの候補から選びなさい。
1 絶叫が会場に響いた。
1 ぜっこう 2 ぜっきょう 3 せっきょう 4 ぜつきょう',1,1,1,'unknown','page',NULL,NULL,1,NULL,NULL);
INSERT INTO "source_chunks" VALUES('821721e4-c8ea-46d5-bc3c-e753d0b2a266','95388d29-338f-43ac-aa04-24c8c49d5962','d827463c-8a74-44bf-ac86-550078a3182d',1,0,'1 庭に一匹の猫が来た。
1 いっぴき 2 いちひき 3 いっひき 4 いちびき','Reference page.','2026-12-28T13:00:06.529579+00:00','text_recognition','1 庭に一匹の猫が来た。
1 いっぴき 2 いちひき 3 いっひき 4 いちびき',1,1,1,'unknown','page',NULL,NULL,1,NULL,NULL);
INSERT INTO "source_chunks" VALUES('92151a58-0a51-4375-9f7d-2c8b1776a6d6','95388d29-338f-43ac-aa04-24c8c49d5962','66f532da-292a-470d-9363-27d1906915a1',1,0,'1 「雨」と逆の意味になる語はどれか。
1 あめ 2 はれ 3 くもり 4 ゆき','Reference page.','2026-12-28T13:00:06.588566+00:00','text_recognition','1 「雨」と逆の意味になる語はどれか。
1 あめ 2 はれ 3 くもり 4 ゆき',1,1,1,'unknown','page',NULL,NULL,1,NULL,NULL);
INSERT INTO "source_chunks" VALUES('57a9d5e0-85db-4799-83ab-5fc9c604988a','95388d29-338f-43ac-aa04-24c8c49d5962','67ae39ab-34b0-42f0-b8cb-44bb285f8835',1,0,'1 切符は三百円だった。
1 さんびゃく 2 さんひゃく 3 さんぴゃく 4 みひゃく','Reference page.','2026-12-28T13:00:06.646461+00:00','text_recognition','1 切符は三百円だった。
1 さんびゃく 2 さんひゃく 3 さんぴゃく 4 みひゃく',1,1,1,'unknown','page',NULL,NULL,1,NULL,NULL);
INSERT INTO "source_chunks" VALUES('cb2cf5b8-0965-4185-9fb5-e3247eb346cd','95388d29-338f-43ac-aa04-24c8c49d5962','66f3d893-a8a5-4978-97c8-ca54dd3fcecc',1,0,'問題5 （　）に入れるのに最もよいものを選びなさい。
彼は忙しい（　）、毎日勉強を続けている。
1 ながらも 2 ばかりに 3 からには 4 だけあって','Reference page.','2026-12-28T13:00:06.704097+00:00','text_recognition','問題5 （　）に入れるのに最もよいものを選びなさい。
彼は忙しい（　）、毎日勉強を続けている。
1 ながらも 2 ばかりに 3 からには 4 だけあって',1,1,1,'unknown','page',NULL,NULL,1,NULL,NULL);
CREATE TABLE source_operations (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            source_id TEXT REFERENCES sources(id) ON DELETE CASCADE,
            status TEXT NOT NULL,
            phase TEXT NOT NULL,
            cancellable INTEGER NOT NULL,
            error TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        , failure_retryable INTEGER
            CHECK (failure_retryable IN (0, 1)));
INSERT INTO "source_operations" VALUES('a864fb1d-923f-4ab2-990d-c40baf2146ac','95388d29-338f-43ac-aa04-24c8c49d5962','cfbe3ffc-20b6-4e0e-972d-51b1719857ff','succeeded','completed',0,NULL,'2026-12-28T13:00:06.362252+00:00','2026-12-28T13:00:06.414123+00:00',NULL);
INSERT INTO "source_operations" VALUES('80847409-7973-48bd-9b90-7182c71e31ac','95388d29-338f-43ac-aa04-24c8c49d5962','d827463c-8a74-44bf-ac86-550078a3182d','succeeded','completed',0,NULL,'2026-12-28T13:00:06.508798+00:00','2026-12-28T13:00:06.529579+00:00',NULL);
INSERT INTO "source_operations" VALUES('57169dda-c713-495a-824b-8616c18683a4','95388d29-338f-43ac-aa04-24c8c49d5962','66f532da-292a-470d-9363-27d1906915a1','succeeded','completed',0,NULL,'2026-12-28T13:00:06.568937+00:00','2026-12-28T13:00:06.588566+00:00',NULL);
INSERT INTO "source_operations" VALUES('549e5984-5f3f-4ef0-94af-408bab000d44','95388d29-338f-43ac-aa04-24c8c49d5962','67ae39ab-34b0-42f0-b8cb-44bb285f8835','succeeded','completed',0,NULL,'2026-12-28T13:00:06.626590+00:00','2026-12-28T13:00:06.646461+00:00',NULL);
INSERT INTO "source_operations" VALUES('fe40b606-63d4-4835-86ed-60f32627ca59','95388d29-338f-43ac-aa04-24c8c49d5962','66f3d893-a8a5-4978-97c8-ca54dd3fcecc','succeeded','completed',0,NULL,'2026-12-28T13:00:06.684506+00:00','2026-12-28T13:00:06.704097+00:00',NULL);
CREATE TABLE "sources" (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            filename TEXT NOT NULL,
            sha256 TEXT NOT NULL,
            storage_path TEXT NOT NULL,
            page_count INTEGER,
            has_text INTEGER NOT NULL,
            status TEXT NOT NULL,
            created_at TEXT NOT NULL,
            extraction_method TEXT NOT NULL DEFAULT 'none',
            question_count INTEGER NOT NULL DEFAULT 0,
            ocr_device TEXT,
            processed_page_count INTEGER,
            language_hint TEXT NOT NULL DEFAULT 'auto',
            updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            content_profile TEXT NOT NULL DEFAULT 'unknown',
            classification_detail TEXT NOT NULL DEFAULT '',
            source_kind TEXT NOT NULL,
            duration_ms INTEGER,
            transcription_status TEXT NOT NULL DEFAULT 'not_applicable',
            translation_status TEXT NOT NULL DEFAULT 'not_applicable',
            configured_transcription_model TEXT,
            effective_transcription_model TEXT,
            transcription_device TEXT,
            transcription_warning TEXT,
            extraction_warnings TEXT,
            failure_message TEXT,
            extraction_provenance TEXT,
            CHECK(
                (source_kind = 'recording'
                    AND page_count IS NULL AND processed_page_count IS NULL)
                OR (source_kind != 'recording'
                    AND page_count IS NOT NULL AND processed_page_count IS NOT NULL)
            )
        );
INSERT INTO "sources" VALUES('cfbe3ffc-20b6-4e0e-972d-51b1719857ff','95388d29-338f-43ac-aa04-24c8c49d5962','dictionary.pdf','f2e20fa20c9bfc72cf99f7db9df4a0c1b4b900ae68de1e5ca92b8757de7b2f93','data\uploads\95388d29-338f-43ac-aa04-24c8c49d5962\f2e20fa20c9bfc72cf99f7db9df4a0c1b4b900ae68de1e5ca92b8757de7b2f93.pdf',1,1,'ready','2026-12-28T13:00:06.372054+00:00','text_recognition',1,'test',1,'auto','2026-12-28T13:00:06.499021+00:00','unknown','{"chunks": 1, "counts": {"unknown": 1}, "profile": "unknown"}','pdf',NULL,'not_applicable','not_applicable',NULL,NULL,NULL,NULL,NULL,NULL,'{"engine": {"engine": "text-recognition", "model": "capture-runtime@0.15.0", "digest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "device": "test", "deviceName": null, "elapsedMs": null, "stageMs": null}, "runtime_version": "0.15.0"}');
INSERT INTO "sources" VALUES('d827463c-8a74-44bf-ac86-550078a3182d','95388d29-338f-43ac-aa04-24c8c49d5962','model-without-explanation.pdf','f2e20fa20c9bfc72cf99f7db9df4a0c1b4b900ae68de1e5ca92b8757de7b2f93','data\uploads\95388d29-338f-43ac-aa04-24c8c49d5962\f2e20fa20c9bfc72cf99f7db9df4a0c1b4b900ae68de1e5ca92b8757de7b2f93.pdf',1,1,'ready','2026-12-28T13:00:06.516662+00:00','text_recognition',1,'test',1,'auto','2026-12-28T13:00:06.560293+00:00','unknown','{"chunks": 1, "counts": {"unknown": 1}, "profile": "unknown"}','pdf',NULL,'not_applicable','not_applicable',NULL,NULL,NULL,NULL,NULL,NULL,'{"engine": {"engine": "text-recognition", "model": "capture-runtime@0.15.0", "digest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "device": "test", "deviceName": null, "elapsedMs": null, "stageMs": null}, "runtime_version": "0.15.0"}');
INSERT INTO "sources" VALUES('66f532da-292a-470d-9363-27d1906915a1','95388d29-338f-43ac-aa04-24c8c49d5962','model.pdf','f2e20fa20c9bfc72cf99f7db9df4a0c1b4b900ae68de1e5ca92b8757de7b2f93','data\uploads\95388d29-338f-43ac-aa04-24c8c49d5962\f2e20fa20c9bfc72cf99f7db9df4a0c1b4b900ae68de1e5ca92b8757de7b2f93.pdf',1,1,'ready','2026-12-28T13:00:06.575743+00:00','text_recognition',1,'test',1,'auto','2026-12-28T13:00:06.618109+00:00','unknown','{"chunks": 1, "counts": {"unknown": 1}, "profile": "unknown"}','pdf',NULL,'not_applicable','not_applicable',NULL,NULL,NULL,NULL,NULL,NULL,'{"engine": {"engine": "text-recognition", "model": "capture-runtime@0.15.0", "digest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "device": "test", "deviceName": null, "elapsedMs": null, "stageMs": null}, "runtime_version": "0.15.0"}');
INSERT INTO "sources" VALUES('67ae39ab-34b0-42f0-b8cb-44bb285f8835','95388d29-338f-43ac-aa04-24c8c49d5962','model-like-dictionary.pdf','f2e20fa20c9bfc72cf99f7db9df4a0c1b4b900ae68de1e5ca92b8757de7b2f93','data\uploads\95388d29-338f-43ac-aa04-24c8c49d5962\f2e20fa20c9bfc72cf99f7db9df4a0c1b4b900ae68de1e5ca92b8757de7b2f93.pdf',1,1,'ready','2026-12-28T13:00:06.634118+00:00','text_recognition',1,'test',1,'auto','2026-12-28T13:00:06.675882+00:00','unknown','{"chunks": 1, "counts": {"unknown": 1}, "profile": "unknown"}','pdf',NULL,'not_applicable','not_applicable',NULL,NULL,NULL,NULL,NULL,NULL,'{"engine": {"engine": "text-recognition", "model": "capture-runtime@0.15.0", "digest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "device": "test", "deviceName": null, "elapsedMs": null, "stageMs": null}, "runtime_version": "0.15.0"}');
INSERT INTO "sources" VALUES('66f3d893-a8a5-4978-97c8-ca54dd3fcecc','95388d29-338f-43ac-aa04-24c8c49d5962','reasoning.pdf','f2e20fa20c9bfc72cf99f7db9df4a0c1b4b900ae68de1e5ca92b8757de7b2f93','data\uploads\95388d29-338f-43ac-aa04-24c8c49d5962\f2e20fa20c9bfc72cf99f7db9df4a0c1b4b900ae68de1e5ca92b8757de7b2f93.pdf',1,1,'ready','2026-12-28T13:00:06.691222+00:00','text_recognition',4,'test',1,'auto','2026-12-28T13:00:06.720069+00:00','unknown','{"chunks": 1, "counts": {"unknown": 1}, "profile": "unknown"}','pdf',NULL,'not_applicable','not_applicable',NULL,NULL,NULL,NULL,NULL,NULL,'{"engine": {"engine": "text-recognition", "model": "capture-runtime@0.15.0", "digest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "device": "test", "deviceName": null, "elapsedMs": null, "stageMs": null}, "runtime_version": "0.15.0"}');
CREATE INDEX idx_practice_attempts_wrong
            ON practice_attempts(project_id, is_correct, created_at);
CREATE INDEX idx_llm_installation_jobs_updated
            ON llm_installation_jobs(updated_at DESC);
CREATE UNIQUE INDEX idx_llm_installation_jobs_one_active_kind
            ON llm_installation_jobs(kind)
            WHERE status IN (
                'queued', 'running', 'cancel_requested', 'waiting_for_user'
            );
CREATE INDEX idx_source_operations_project
            ON source_operations(project_id, created_at);
CREATE INDEX idx_source_operations_source
            ON source_operations(project_id, source_id, updated_at);
CREATE UNIQUE INDEX idx_source_operations_one_active_source
            ON source_operations(project_id, source_id)
            WHERE source_id IS NOT NULL
                AND status IN ('queued', 'running', 'cancel_requested');
CREATE INDEX idx_capture_review_sessions_expiry
            ON capture_review_sessions(status, expires_at);
CREATE INDEX idx_capture_review_sessions_runtime
            ON capture_review_sessions(project_id, runtime_capture_id);
CREATE INDEX idx_questions_project_created
            ON questions(project_id, created_at);
CREATE INDEX idx_manual_question_generations_source
            ON manual_question_generations(project_id, source_id, created_at);
CREATE UNIQUE INDEX idx_manual_question_generations_one_active
            ON manual_question_generations(project_id, source_id)
            WHERE status IN ('queued', 'running', 'cancel_requested');
CREATE UNIQUE INDEX idx_practice_sessions_one_active_per_project
            ON practice_sessions(project_id)
            WHERE status = 'active';
CREATE INDEX idx_practice_session_questions_project
            ON practice_session_questions(project_id, session_id, question_order);
CREATE INDEX idx_sources_project ON sources(project_id);
CREATE INDEX idx_chunks_source ON source_chunks(source_id, page_number);
CREATE INDEX idx_question_generation_jobs_source
            ON question_generation_jobs(project_id, source_id, created_at);
CREATE INDEX idx_question_generation_jobs_status
            ON question_generation_jobs(status, updated_at);
CREATE TRIGGER trg_questions_audio_locator_insert
        AFTER INSERT ON questions
        WHEN NEW.chunk_id IS NOT NULL
        BEGIN
            UPDATE questions
            SET citation_locator_kind = COALESCE(
                    (SELECT locator_kind FROM source_chunks WHERE id = NEW.chunk_id), 'page'),
                citation_start_ms = (
                    SELECT start_ms FROM source_chunks WHERE id = NEW.chunk_id),
                citation_end_ms = (
                    SELECT end_ms FROM source_chunks WHERE id = NEW.chunk_id),
                citation_page = CASE
                    WHEN (SELECT locator_kind FROM source_chunks WHERE id = NEW.chunk_id) = 'time'
                    THEN NULL ELSE citation_page END
            WHERE id = NEW.id;
        END;
CREATE TRIGGER trg_question_generation_jobs_validate_chunk_insert
        BEFORE INSERT ON question_generation_jobs
        BEGIN
            SELECT RAISE(ABORT, 'question job chunk must belong to its document')
            WHERE NEW.chunk_id IS NULL
                OR NOT EXISTS (
                    SELECT 1
                    FROM source_chunks
                    WHERE id = NEW.chunk_id
                        AND project_id = NEW.project_id
                        AND source_id = NEW.source_id
                );
            SELECT RAISE(ABORT, 'question job page number must match its chunk')
            WHERE EXISTS (
                SELECT 1
                FROM source_chunks
                WHERE id = NEW.chunk_id
                    AND CASE
                        WHEN locator_kind = 'time' THEN NEW.page_number IS NOT NULL
                        ELSE NEW.page_number IS NULL OR NEW.page_number < 1
                    END
            );
        END;
CREATE TRIGGER trg_question_generation_jobs_validate_chunk_update
        BEFORE UPDATE OF chunk_id, page_number ON question_generation_jobs
        BEGIN
            SELECT RAISE(ABORT, 'question job chunk must belong to its document')
            WHERE NEW.chunk_id IS NOT NULL
                AND NOT EXISTS (
                    SELECT 1
                    FROM source_chunks
                    WHERE id = NEW.chunk_id
                        AND project_id = NEW.project_id
                        AND source_id = NEW.source_id
                );
            SELECT RAISE(
                ABORT, 'question job page number must match its chunk, or its source without one'
            )
            WHERE EXISTS (
                SELECT 1
                FROM source_chunks
                WHERE id = NEW.chunk_id
                    AND CASE
                        WHEN locator_kind = 'time' THEN NEW.page_number IS NOT NULL
                        ELSE NEW.page_number IS NULL OR NEW.page_number < 1
                    END
            )
                OR (NEW.chunk_id IS NULL
                    AND NEW.page_number IS NOT OLD.page_number AND EXISTS (
                    SELECT 1
                    FROM sources
                    WHERE id = NEW.source_id
                        AND (source_kind = 'recording') != (NEW.page_number IS NULL)
                ));
        END;
CREATE TRIGGER trg_question_generation_jobs_immutable_attribution
        BEFORE UPDATE OF project_id, source_id, source_chunk_id
            ON question_generation_jobs
        WHEN NEW.project_id IS NOT OLD.project_id
            OR NEW.source_id IS NOT OLD.source_id
            OR NEW.source_chunk_id IS NOT OLD.source_chunk_id
        BEGIN
            SELECT RAISE(ABORT, 'question job attribution is immutable');
        END;
COMMIT;
