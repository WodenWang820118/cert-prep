BEGIN TRANSACTION;
CREATE TABLE app_metadata (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
INSERT INTO "app_metadata" VALUES('schema_name','cert-prep-backend','2026-12-29 04:06:01');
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
CREATE TABLE practice_answer_looks (
            question_id TEXT PRIMARY KEY REFERENCES questions(id) ON DELETE CASCADE,
            project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            looked_at TEXT NOT NULL
        );
INSERT INTO "practice_answer_looks" VALUES('774c56b3-7990-4563-87d4-29f60b38ff7c','df397e9e-ab99-4030-99a7-e0b083a1ac71','2026-12-29T04:06:02.160624+00:00');
CREATE TABLE "practice_attempts" (
            id TEXT PRIMARY KEY,
            session_id TEXT NOT NULL REFERENCES practice_sessions(id) ON DELETE CASCADE,
            project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
            selected_answer TEXT NOT NULL,
            is_correct INTEGER NOT NULL,
            created_at TEXT NOT NULL
        , choice_removed INTEGER
            CHECK (choice_removed IN (0, 1)), answer_shown INTEGER
            CHECK (answer_shown IN (0, 1)));
INSERT INTO "practice_attempts" VALUES('9e5ecf32-c707-4fb7-8848-e5e9904a65dd','ff502fe2-ac9a-4638-b528-6fc43a019352','df397e9e-ab99-4030-99a7-e0b083a1ac71','774c56b3-7990-4563-87d4-29f60b38ff7c','2 No',0,'2026-12-29T04:06:02.142904+00:00',0,0);
INSERT INTO "practice_attempts" VALUES('0aaf2df6-e39d-4a99-93f3-464551000c0f','ff502fe2-ac9a-4638-b528-6fc43a019352','df397e9e-ab99-4030-99a7-e0b083a1ac71','fd0b322f-af0c-4ae8-b64e-36c1af222980','1 Yes',1,'2026-12-29T04:06:02.151528+00:00',0,0);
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
            source_id TEXT, citation_start_ms INTEGER, citation_end_ms INTEGER, rationale_origin TEXT
            CHECK (rationale_origin IN ('model', 'dictionary', 'learner')),
            PRIMARY KEY (session_id, question_id)
        );
INSERT INTO "practice_session_questions" VALUES('ff502fe2-ac9a-4638-b528-6fc43a019352','df397e9e-ab99-4030-99a7-e0b083a1ac71','774c56b3-7990-4563-87d4-29f60b38ff7c',0,'Is the library open later?','["1 Yes", "2 No"]','1 Yes',NULL,1,'The library stays open later. Why is it open later?','2026-12-29T04:06:02.127391+00:00','5d9a2192-1958-4af5-96fa-bc0f8d7bf0e9',NULL,NULL,NULL);
INSERT INTO "practice_session_questions" VALUES('ff502fe2-ac9a-4638-b528-6fc43a019352','df397e9e-ab99-4030-99a7-e0b083a1ac71','fd0b322f-af0c-4ae8-b64e-36c1af222980',1,'Do more people come?','["1 Yes", "2 No"]','1 Yes',NULL,1,'The library stays open later. Why is it open later?','2026-12-29T04:06:02.127391+00:00','5d9a2192-1958-4af5-96fa-bc0f8d7bf0e9',NULL,NULL,NULL);
INSERT INTO "practice_session_questions" VALUES('ff502fe2-ac9a-4638-b528-6fc43a019352','df397e9e-ab99-4030-99a7-e0b083a1ac71','2c0e3ae6-1b8d-4106-accb-6463b2002f85',2,'Is this a word?','["1 Yes", "2 No"]','1 Yes',NULL,1,'The library stays open later. Why is it open later?','2026-12-29T04:06:02.127391+00:00','5d9a2192-1958-4af5-96fa-bc0f8d7bf0e9',NULL,NULL,NULL);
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
INSERT INTO "practice_sessions" VALUES('ff502fe2-ac9a-4638-b528-6fc43a019352','df397e9e-ab99-4030-99a7-e0b083a1ac71','["774c56b3-7990-4563-87d4-29f60b38ff7c", "fd0b322f-af0c-4ae8-b64e-36c1af222980", "2c0e3ae6-1b8d-4106-accb-6463b2002f85"]','active','2026-12-29T04:06:02.127391+00:00',NULL,'full_source','5d9a2192-1958-4af5-96fa-bc0f8d7bf0e9',3,NULL,NULL);
CREATE TABLE projects (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
INSERT INTO "projects" VALUES('df397e9e-ab99-4030-99a7-e0b083a1ac71','Reading','','2026-12-29T04:06:01.953730+00:00','2026-12-29T04:06:01.953730+00:00');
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
        , rationale_origin TEXT
            CHECK (rationale_origin IN ('model', 'dictionary', 'learner')));
