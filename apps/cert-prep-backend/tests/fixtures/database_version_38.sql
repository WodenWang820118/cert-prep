BEGIN TRANSACTION;
CREATE TABLE app_metadata (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
INSERT INTO "app_metadata" VALUES('schema_name','cert-prep-backend','2026-12-29 00:47:55');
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
        , choice_removed INTEGER
            CHECK (choice_removed IN (0, 1)));
INSERT INTO "practice_attempts" VALUES('6a313848-d43e-4db0-aac2-e79f8b1a5369','17d3a279-cb05-4e65-ab0e-13f7d00fdf41','daa65ce9-f552-41d0-848d-19090a6069c7','aa2d7d91-aa83-4544-9b2e-3ff87d445b3f','Allow unrestricted access',0,'2026-12-01T12:00:00+00:00',0);
INSERT INTO "practice_attempts" VALUES('9f449bd3-8622-4767-97f1-e97e6720635c','17d3a279-cb05-4e65-ab0e-13f7d00fdf41','daa65ce9-f552-41d0-848d-19090a6069c7','88b874c2-307c-45e7-8e9f-cc49a4ed4f29','Allow unrestricted access',0,'2026-12-01T12:01:00+00:00',0);
INSERT INTO "practice_attempts" VALUES('edee3cc1-cad2-4edb-888f-af9888c41bad','17d3a279-cb05-4e65-ab0e-13f7d00fdf41','daa65ce9-f552-41d0-848d-19090a6069c7','969def04-91a8-48a1-a19b-0bbbff6edee0','Allow unrestricted access',0,'2026-12-01T12:02:00+00:00',0);
INSERT INTO "practice_attempts" VALUES('0f60b579-11d5-40cb-a3fd-6f0ea7ae3301','17d3a279-cb05-4e65-ab0e-13f7d00fdf41','daa65ce9-f552-41d0-848d-19090a6069c7','10716be3-39f3-4395-8e36-b03aaa755d9a','Allow unrestricted access',0,'2026-12-01T12:03:00+00:00',0);
INSERT INTO "practice_attempts" VALUES('a4d95661-ef81-459f-864c-1e142e713bde','17d3a279-cb05-4e65-ab0e-13f7d00fdf41','daa65ce9-f552-41d0-848d-19090a6069c7','aa2d7d91-aa83-4544-9b2e-3ff87d445b3f','Use least privilege',1,'2026-12-02T12:00:00+00:00',1);
INSERT INTO "practice_attempts" VALUES('cc2d5af1-0504-43c0-b3d7-363ea20a8548','17d3a279-cb05-4e65-ab0e-13f7d00fdf41','daa65ce9-f552-41d0-848d-19090a6069c7','aa2d7d91-aa83-4544-9b2e-3ff87d445b3f','Use least privilege',1,'2026-12-02T12:05:00+00:00',0);
INSERT INTO "practice_attempts" VALUES('9957e16b-d109-46af-b8f5-8d008aa4abcb','17d3a279-cb05-4e65-ab0e-13f7d00fdf41','daa65ce9-f552-41d0-848d-19090a6069c7','88b874c2-307c-45e7-8e9f-cc49a4ed4f29','Use least privilege',1,'2026-12-02T12:10:00+00:00',1);
INSERT INTO "practice_attempts" VALUES('01a2db4e-3e9d-429c-a0b2-6f7dee3eb1c1','17d3a279-cb05-4e65-ab0e-13f7d00fdf41','daa65ce9-f552-41d0-848d-19090a6069c7','88b874c2-307c-45e7-8e9f-cc49a4ed4f29','Use least privilege',1,'2026-12-02T12:11:00+00:00',0);
INSERT INTO "practice_attempts" VALUES('be5b5b26-13f0-4d0c-9742-93b45075293b','17d3a279-cb05-4e65-ab0e-13f7d00fdf41','daa65ce9-f552-41d0-848d-19090a6069c7','10716be3-39f3-4395-8e36-b03aaa755d9a','Use least privilege',1,'2026-12-02T12:20:00+00:00',0);
INSERT INTO "practice_attempts" VALUES('c6c77fc4-d8d5-4d97-8bf1-4596880a8984','17d3a279-cb05-4e65-ab0e-13f7d00fdf41','daa65ce9-f552-41d0-848d-19090a6069c7','969def04-91a8-48a1-a19b-0bbbff6edee0','Use least privilege',1,'2026-12-03T12:00:00+00:00',1);
INSERT INTO "practice_attempts" VALUES('31f6d359-6fbf-4a0c-9e15-9e8c798ea7c3','17d3a279-cb05-4e65-ab0e-13f7d00fdf41','daa65ce9-f552-41d0-848d-19090a6069c7','88b874c2-307c-45e7-8e9f-cc49a4ed4f29','Use least privilege',1,'2026-12-05T12:00:00+00:00',1);
INSERT INTO "practice_attempts" VALUES('a8753084-4b14-432c-9b22-9784de4e53d6','17d3a279-cb05-4e65-ab0e-13f7d00fdf41','daa65ce9-f552-41d0-848d-19090a6069c7','88b874c2-307c-45e7-8e9f-cc49a4ed4f29','Use least privilege',1,'2026-12-05T12:01:00+00:00',0);
INSERT INTO "practice_attempts" VALUES('a48621a0-d9aa-4b3c-a040-707af272e0be','17d3a279-cb05-4e65-ab0e-13f7d00fdf41','daa65ce9-f552-41d0-848d-19090a6069c7','88b874c2-307c-45e7-8e9f-cc49a4ed4f29','Use least privilege',1,'2026-12-12T12:00:00+00:00',1);
INSERT INTO "practice_attempts" VALUES('917a6931-cd7c-400a-ac43-5703a421592b','17d3a279-cb05-4e65-ab0e-13f7d00fdf41','daa65ce9-f552-41d0-848d-19090a6069c7','88b874c2-307c-45e7-8e9f-cc49a4ed4f29','Use least privilege',1,'2026-12-12T12:01:00+00:00',0);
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
INSERT INTO "practice_session_questions" VALUES('17d3a279-cb05-4e65-ab0e-13f7d00fdf41','daa65ce9-f552-41d0-848d-19090a6069c7','21b0dcd9-2130-46fa-9945-6eb2aed71a8d',0,'Never answered?','["Use least privilege", "Allow unrestricted access"]','Use least privilege','The document says permissions should remain scoped.',1,'Least privilege keeps cloud permissions scoped.','2026-12-29T00:47:56.005234+00:00','150f41fa-444f-4ec1-bcd9-9715aaf37e46',NULL,NULL,'learner');
INSERT INTO "practice_session_questions" VALUES('17d3a279-cb05-4e65-ab0e-13f7d00fdf41','daa65ce9-f552-41d0-848d-19090a6069c7','10716be3-39f3-4395-8e36-b03aaa755d9a',1,'Right once?','["Use least privilege", "Allow unrestricted access"]','Use least privilege','The document says permissions should remain scoped.',1,'Least privilege keeps cloud permissions scoped.','2026-12-29T00:47:56.005234+00:00','150f41fa-444f-4ec1-bcd9-9715aaf37e46',NULL,NULL,'learner');
INSERT INTO "practice_session_questions" VALUES('17d3a279-cb05-4e65-ab0e-13f7d00fdf41','daa65ce9-f552-41d0-848d-19090a6069c7','aa2d7d91-aa83-4544-9b2e-3ff87d445b3f',2,'Counted after help on the same day?','["Use least privilege", "Allow unrestricted access"]','Use least privilege','The document says permissions should remain scoped.',1,'Least privilege keeps cloud permissions scoped.','2026-12-29T00:47:56.005234+00:00','150f41fa-444f-4ec1-bcd9-9715aaf37e46',NULL,NULL,'learner');
INSERT INTO "practice_session_questions" VALUES('17d3a279-cb05-4e65-ab0e-13f7d00fdf41','daa65ce9-f552-41d0-848d-19090a6069c7','969def04-91a8-48a1-a19b-0bbbff6edee0',3,'Helped and still due?','["Use least privilege", "Allow unrestricted access"]','Use least privilege','The document says permissions should remain scoped.',1,'Least privilege keeps cloud permissions scoped.','2026-12-29T00:47:56.005234+00:00','150f41fa-444f-4ec1-bcd9-9715aaf37e46',NULL,NULL,'learner');
INSERT INTO "practice_session_questions" VALUES('17d3a279-cb05-4e65-ab0e-13f7d00fdf41','daa65ce9-f552-41d0-848d-19090a6069c7','88b874c2-307c-45e7-8e9f-cc49a4ed4f29',4,'Cleared after help on the same day?','["Use least privilege", "Allow unrestricted access"]','Use least privilege','The document says permissions should remain scoped.',1,'Least privilege keeps cloud permissions scoped.','2026-12-29T00:47:56.005234+00:00','150f41fa-444f-4ec1-bcd9-9715aaf37e46',NULL,NULL,'learner');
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
INSERT INTO "practice_sessions" VALUES('17d3a279-cb05-4e65-ab0e-13f7d00fdf41','daa65ce9-f552-41d0-848d-19090a6069c7','["21b0dcd9-2130-46fa-9945-6eb2aed71a8d", "10716be3-39f3-4395-8e36-b03aaa755d9a", "aa2d7d91-aa83-4544-9b2e-3ff87d445b3f", "969def04-91a8-48a1-a19b-0bbbff6edee0", "88b874c2-307c-45e7-8e9f-cc49a4ed4f29"]','active','2026-12-29T00:47:56.005234+00:00',NULL,'random_draw',NULL,100,1,NULL);
CREATE TABLE projects (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
INSERT INTO "projects" VALUES('daa65ce9-f552-41d0-848d-19090a6069c7','Azure','','2026-12-29T00:47:55.727230+00:00','2026-12-29T00:47:55.727230+00:00');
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
INSERT INTO "questions" VALUES('aa2d7d91-aa83-4544-9b2e-3ff87d445b3f','daa65ce9-f552-41d0-848d-19090a6069c7','150f41fa-444f-4ec1-bcd9-9715aaf37e46','808f1016-4ac3-4a8f-9e73-2209ee9dfb9a','Counted after help on the same day?','["Use least privilege", "Allow unrestricted access"]','Use least privilege','manual','The document says permissions should remain scoped.',1,'page',NULL,NULL,'Least privilege keeps cloud permissions scoped.',NULL,NULL,NULL,'vocabulary_single',NULL,NULL,'2026-12-29T00:47:55.906885+00:00','2026-12-29T00:47:55.906885+00:00','learner');
INSERT INTO "questions" VALUES('88b874c2-307c-45e7-8e9f-cc49a4ed4f29','daa65ce9-f552-41d0-848d-19090a6069c7','150f41fa-444f-4ec1-bcd9-9715aaf37e46','808f1016-4ac3-4a8f-9e73-2209ee9dfb9a','Cleared after help on the same day?','["Use least privilege", "Allow unrestricted access"]','Use least privilege','manual','The document says permissions should remain scoped.',1,'page',NULL,NULL,'Least privilege keeps cloud permissions scoped.',NULL,NULL,NULL,'vocabulary_single',NULL,NULL,'2026-12-29T00:47:55.929816+00:00','2026-12-29T00:47:55.929816+00:00','learner');
INSERT INTO "questions" VALUES('969def04-91a8-48a1-a19b-0bbbff6edee0','daa65ce9-f552-41d0-848d-19090a6069c7','150f41fa-444f-4ec1-bcd9-9715aaf37e46','808f1016-4ac3-4a8f-9e73-2209ee9dfb9a','Helped and still due?','["Use least privilege", "Allow unrestricted access"]','Use least privilege','manual','The document says permissions should remain scoped.',1,'page',NULL,NULL,'Least privilege keeps cloud permissions scoped.',NULL,NULL,NULL,'vocabulary_single',NULL,NULL,'2026-12-29T00:47:55.951219+00:00','2026-12-29T00:47:55.951219+00:00','learner');
INSERT INTO "questions" VALUES('10716be3-39f3-4395-8e36-b03aaa755d9a','daa65ce9-f552-41d0-848d-19090a6069c7','150f41fa-444f-4ec1-bcd9-9715aaf37e46','808f1016-4ac3-4a8f-9e73-2209ee9dfb9a','Right once?','["Use least privilege", "Allow unrestricted access"]','Use least privilege','manual','The document says permissions should remain scoped.',1,'page',NULL,NULL,'Least privilege keeps cloud permissions scoped.',NULL,NULL,NULL,'vocabulary_single',NULL,NULL,'2026-12-29T00:47:55.969121+00:00','2026-12-29T00:47:55.969121+00:00','learner');
INSERT INTO "questions" VALUES('21b0dcd9-2130-46fa-9945-6eb2aed71a8d','daa65ce9-f552-41d0-848d-19090a6069c7','150f41fa-444f-4ec1-bcd9-9715aaf37e46','808f1016-4ac3-4a8f-9e73-2209ee9dfb9a','Never answered?','["Use least privilege", "Allow unrestricted access"]','Use least privilege','manual','The document says permissions should remain scoped.',1,'page',NULL,NULL,'Least privilege keeps cloud permissions scoped.',NULL,NULL,NULL,'vocabulary_single',NULL,NULL,'2026-12-29T00:47:55.988146+00:00','2026-12-29T00:47:55.988146+00:00','learner');
CREATE TABLE schema_migrations (
                        version INTEGER PRIMARY KEY,
                        applied_at TEXT NOT NULL
                    );
INSERT INTO "schema_migrations" VALUES(1,'2026-12-29T00:47:55.615081+00:00');
INSERT INTO "schema_migrations" VALUES(2,'2026-12-29T00:47:55.615680+00:00');
INSERT INTO "schema_migrations" VALUES(3,'2026-12-29T00:47:55.616248+00:00');
INSERT INTO "schema_migrations" VALUES(4,'2026-12-29T00:47:55.617077+00:00');
INSERT INTO "schema_migrations" VALUES(5,'2026-12-29T00:47:55.617791+00:00');
INSERT INTO "schema_migrations" VALUES(6,'2026-12-29T00:47:55.618676+00:00');
INSERT INTO "schema_migrations" VALUES(7,'2026-12-29T00:47:55.619415+00:00');
INSERT INTO "schema_migrations" VALUES(8,'2026-12-29T00:47:55.619923+00:00');
INSERT INTO "schema_migrations" VALUES(9,'2026-12-29T00:47:55.621526+00:00');
INSERT INTO "schema_migrations" VALUES(10,'2026-12-29T00:47:55.622747+00:00');
INSERT INTO "schema_migrations" VALUES(11,'2026-12-29T00:47:55.623452+00:00');
INSERT INTO "schema_migrations" VALUES(12,'2026-12-29T00:47:55.624022+00:00');
INSERT INTO "schema_migrations" VALUES(13,'2026-12-29T00:47:55.624502+00:00');
INSERT INTO "schema_migrations" VALUES(14,'2026-12-29T00:47:55.625121+00:00');
INSERT INTO "schema_migrations" VALUES(15,'2026-12-29T00:47:55.626153+00:00');
INSERT INTO "schema_migrations" VALUES(16,'2026-12-29T00:47:55.626871+00:00');
INSERT INTO "schema_migrations" VALUES(17,'2026-12-29T00:47:55.627280+00:00');
INSERT INTO "schema_migrations" VALUES(18,'2026-12-29T00:47:55.628138+00:00');
INSERT INTO "schema_migrations" VALUES(19,'2026-12-29T00:47:55.629048+00:00');
INSERT INTO "schema_migrations" VALUES(20,'2026-12-29T00:47:55.629595+00:00');
INSERT INTO "schema_migrations" VALUES(21,'2026-12-29T00:47:55.630991+00:00');
INSERT INTO "schema_migrations" VALUES(22,'2026-12-29T00:47:55.632220+00:00');
INSERT INTO "schema_migrations" VALUES(23,'2026-12-29T00:47:55.635702+00:00');
INSERT INTO "schema_migrations" VALUES(24,'2026-12-29T00:47:55.636206+00:00');
INSERT INTO "schema_migrations" VALUES(25,'2026-12-29T00:47:55.636718+00:00');
INSERT INTO "schema_migrations" VALUES(26,'2026-12-29T00:47:55.637593+00:00');
INSERT INTO "schema_migrations" VALUES(27,'2026-12-29T00:47:55.639092+00:00');
INSERT INTO "schema_migrations" VALUES(28,'2026-12-29T00:47:55.640449+00:00');
INSERT INTO "schema_migrations" VALUES(29,'2026-12-29T00:47:55.641091+00:00');
INSERT INTO "schema_migrations" VALUES(30,'2026-12-29T00:47:55.644877+00:00');
INSERT INTO "schema_migrations" VALUES(31,'2026-12-29T00:47:55.647137+00:00');
INSERT INTO "schema_migrations" VALUES(32,'2026-12-29T00:47:55.647747+00:00');
INSERT INTO "schema_migrations" VALUES(33,'2026-12-29T00:47:55.651726+00:00');
INSERT INTO "schema_migrations" VALUES(34,'2026-12-29T00:47:55.658848+00:00');
INSERT INTO "schema_migrations" VALUES(35,'2026-12-29T00:47:55.663581+00:00');
INSERT INTO "schema_migrations" VALUES(36,'2026-12-29T00:47:55.664848+00:00');
INSERT INTO "schema_migrations" VALUES(37,'2026-12-29T00:47:55.665803+00:00');
INSERT INTO "schema_migrations" VALUES(38,'2026-12-29T00:47:55.667391+00:00');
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
INSERT INTO "source_chunks" VALUES('808f1016-4ac3-4a8f-9e73-2209ee9dfb9a','daa65ce9-f552-41d0-848d-19090a6069c7','150f41fa-444f-4ec1-bcd9-9715aaf37e46',1,0,'Least privilege keeps cloud permissions scoped.','Least privilege keeps cloud permissions scoped.','2026-12-29T00:47:55.866205+00:00','text_recognition','Least privilege keeps cloud permissions scoped.',1,1,1,'unknown','page',NULL,NULL,1,NULL,NULL);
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
INSERT INTO "source_operations" VALUES('4aa3d7c3-44e9-48e3-add2-b12fef802337','daa65ce9-f552-41d0-848d-19090a6069c7','150f41fa-444f-4ec1-bcd9-9715aaf37e46','succeeded','completed',0,NULL,'2026-12-29T00:47:55.760071+00:00','2026-12-29T00:47:55.866205+00:00',NULL);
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
INSERT INTO "sources" VALUES('150f41fa-444f-4ec1-bcd9-9715aaf37e46','daa65ce9-f552-41d0-848d-19090a6069c7','azure.pdf','a5331fa68ead840c6f30bae848e5d0744f8d550ec6be7fed03dc6b6b0ac26b44','data\uploads\daa65ce9-f552-41d0-848d-19090a6069c7\a5331fa68ead840c6f30bae848e5d0744f8d550ec6be7fed03dc6b6b0ac26b44.pdf',1,1,'ready','2026-12-29T00:47:55.779730+00:00','text_recognition',5,'test',1,'auto','2026-12-29T00:47:55.866205+00:00','unknown','{"chunks": 1, "counts": {"unknown": 1}, "profile": "unknown"}','pdf',NULL,'not_applicable','not_applicable',NULL,NULL,NULL,NULL,NULL,NULL,'{"engine": {"engine": "text-recognition", "model": "capture-runtime@0.15.0", "digest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "device": "test", "deviceName": null, "elapsedMs": null, "stageMs": null}, "runtime_version": "0.15.0"}');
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
