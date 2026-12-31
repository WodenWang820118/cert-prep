from __future__ import annotations

from typing import Any

from fastapi.testclient import TestClient

from cert_prep_backend.bootstrap.app import create_app
from cert_prep_backend.platform.config import Settings


def test_status_like_fields_are_documented_as_openapi_enums(tmp_path) -> None:
    openapi = create_app(Settings(data_dir=tmp_path, api_token="contract-token")).openapi()

    source_properties = openapi["components"]["schemas"]["SourceRead"]["properties"]
    assert {"extraction_warnings", "failure_message"} <= source_properties.keys()

    assert _enum_values(openapi, "SourceRead", "status") == [
        "processing",
        "cancel_requested",
        "canceled",
        "ready",
        "no_text_detected",
        "extraction_failed",
        "transcription_failed",
    ]
    assert _enum_values(openapi, "SourceRead", "extraction_method") == [
        "none",
        "text_recognition",
        "transcription",
        "text_layer",
    ]
    assert _enum_values(openapi, "SourceRead", "content_profile") == [
        "unknown",
        "jlpt_vocabulary",
        "jlpt_grouped",
        "mixed",
        "study_material",
    ]
    assert _enum_values(openapi, "ChunkRead", "content_profile") == [
        "unknown",
        "jlpt_vocabulary",
        "jlpt_grouped",
        "mixed",
        "study_material",
    ]
    assert "status" not in openapi["components"]["schemas"]["QuestionRead"]["properties"]
    assert _enum_values(openapi, "QuestionRead", "answer_key_source") == [
        "manual",
        "source",
        "ai_inferred",
    ]
    assert _enum_values(openapi, "QuestionRead", "item_kind") == [
        "unknown",
        "vocabulary_single",
        "grouped_question",
        "about_a_text",
        "word_order",
    ]
    assert _enum_values(openapi, "QuestionGenerateRequest", "strategy") == [
        "deterministic_only",
        "hybrid_reasoning",
    ]
    assert _enum_values(openapi, "PracticeSessionCreate", "mode") == [
        "random_draw",
        "full_source",
        "review_retry",
    ]
    assert _enum_values(openapi, "PracticeSessionRead", "mode") == [
        "random_draw",
        "full_source",
        "review_retry",
    ]
    assert _enum_values(openapi, "PracticeSessionRead", "status") == [
        "active",
        "completed",
        "abandoned",
    ]
    assert _enum_values(openapi, "LLMProviderSelectionRead", "preference") == [
        "auto",
        "ollama",
        "fake",
    ]
    assert _enum_values(openapi, "LLMProviderSelectionRead", "selected_provider") == [
        "ollama",
        "fake",
    ]
    assert _enum_values(openapi, "LLMHealthRead", "execution_mode") == [
        "auto",
        "cpu",
    ]
    assert _enum_values(openapi, "LLMRequirementRead", "kind") == [
        "ollama",
        "ollama_model",
    ]
    assert _enum_values(openapi, "SourceOperationRead", "status") == [
        "queued",
        "running",
        "cancel_requested",
        "canceled",
        "succeeded",
        "failed",
    ]
    assert _enum_values(openapi, "SourceOperationRead", "phase") == [
        "uploading",
        "processing",
        "awaiting_review",
        "transcribing",
        "translating",
        "canceling",
        "committing",
        "canceled",
        "completed",
        "failed",
    ]
    assert _enum_values(openapi, "QuestionGenerationJobRead", "status") == [
        "pending",
        "running",
        "cancel_requested",
        "canceled",
        "succeeded",
        "skipped_provider_unavailable",
        "skipped_missing_model",
        "failed",
    ]
    assert _enum_values(openapi, "ManualQuestionGenerationRead", "status") == [
        "queued",
        "running",
        "cancel_requested",
        "canceled",
        "succeeded",
        "failed",
    ]
    assert _enum_values(openapi, "LLMInstallationRead", "status") == [
        "queued",
        "running",
        "cancel_requested",
        "canceled",
        "waiting_for_user",
        "succeeded",
        "failed",
    ]