INSERT INTO "questions" VALUES('774c56b3-7990-4563-87d4-29f60b38ff7c','df397e9e-ab99-4030-99a7-e0b083a1ac71','5d9a2192-1958-4af5-96fa-bc0f8d7bf0e9','db88777b-07d0-40b6-8052-3a2ef5e3d15a','Is the library open later?','["1 Yes", "2 No"]','1 Yes','manual',NULL,1,'page',NULL,NULL,'The library stays open later. Why is it open later?',NULL,NULL,'52','grouped_question','page-1:group-10','問題10 次の文章を読んで、最もよいものを選びなさい。 駅前の図書館は、来月から夜九時まで開く。','2026-12-29T04:06:02.080763+00:00','2026-12-29T04:06:02.080763+00:00',NULL);
INSERT INTO "questions" VALUES('fd0b322f-af0c-4ae8-b64e-36c1af222980','df397e9e-ab99-4030-99a7-e0b083a1ac71','5d9a2192-1958-4af5-96fa-bc0f8d7bf0e9','db88777b-07d0-40b6-8052-3a2ef5e3d15a','Do more people come?','["1 Yes", "2 No"]','1 Yes','manual',NULL,1,'page',NULL,NULL,'The library stays open later. Why is it open later?',NULL,NULL,'53','grouped_question','page-1:group-10','問題10 次の文章を読んで、最もよいものを選びなさい。 駅前の図書館は、来月から夜九時まで開く。','2026-12-29T04:06:02.094851+00:00','2026-12-29T04:06:02.094851+00:00',NULL);
INSERT INTO "questions" VALUES('2c0e3ae6-1b8d-4106-accb-6463b2002f85','df397e9e-ab99-4030-99a7-e0b083a1ac71','5d9a2192-1958-4af5-96fa-bc0f8d7bf0e9','db88777b-07d0-40b6-8052-3a2ef5e3d15a','Is this a word?','["1 Yes", "2 No"]','1 Yes','manual',NULL,1,'page',NULL,NULL,'The library stays open later. Why is it open later?',NULL,NULL,'1','vocabulary_single',NULL,NULL,'2026-12-29T04:06:02.111371+00:00','2026-12-29T04:06:02.111371+00:00',NULL);
CREATE TABLE schema_migrations (
                        version INTEGER PRIMARY KEY,
                        applied_at TEXT NOT NULL
                    );
