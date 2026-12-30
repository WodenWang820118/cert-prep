BEGIN TRANSACTION;
CREATE TABLE app_metadata (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
INSERT INTO "app_metadata" VALUES('schema_name','cert-prep-backend','2026-12-30 03:36:11');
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
INSERT INTO "manual_question_generations" VALUES('13daadfc-8ae9-4bd2-be0a-ce8e15cb541d','34d7e6f7-57e9-466d-ac11-44262b9c2133','be299b11-cd29-4da6-805c-d30b7ec62749',5,'hybrid_reasoning','succeeded','completed',0,'ollama','qwen3.5:4b','ollama','qwen3.5:4b',NULL,1,'[]',NULL,'2026-12-30T03:36:11.344491+00:00','2026-12-30T03:36:11.320583+00:00','2026-12-30T03:36:11.351276+00:00');
INSERT INTO "manual_question_generations" VALUES('interrupted','34d7e6f7-57e9-466d-ac11-44262b9c2133','be299b11-cd29-4da6-805c-d30b7ec62749',5,'hybrid_reasoning','running','generating',1,'ollama','qwen3.5:4b',NULL,NULL,NULL,0,'[]',NULL,NULL,'2026-12-30T04:00:00+00:00','2026-12-30T04:00:01+00:00');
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
            CHECK (rationale_origin IN ('model', 'dictionary', 'learner')), passage TEXT,
            PRIMARY KEY (session_id, question_id)
        );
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
CREATE TABLE projects (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
INSERT INTO "projects" VALUES('34d7e6f7-57e9-466d-ac11-44262b9c2133','Lamps','','2026-12-30T03:36:11.237020+00:00','2026-12-30T03:36:11.237020+00:00');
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
            CHECK (rationale_origin IN ('model', 'dictionary', 'learner')), passage TEXT);
INSERT INTO "questions" VALUES('e0ab8fb3-72ce-4dc5-a350-0da85873c3a4','34d7e6f7-57e9-466d-ac11-44262b9c2133','be299b11-cd29-4da6-805c-d30b7ec62749','50ed2770-a861-497e-a4f8-26de2e921ad2','Which lamp is on the shelf?','["alpha", "beta", "gamma", "delta"]','alpha','ai_inferred','It says so.',1,'page',NULL,NULL,'Choose one. Which lamp is on the shelf? alpha | beta | gamma | delta',0.9,10001,NULL,'unknown',NULL,NULL,'2026-12-30T03:36:11.350491+00:00','2026-12-30T03:36:11.350491+00:00','model',NULL);
CREATE TABLE schema_migrations (
                        version INTEGER PRIMARY KEY,
                        applied_at TEXT NOT NULL
                    );