def test_source_operation_routes_and_upload_header_are_documented(tmp_path) -> None:
    openapi = create_app(Settings(data_dir=tmp_path, api_token="contract-token")).openapi()
    operation_schema = openapi["components"]["schemas"]["SourceOperationRead"]

    assert set(operation_schema["required"]) == {
        "id",
        "project_id",
        "source_id",
        "status",
        "phase",
        "cancellable",
        "error",
        "created_at",
        "updated_at",
    }
    for field in ("source_id", "error"):
        assert {item.get("type") for item in operation_schema["properties"][field]["anyOf"]} == {
            "string",
            "null",
        }

    assert _response_schema_name(
        openapi,
        "/projects/{project_id}/source-operations/{operation_id}",
        "get",
        200,
    ) == "SourceOperationRead"
    assert _response_schema_name(
        openapi,
        "/projects/{project_id}/source-operations/{operation_id}",
        "delete",
        202,
    ) == "SourceOperationRead"
    assert _response_schema_name(
        openapi,
        "/projects/{project_id}/sources/{source_id}/processing",
        "delete",
        202,
    ) == "SourceOperationRead"
    assert _response_schema_name(
        openapi,
        "/projects/{project_id}/sources/{source_id}/retry",
        "post",
        202,
    ) == "SourceOperationRead"

    for path in (
        "/projects/{project_id}/source-operations/{operation_id}/events",
        "/projects/{project_id}/sources/{source_id}/source-operation/events",
        "/projects/{project_id}/sources/{source_id}/question-jobs/events",
        "/projects/{project_id}/sources/{source_id}/question-generations/{operation_id}/events",
        "/llm/installations/{job_id}/events",
    ):
        assert "text/event-stream" in openapi["paths"][path]["get"]["responses"][
            "200"
        ]["content"]
    assert _response_schema_name(
        openapi,
        "/projects/{project_id}/source-operations/{operation_id}",
        "get",
        404,
    ) == "ApiErrorRead"
    assert _response_schema_name(
        openapi,
        "/projects/{project_id}/source-operations/{operation_id}",
        "delete",
        409,
    ) == "ApiErrorRead"
    assert _response_schema_name(
        openapi,
        "/projects/{project_id}/sources",
        "post",
        503,
    ) == "ApiErrorRead"
    assert _response_schema_name(
        openapi,
        "/projects/{project_id}/sources/{source_id}/retry",
        "post",
        409,
    ) == "ApiErrorRead"
    for path, method in (
        (
            "/projects/{project_id}/source-operations/{operation_id}",
            "get",
        ),
        (
            "/projects/{project_id}/source-operations/{operation_id}",
            "delete",
        ),
        ("/projects/{project_id}/sources", "post"),
        ("/projects/{project_id}/sources/{source_id}/retry", "post"),
    ):
        assert _response_schema_name(openapi, path, method, 422) == "ApiErrorRead"

    upload = openapi["paths"]["/projects/{project_id}/sources"]["post"]
    upload_body_ref = upload["requestBody"]["content"]["multipart/form-data"]["schema"][
        "$ref"
    ]
    upload_body = _resolve_ref(openapi, upload_body_ref)
    assert upload_body["properties"]["file"]["description"] == (
        "A PDF, PNG, JPEG/JPG, static WebP, MP3, WAV, or M4A source file."
    )
    header = next(
        parameter
        for parameter in upload["parameters"]
        if parameter["name"] == "X-Cert-Prep-Operation-Id"
    )
    header_schema = next(
        item for item in header["schema"]["anyOf"] if item.get("type") == "string"
    )
    assert header["in"] == "header"
    assert header["required"] is False
    assert header_schema["minLength"] == 1
    assert header_schema["maxLength"] == 128
    assert header_schema["pattern"] == "^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$"

    audio_source = openapi["paths"][
        "/projects/{project_id}/sources/{source_id}/audio"
    ]["get"]
    binary_schema = audio_source["responses"]["200"]["content"][
        "application/octet-stream"
    ]["schema"]
    assert binary_schema == {"type": "string", "format": "binary"}
    assert _response_schema_name(
        openapi,
        "/projects/{project_id}/sources/{source_id}/audio",
        "get",
        409,
    ) == "ApiErrorRead"