INSERT INTO "schema_migrations" VALUES(1,'2026-12-29T04:06:01.832695+00:00');
INSERT INTO "schema_migrations" VALUES(2,'2026-12-29T04:06:01.833743+00:00');
INSERT INTO "schema_migrations" VALUES(3,'2026-12-29T04:06:01.834719+00:00');
INSERT INTO "schema_migrations" VALUES(4,'2026-12-29T04:06:01.835455+00:00');
INSERT INTO "schema_migrations" VALUES(5,'2026-12-29T04:06:01.836051+00:00');
INSERT INTO "schema_migrations" VALUES(6,'2026-12-29T04:06:01.836903+00:00');
INSERT INTO "schema_migrations" VALUES(7,'2026-12-29T04:06:01.837699+00:00');
INSERT INTO "schema_migrations" VALUES(8,'2026-12-29T04:06:01.838196+00:00');
INSERT INTO "schema_migrations" VALUES(9,'2026-12-29T04:06:01.839773+00:00');
INSERT INTO "schema_migrations" VALUES(10,'2026-12-29T04:06:01.840562+00:00');
INSERT INTO "schema_migrations" VALUES(11,'2026-12-29T04:06:01.841068+00:00');
INSERT INTO "schema_migrations" VALUES(12,'2026-12-29T04:06:01.841771+00:00');
INSERT INTO "schema_migrations" VALUES(13,'2026-12-29T04:06:01.842437+00:00');
INSERT INTO "schema_migrations" VALUES(14,'2026-12-29T04:06:01.843095+00:00');
INSERT INTO "schema_migrations" VALUES(15,'2026-12-29T04:06:01.844020+00:00');
INSERT INTO "schema_migrations" VALUES(16,'2026-12-29T04:06:01.844735+00:00');
INSERT INTO "schema_migrations" VALUES(17,'2026-12-29T04:06:01.845133+00:00');
INSERT INTO "schema_migrations" VALUES(18,'2026-12-29T04:06:01.845884+00:00');
INSERT INTO "schema_migrations" VALUES(19,'2026-12-29T04:06:01.846343+00:00');
INSERT INTO "schema_migrations" VALUES(20,'2026-12-29T04:06:01.846950+00:00');
INSERT INTO "schema_migrations" VALUES(21,'2026-12-29T04:06:01.848400+00:00');
INSERT INTO "schema_migrations" VALUES(22,'2026-12-29T04:06:01.849191+00:00');
INSERT INTO "schema_migrations" VALUES(23,'2026-12-29T04:06:01.852371+00:00');
INSERT INTO "schema_migrations" VALUES(24,'2026-12-29T04:06:01.852901+00:00');
INSERT INTO "schema_migrations" VALUES(25,'2026-12-29T04:06:01.853478+00:00');
INSERT INTO "schema_migrations" VALUES(26,'2026-12-29T04:06:01.854341+00:00');
INSERT INTO "schema_migrations" VALUES(27,'2026-12-29T04:06:01.854941+00:00');
INSERT INTO "schema_migrations" VALUES(28,'2026-12-29T04:06:01.855570+00:00');
INSERT INTO "schema_migrations" VALUES(29,'2026-12-29T04:06:01.855945+00:00');
INSERT INTO "schema_migrations" VALUES(30,'2026-12-29T04:06:01.858727+00:00');
INSERT INTO "schema_migrations" VALUES(31,'2026-12-29T04:06:01.859864+00:00');
INSERT INTO "schema_migrations" VALUES(32,'2026-12-29T04:06:01.860239+00:00');
INSERT INTO "schema_migrations" VALUES(33,'2026-12-29T04:06:01.864008+00:00');
INSERT INTO "schema_migrations" VALUES(34,'2026-12-29T04:06:01.871296+00:00');
INSERT INTO "schema_migrations" VALUES(35,'2026-12-29T04:06:01.876436+00:00');
INSERT INTO "schema_migrations" VALUES(36,'2026-12-29T04:06:01.877425+00:00');
INSERT INTO "schema_migrations" VALUES(37,'2026-12-29T04:06:01.878365+00:00');
INSERT INTO "schema_migrations" VALUES(38,'2026-12-29T04:06:01.879709+00:00');
INSERT INTO "schema_migrations" VALUES(39,'2026-12-29T04:06:01.880705+00:00');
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
INSERT INTO "source_chunks" VALUES('db88777b-07d0-40b6-8052-3a2ef5e3d15a','df397e9e-ab99-4030-99a7-e0b083a1ac71','5d9a2192-1958-4af5-96fa-bc0f8d7bf0e9',1,0,'The library stays open later. Why is it open later?','The library stays open later. Why is it open later?','2026-12-29T04:06:02.046337+00:00','text_recognition','The library stays open later. Why is it open later?',1,1,1,'unknown','page',NULL,NULL,1,NULL,NULL);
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
INSERT INTO "source_operations" VALUES('a8e2dae3-8581-4aa8-ada6-501859bc885c','df397e9e-ab99-4030-99a7-e0b083a1ac71','5d9a2192-1958-4af5-96fa-bc0f8d7bf0e9','succeeded','completed',0,NULL,'2026-12-29T04:06:01.979891+00:00','2026-12-29T04:06:02.046337+00:00',NULL);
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
INSERT INTO "sources" VALUES('5d9a2192-1958-4af5-96fa-bc0f8d7bf0e9','df397e9e-ab99-4030-99a7-e0b083a1ac71','town.pdf','cde104083c749ee2379a62038e81d1d988568354c43bd0f29a593635f784dfe7','app-data\uploads\df397e9e-ab99-4030-99a7-e0b083a1ac71\cde104083c749ee2379a62038e81d1d988568354c43bd0f29a593635f784dfe7.pdf',1,1,'ready','2026-12-29T04:06:01.994859+00:00','text_recognition',3,'test',1,'auto','2026-12-29T04:06:02.046337+00:00','unknown','{"chunks": 1, "counts": {"unknown": 1}, "profile": "unknown"}','pdf',NULL,'not_applicable','not_applicable',NULL,NULL,NULL,NULL,NULL,NULL,'{"engine": {"engine": "text-recognition", "model": "capture-runtime@0.15.0", "digest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "device": "test", "deviceName": null, "elapsedMs": null, "stageMs": null}, "runtime_version": "0.15.0"}');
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
CREATE INDEX idx_practice_answer_looks_project
            ON practice_answer_looks(project_id);
COMMIT;