INSERT INTO "schema_migrations" VALUES(1,'2026-12-30T03:36:11.095006+00:00');
INSERT INTO "schema_migrations" VALUES(2,'2026-12-30T03:36:11.095910+00:00');
INSERT INTO "schema_migrations" VALUES(3,'2026-12-30T03:36:11.096623+00:00');
INSERT INTO "schema_migrations" VALUES(4,'2026-12-30T03:36:11.097633+00:00');
INSERT INTO "schema_migrations" VALUES(5,'2026-12-30T03:36:11.098444+00:00');
INSERT INTO "schema_migrations" VALUES(6,'2026-12-30T03:36:11.099608+00:00');
INSERT INTO "schema_migrations" VALUES(7,'2026-12-30T03:36:11.100595+00:00');
INSERT INTO "schema_migrations" VALUES(8,'2026-12-30T03:36:11.101525+00:00');
INSERT INTO "schema_migrations" VALUES(9,'2026-12-30T03:36:11.103728+00:00');
INSERT INTO "schema_migrations" VALUES(10,'2026-12-30T03:36:11.105125+00:00');
INSERT INTO "schema_migrations" VALUES(11,'2026-12-30T03:36:11.106220+00:00');
INSERT INTO "schema_migrations" VALUES(12,'2026-12-30T03:36:11.107212+00:00');
INSERT INTO "schema_migrations" VALUES(13,'2026-12-30T03:36:11.107750+00:00');
INSERT INTO "schema_migrations" VALUES(14,'2026-12-30T03:36:11.108421+00:00');
INSERT INTO "schema_migrations" VALUES(15,'2026-12-30T03:36:11.109122+00:00');
INSERT INTO "schema_migrations" VALUES(16,'2026-12-30T03:36:11.109927+00:00');
INSERT INTO "schema_migrations" VALUES(17,'2026-12-30T03:36:11.110613+00:00');
INSERT INTO "schema_migrations" VALUES(18,'2026-12-30T03:36:11.111868+00:00');
INSERT INTO "schema_migrations" VALUES(19,'2026-12-30T03:36:11.112436+00:00');
INSERT INTO "schema_migrations" VALUES(20,'2026-12-30T03:36:11.113036+00:00');
INSERT INTO "schema_migrations" VALUES(21,'2026-12-30T03:36:11.114214+00:00');
INSERT INTO "schema_migrations" VALUES(22,'2026-12-30T03:36:11.115646+00:00');
INSERT INTO "schema_migrations" VALUES(23,'2026-12-30T03:36:11.119911+00:00');
INSERT INTO "schema_migrations" VALUES(24,'2026-12-30T03:36:11.120499+00:00');
INSERT INTO "schema_migrations" VALUES(25,'2026-12-30T03:36:11.120965+00:00');
INSERT INTO "schema_migrations" VALUES(26,'2026-12-30T03:36:11.121924+00:00');
INSERT INTO "schema_migrations" VALUES(27,'2026-12-30T03:36:11.122569+00:00');
INSERT INTO "schema_migrations" VALUES(28,'2026-12-30T03:36:11.123295+00:00');
INSERT INTO "schema_migrations" VALUES(29,'2026-12-30T03:36:11.123717+00:00');
INSERT INTO "schema_migrations" VALUES(30,'2026-12-30T03:36:11.126691+00:00');
INSERT INTO "schema_migrations" VALUES(31,'2026-12-30T03:36:11.127876+00:00');
INSERT INTO "schema_migrations" VALUES(32,'2026-12-30T03:36:11.128492+00:00');
INSERT INTO "schema_migrations" VALUES(33,'2026-12-30T03:36:11.132667+00:00');
INSERT INTO "schema_migrations" VALUES(34,'2026-12-30T03:36:11.139869+00:00');
INSERT INTO "schema_migrations" VALUES(35,'2026-12-30T03:36:11.145304+00:00');
INSERT INTO "schema_migrations" VALUES(36,'2026-12-30T03:36:11.146596+00:00');
INSERT INTO "schema_migrations" VALUES(37,'2026-12-30T03:36:11.148288+00:00');
INSERT INTO "schema_migrations" VALUES(38,'2026-12-30T03:36:11.150382+00:00');
INSERT INTO "schema_migrations" VALUES(39,'2026-12-30T03:36:11.151303+00:00');
INSERT INTO "schema_migrations" VALUES(40,'2026-12-30T03:36:11.152533+00:00');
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
INSERT INTO "source_chunks" VALUES('50ed2770-a861-497e-a4f8-26de2e921ad2','34d7e6f7-57e9-466d-ac11-44262b9c2133','be299b11-cd29-4da6-805c-d30b7ec62749',1,0,'Choose one. Which lamp is on the shelf? alpha | beta | gamma | delta','Choose one. Which lamp is on the shelf? alpha | beta | gamma | delta','2026-12-30T03:36:11.295257+00:00','text_recognition','Choose one. Which lamp is on the shelf? alpha | beta | gamma | delta',1,1,1,'unknown','page',NULL,NULL,1,NULL,NULL);
INSERT INTO "source_chunks" VALUES('158b95f8-1c24-47af-a43e-ed721b2ef2c2','34d7e6f7-57e9-466d-ac11-44262b9c2133','be299b11-cd29-4da6-805c-d30b7ec62749',2,1,'Choose one. This page of a menu is torn.','Choose one. This page of a menu is torn.','2026-12-30T03:36:11.295257+00:00','text_recognition','Choose one. This page of a menu is torn.',1,1,1,'unknown','page',NULL,NULL,1,NULL,NULL);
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
INSERT INTO "source_operations" VALUES('fa7adecc-3b0e-4256-8a89-ef22ed1e3e07','34d7e6f7-57e9-466d-ac11-44262b9c2133','be299b11-cd29-4da6-805c-d30b7ec62749','succeeded','completed',0,NULL,'2026-12-30T03:36:11.265897+00:00','2026-12-30T03:36:11.295257+00:00',NULL);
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
INSERT INTO "sources" VALUES('be299b11-cd29-4da6-805c-d30b7ec62749','34d7e6f7-57e9-466d-ac11-44262b9c2133','lamps.pdf','b2ca8acb126f7bb61e2962ecff09c47d32ecd082e965a2aeee62825e671b5578','app-data\uploads\34d7e6f7-57e9-466d-ac11-44262b9c2133\b2ca8acb126f7bb61e2962ecff09c47d32ecd082e965a2aeee62825e671b5578.pdf',1,1,'ready','2026-12-30T03:36:11.279990+00:00','text_recognition',1,'test',2,'auto','2026-12-30T03:36:11.351235+00:00','unknown','{"chunks": 2, "counts": {"unknown": 2}, "profile": "unknown"}','pdf',NULL,'not_applicable','not_applicable',NULL,NULL,NULL,NULL,NULL,NULL,'{"engine": {"engine": "text-recognition", "model": "capture-runtime@0.15.0", "digest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "device": "test", "deviceName": null, "elapsedMs": null, "stageMs": null}, "runtime_version": "0.15.0"}');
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