def test_operation_id_validation_uses_the_documented_error_envelope(tmp_path) -> None:
    app = create_app(Settings(data_dir=tmp_path, api_token="contract-token"))
    auth_headers = {"Authorization": "Bearer contract-token"}

    with TestClient(app) as client:
        invalid_path = client.get(
            "/projects/project-id/source-operations/!invalid",
            headers=auth_headers,
        )
        invalid_header = client.post(
            "/projects/project-id/sources/document-id/retry",
            headers={
                **auth_headers,
                "X-Cert-Prep-Operation-Id": "!invalid",
            },
        )

    for response in (invalid_path, invalid_header):
        assert response.status_code == 422
        payload = response.json()
        assert payload["code"] == "validation_error"
        assert payload["message"] == "Request validation failed."
        assert payload["details"]["errors"]


def test_practice_session_conflicts_are_documented(tmp_path) -> None:
    openapi = create_app(Settings(data_dir=tmp_path, api_token="contract-token")).openapi()

    assert _response_schema_name(openapi, "/projects/{project_id}/practice-sessions", "post", 409) == (
        "ApiErrorRead"
    )
    assert _response_schema_name(
        openapi,
        "/projects/{project_id}/practice-sessions/{session_id}/abandon",
        "post",
        409,
    ) == "ApiErrorRead"
    assert _response_schema_name(
        openapi,
        "/projects/{project_id}/practice-sessions/{session_id}/attempts",
        "post",
        409,
    ) == "ApiErrorRead"


def test_a_look_at_an_answer_returns_a_mistake_and_an_answer_names_its_effect(tmp_path) -> None:
    openapi = create_app(Settings(data_dir=tmp_path, api_token="contract-token")).openapi()

    assert _response_schema_name(
        openapi,
        "/projects/{project_id}/wrong-answers/{attempt_id}/show-correct-answer",
        "post",
        200,
    ) == "WrongAnswerRead"
    assert _enum_values(openapi, "ReviewedAnswerRead", "effect") == [
        "new_mistake",
        "started_over",
        "counted",
        "cleared",
        "not_due",
        "choice_removed",
        "answer_seen",
    ]


def test_an_edit_takes_null_only_for_what_a_question_can_be_without(tmp_path) -> None:
    openapi = create_app(Settings(data_dir=tmp_path, api_token="contract-token")).openapi()
    schemas = openapi["components"]["schemas"]

    def nullable(schema: str) -> set[str]:
        return {
            name
            for name, field in schemas[schema]["properties"].items()
            if {"type": "null"} in field.get("anyOf", [])
        }

    assert "required" not in schemas["QuestionUpdate"]
    editable = schemas["QuestionUpdate"]["properties"].keys()
    assert nullable("QuestionUpdate") == nullable("QuestionRead") & editable


def test_question_job_effective_attribution_is_required_and_nullable(tmp_path) -> None:
    openapi = create_app(Settings(data_dir=tmp_path, api_token="contract-token")).openapi()
    schema = openapi["components"]["schemas"]["QuestionGenerationJobRead"]

    attribution_fields = {
        "effective_provider",
        "effective_model",
        "fallback_reason",
    }
    assert attribution_fields | {"provider", "model"} <= set(schema["required"])
    for field in attribution_fields:
        assert {item.get("type") for item in schema["properties"][field]["anyOf"]} == {
            "string",
            "null",
        }


def test_commit_started_at_is_optional_and_nullable_for_durable_jobs(tmp_path) -> None:
    openapi = create_app(Settings(data_dir=tmp_path, api_token="contract-token")).openapi()

    for schema_name in (
        "ManualQuestionGenerationRead",
        "LLMInstallationRead",
    ):
        schema = openapi["components"]["schemas"][schema_name]
        assert "commit_started_at" not in schema.get("required", [])
        assert {
            item.get("type")
            for item in schema["properties"]["commit_started_at"]["anyOf"]
        } == {"string", "null"}


def test_capture_ocr_summary_contract_is_named_discriminated_and_privacy_safe(
    tmp_path,
) -> None:
    openapi = create_app(Settings(data_dir=tmp_path, api_token="contract-token")).openapi()
    path = "/projects/{project_id}/capture-reviews/{capture_id}/ocr-summary"
    operation = openapi["paths"][path]["get"]

    assert operation["tags"] == ["capture-reviews"]
    assert operation["operationId"] == (
        "get_capture_ocr_summary_projects__project_id__capture_reviews"
        "__capture_id__ocr_summary_get"
    )
    assert _response_schema_name(openapi, path, "get", 200) == "CaptureOcrSummaryRead"
    for status_code in (404, 409, 410, 502, 503):
        assert _response_schema_name(openapi, path, "get", status_code) == "ApiErrorRead"

    summary = openapi["components"]["schemas"]["CaptureOcrSummaryRead"]
    assert set(summary["required"]) == {
        "projectionSchemaVersion",
        "captureId",
        "status",
        "pageCount",
        "pages",
        "provenance",
        "failure",
    }
    assert summary["properties"]["projectionSchemaVersion"]["const"] == 3
    assert summary["properties"]["provenance"]["$ref"].endswith(
        "/CaptureOcrProvenanceRead"
    )

    page = openapi["components"]["schemas"]["CaptureOcrPageSummaryRead"]
    assert set(page["properties"]) == {
        "page",
        "status",
        "normalizedCharCount",
        "boxCount",
        "confidence",
        "failure",
    }
    failure = openapi["components"]["schemas"]["CaptureOcrFailureRead"]
    assert set(failure["properties"]) == {"code", "retryable"}
    assert set(failure["required"]) == {"code", "retryable"}

    provenance = openapi["components"]["schemas"]["CaptureOcrProvenanceRead"]
    assert provenance["discriminator"]["propertyName"] == "status"
    assert set(provenance["discriminator"]["mapping"]) == {
        "resolved",
        "unavailable",
    }
    assert {
        item["$ref"].rsplit("/", 1)[-1] for item in provenance["oneOf"]
    } == {
        "CaptureOcrResolvedProvenanceRead",
        "CaptureOcrUnavailableProvenanceRead",
    }
    assert (
        openapi["components"]["schemas"]["CaptureOcrResolvedProvenanceRead"]
        ["properties"]["status"]["const"]
        == "resolved"
    )
    assert (
        openapi["components"]["schemas"]["CaptureOcrUnavailableProvenanceRead"]
        ["properties"]["status"]["const"]
        == "unavailable"
    )

    # The OCR engine's name is a constant, not recognized text.
    serialized_components = (
        str(
            {
                name: schema
                for name, schema in openapi["components"]["schemas"].items()
                if name.startswith("CaptureOcr")
            }
        )
        .lower()
        .replace("'const': 'text-recognition'", "")
    )
    for forbidden in (
        "raw",
        "text",
        "polygon",
        "filename",
        "path",
        "runtimeid",
        "token",
        "warning",
        "message",
        "stage",
    ):
        assert forbidden not in serialized_components


def _enum_values(openapi: dict[str, Any], schema_name: str, property_name: str) -> list[str]:
    schema = openapi["components"]["schemas"][schema_name]["properties"][property_name]
    if "$ref" in schema:
        schema = _resolve_ref(openapi, schema["$ref"])
    if "anyOf" in schema:
        enum_schema = next(
            item for item in schema["anyOf"] if "$ref" in item or "enum" in item
        )
        schema = _resolve_ref(openapi, enum_schema["$ref"]) if "$ref" in enum_schema else enum_schema
    return schema["enum"]


def _resolve_ref(openapi: dict[str, Any], ref: str) -> dict[str, Any]:
    schema_name = ref.rsplit("/", 1)[-1]
    return openapi["components"]["schemas"][schema_name]


def _response_schema_name(
    openapi: dict[str, Any],
    path: str,
    method: str,
    status_code: int,
) -> str:
    schema = openapi["paths"][path][method]["responses"][str(status_code)]["content"][
        "application/json"
    ]["schema"]
    return schema["$ref"].rsplit("/", 1)[-1]
