"""HTTP endpoints of the Source Library: sources, their chunks and their operations.

The endpoints convert DTOs and errors only; importing, retrying and the other rules run in
source_library.application.
"""

from __future__ import annotations

from dataclasses import asdict
from typing import Annotated
from uuid import uuid4

from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, Path, Request, Response, UploadFile, status
from fastapi.responses import FileResponse

from cert_prep_contracts.sources import SourceOperationRead

from cert_prep_backend.platform.dependencies import get_settings
from cert_prep_backend.api.errors import (
    ApiErrorRead,
    api_error,
    not_found_error,
    refused_file_error,
    validation_error,
)
from cert_prep_backend.platform.errors import (
    CaptureRequirementUnavailable,
    CaptureRuntimeUnavailable,
    SourceOperationConflictError,
    SourceOperationStateError,
    SourceProcessingCanceledError,
    InvalidSourceError,
    NotFoundError,
    OperationNotCancellableError,
)
from cert_prep_backend.platform.config import Settings
from cert_prep_backend.projects.application.ports import ProjectRepository
from cert_prep_backend.source_library.application import use_cases as source_library
from cert_prep_backend.source_library.application.errors import (
    SourceAlreadyAdded,
    SourceTooLarge,
    TranslationUnusable,
)
from cert_prep_backend.source_library.application.ports import (
    ChunkTranslator,
    SourceOperationRepository,
    SourceRepository,
    SourceWork,
    ProcessingSteps,
    SourceExtraction,
    SourceFileStore,
)
from cert_prep_backend.source_library.domain.exceptions import SourceUnavailable
from cert_prep_backend.source_library.domain.operation import SourceOperation
from cert_prep_backend.source_library.api.markdown import (
    markdown_content_disposition,
    render_pdf_markdown,
)
from cert_prep_backend.source_library.api.schemas import (
    ChunkList,
    ChunkRead,
    ChunkUpdate,
    SourceList,
    SourceRead,
)


router = APIRouter(prefix="/projects/{project_id}/sources", tags=["sources"])
operations_router = APIRouter(
    prefix="/projects/{project_id}/source-operations",
    tags=["source-operations"],
)
OPERATION_ID_PATTERN = r"^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$"
OperationIdHeader = Annotated[
    str | None,
    Header(alias="X-Cert-Prep-Operation-Id", min_length=1, max_length=128, pattern=OPERATION_ID_PATTERN),
]
OperationIdPath = Annotated[
    str,
    Path(min_length=1, max_length=128, pattern=OPERATION_ID_PATTERN),
]
NOT_FOUND_RESPONSE = {"model": ApiErrorRead, "description": "The project, document, or operation was not found."}
OPERATION_CONFLICT_RESPONSE = {"model": ApiErrorRead, "description": "The requested document operation transition was rejected."}
CAPTURE_UNAVAILABLE_RESPONSE = {"model": ApiErrorRead, "description": "The configured Capture Runtime is unavailable."}
VALIDATION_ERROR_RESPONSE = {"model": ApiErrorRead, "description": "Request validation failed."}
AUDIO_SOURCE_CONTENT = {"application/octet-stream": {"schema": {"type": "string", "format": "binary"}}}
MARKDOWN_CONTENT = {"text/markdown": {"schema": {"type": "string", "format": "binary"}}}


def get_project_repository(request: Request) -> ProjectRepository:
    """The repositories, file store, translator and work create_app wires for this application."""

    return request.app.state.project_repository


def get_source_repository(request: Request) -> SourceRepository:
    return request.app.state.source_repository


def get_source_operation_repository(request: Request) -> SourceOperationRepository:
    return request.app.state.source_operation_repository


def get_source_file_store(request: Request) -> SourceFileStore:
    return request.app.state.source_file_store


def get_chunk_translator(request: Request) -> ChunkTranslator:
    return request.app.state.chunk_translator


def get_source_work(request: Request) -> SourceWork:
    return request.app.state.source_work


def get_processing_steps(request: Request) -> ProcessingSteps:
    extraction: SourceExtraction | None = request.app.state.source_extraction
    if extraction is None:
        raise api_error(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            code="capture_runtime_unavailable",
            message="Capture Runtime is not configured for this process.",
        )
    return ProcessingSteps(
        extraction=extraction,
        translation=request.app.state.chunk_translator,
        question_generation=request.app.state.imported_question_generation,
    )


def _processes_in_background(request: Request) -> bool:
    return bool(getattr(request.app.state, "source_processing_async_jobs", True))


@operations_router.get(
    "/{operation_id}",
    response_model=SourceOperationRead,
    responses={status.HTTP_404_NOT_FOUND: NOT_FOUND_RESPONSE, status.HTTP_422_UNPROCESSABLE_CONTENT: VALIDATION_ERROR_RESPONSE},
)
def get_source_operation(project_id: str, operation_id: OperationIdPath, operations: SourceOperationRepository = Depends(get_source_operation_repository)) -> dict:
    try:
        return _operation_read(source_library.view_operation(operations, project_id, operation_id))
    except NotFoundError as exc:
        raise not_found_error(str(exc)) from exc


@operations_router.delete(
    "/{operation_id}",
    response_model=SourceOperationRead,
    status_code=status.HTTP_202_ACCEPTED,
    responses={status.HTTP_404_NOT_FOUND: NOT_FOUND_RESPONSE, status.HTTP_409_CONFLICT: OPERATION_CONFLICT_RESPONSE, status.HTTP_422_UNPROCESSABLE_CONTENT: VALIDATION_ERROR_RESPONSE},
)
def cancel_source_operation(
    project_id: str,
    operation_id: OperationIdPath,
    operations: SourceOperationRepository = Depends(get_source_operation_repository),
    work: SourceWork = Depends(get_source_work),
) -> dict:
    try:
        return _operation_read(source_library.cancel_operation(operations, work, project_id, operation_id))
    except NotFoundError as exc:
        raise not_found_error(str(exc)) from exc
    except SourceOperationConflictError as exc:
        raise _operation_conflict_error(str(exc)) from exc
    except OperationNotCancellableError as exc:
        raise _operation_not_cancellable_error(str(exc)) from exc
    except SourceOperationStateError as exc:
        raise _operation_state_conflict_error(str(exc)) from exc


@router.get("", response_model=SourceList)
def list_sources(project_id: str, sources: SourceRepository = Depends(get_source_repository)) -> dict:
    try:
        return {"items": source_library.list_sources(sources, project_id)}
    except NotFoundError as exc:
        raise not_found_error(str(exc)) from exc


@router.post(
    "",
    response_model=SourceRead,
    status_code=status.HTTP_201_CREATED,
    responses={
        status.HTTP_404_NOT_FOUND: NOT_FOUND_RESPONSE,
        status.HTTP_409_CONFLICT: OPERATION_CONFLICT_RESPONSE,
        status.HTTP_422_UNPROCESSABLE_CONTENT: VALIDATION_ERROR_RESPONSE,
        status.HTTP_503_SERVICE_UNAVAILABLE: CAPTURE_UNAVAILABLE_RESPONSE,
    },
)
async def upload_source(
    request: Request,
    project_id: str,
    file: UploadFile = File(..., description="A PDF, PNG, JPEG/JPG, static WebP, MP3, WAV, or M4A source file."),
    language_hint: str = Form(default="auto"),
    allow_same_file: bool = Form(
        default=False, description="Add the file although the project has a source of its content."
    ),
    operation_id_header: OperationIdHeader = None,
    settings: Settings = Depends(get_settings),
    projects: ProjectRepository = Depends(get_project_repository),
    sources: SourceRepository = Depends(get_source_repository),
    operations: SourceOperationRepository = Depends(get_source_operation_repository),
    files: SourceFileStore = Depends(get_source_file_store),
    work: SourceWork = Depends(get_source_work),
    steps: ProcessingSteps = Depends(get_processing_steps),
) -> dict:
    try:
        return await source_library.import_source(
            projects,
            sources,
            operations,
            files,
            work,
            steps,
            project_id=project_id,
            operation_id=operation_id_header or str(uuid4()),
            upload=file,
            filename=file.filename,
            language_hint=language_hint,
            allow_same_file=allow_same_file,
            limits=settings,
            in_background=_processes_in_background(request),
        )
    except SourceAlreadyAdded as exc:
        raise api_error(
            status.HTTP_409_CONFLICT, "source_already_added", str(exc), exc.details
        ) from exc
    except (SourceTooLarge, InvalidSourceError) as exc:
        raise refused_file_error(exc) from exc
    except CaptureRequirementUnavailable as exc:
        raise api_error(
            status.HTTP_503_SERVICE_UNAVAILABLE, "capture_requirement_unavailable", str(exc)
        ) from exc
    except CaptureRuntimeUnavailable as exc:
        raise api_error(
            status.HTTP_503_SERVICE_UNAVAILABLE, "capture_runtime_unavailable", str(exc)
        ) from exc
    except NotFoundError as exc:
        raise not_found_error(str(exc)) from exc
    except SourceProcessingCanceledError as exc:
        raise _operation_canceled_error(str(exc)) from exc
    except SourceOperationConflictError as exc:
        raise _operation_conflict_error(str(exc)) from exc
    except OperationNotCancellableError as exc:
        raise _operation_not_cancellable_error(str(exc)) from exc
    except SourceOperationStateError as exc:
        raise _operation_state_conflict_error(str(exc)) from exc


@router.get("/{source_id}", response_model=SourceRead)
def get_source(project_id: str, source_id: str, sources: SourceRepository = Depends(get_source_repository)) -> dict:
    try:
        return source_library.view_source(sources, project_id, source_id)
    except NotFoundError as exc:
        raise not_found_error(str(exc)) from exc


@router.get("/{source_id}/markdown", response_class=Response, responses={status.HTTP_200_OK: {"description": "The authenticated Markdown projection of a ready PDF.", "content": MARKDOWN_CONTENT}, status.HTTP_404_NOT_FOUND: NOT_FOUND_RESPONSE, status.HTTP_409_CONFLICT: OPERATION_CONFLICT_RESPONSE})
def get_source_markdown(project_id: str, source_id: str, sources: SourceRepository = Depends(get_source_repository)) -> Response:
    try:
        projection = source_library.export_markdown(sources, project_id, source_id)
        filename = projection.source.filename
        return Response(content=render_pdf_markdown(filename=filename, chunks=list(projection.chunks)), media_type="text/markdown", headers={"Cache-Control": "private, no-store", "Content-Disposition": markdown_content_disposition(filename)})
    except NotFoundError as exc:
        raise not_found_error(str(exc)) from exc
    except SourceUnavailable as exc:
        raise api_error(status.HTTP_409_CONFLICT, exc.code, exc.message) from exc


@router.get("/{source_id}/audio", response_class=FileResponse, responses={status.HTTP_200_OK: {"description": "The authenticated canonical audio source.", "content": AUDIO_SOURCE_CONTENT}, status.HTTP_404_NOT_FOUND: NOT_FOUND_RESPONSE, status.HTTP_409_CONFLICT: OPERATION_CONFLICT_RESPONSE})
def get_source_audio(project_id: str, source_id: str, sources: SourceRepository = Depends(get_source_repository), files: SourceFileStore = Depends(get_source_file_store)) -> FileResponse:
    try:
        source = source_library.open_audio_source(sources, files, project_id, source_id)
        return FileResponse(source.path, media_type=source.media_type, filename=source.filename, content_disposition_type="inline", headers={"Cache-Control": "private, no-store"})
    except NotFoundError as exc:
        raise not_found_error(str(exc)) from exc
    except SourceUnavailable as exc:
        raise api_error(status.HTTP_409_CONFLICT, exc.code, exc.message) from exc


@router.delete("/{source_id}/processing", response_model=SourceOperationRead, status_code=status.HTTP_202_ACCEPTED, responses={status.HTTP_404_NOT_FOUND: NOT_FOUND_RESPONSE, status.HTTP_409_CONFLICT: OPERATION_CONFLICT_RESPONSE})
def cancel_source_processing(project_id: str, source_id: str, operations: SourceOperationRepository = Depends(get_source_operation_repository), work: SourceWork = Depends(get_source_work)) -> dict:
    try:
        return _operation_read(source_library.cancel_processing(operations, work, project_id, source_id))
    except NotFoundError as exc:
        raise not_found_error(str(exc)) from exc
    except OperationNotCancellableError as exc:
        raise _operation_not_cancellable_error(str(exc)) from exc
    except SourceOperationStateError as exc:
        raise _operation_state_conflict_error(str(exc)) from exc


@router.post("/{source_id}/retry", response_model=SourceOperationRead, status_code=status.HTTP_202_ACCEPTED, responses={status.HTTP_404_NOT_FOUND: NOT_FOUND_RESPONSE, status.HTTP_409_CONFLICT: OPERATION_CONFLICT_RESPONSE, status.HTTP_422_UNPROCESSABLE_CONTENT: VALIDATION_ERROR_RESPONSE, status.HTTP_503_SERVICE_UNAVAILABLE: CAPTURE_UNAVAILABLE_RESPONSE})
async def retry_source_processing(
    request: Request,
    project_id: str,
    source_id: str,
    operation_id_header: OperationIdHeader = None,
    settings: Settings = Depends(get_settings),
    sources: SourceRepository = Depends(get_source_repository),
    operations: SourceOperationRepository = Depends(get_source_operation_repository),
    files: SourceFileStore = Depends(get_source_file_store),
    work: SourceWork = Depends(get_source_work),
) -> dict:
    operation_id = operation_id_header or str(uuid4())
    try:
        # Without Capture Runtime a retry is refused before the source is looked up.
        steps = get_processing_steps(request)
        return _operation_read(
            await source_library.retry_source_processing(
                sources,
                operations,
                files,
                work,
                steps,
                project_id=project_id,
                source_id=source_id,
                operation_id=operation_id,
                limits=settings,
                in_background=_processes_in_background(request),
            )
        )
    except NotFoundError as exc:
        raise not_found_error(str(exc)) from exc
    except InvalidSourceError as exc:
        raise _source_file_missing_error("The stored source file is unavailable for retry.") from exc
    except CaptureRequirementUnavailable as exc:
        raise api_error(
            status.HTTP_503_SERVICE_UNAVAILABLE, "capture_requirement_unavailable", str(exc)
        ) from exc
    except CaptureRuntimeUnavailable as exc:
        raise api_error(
            status.HTTP_503_SERVICE_UNAVAILABLE, "capture_runtime_unavailable", str(exc)
        ) from exc
    except SourceProcessingCanceledError as exc:
        raise _operation_canceled_error(str(exc)) from exc
    except SourceOperationConflictError as exc:
        raise api_error(status.HTTP_409_CONFLICT, "source_retry_conflict", str(exc)) from exc
    except SourceOperationStateError as exc:
        raise api_error(status.HTTP_409_CONFLICT, "source_retry_not_allowed", str(exc)) from exc


@router.get("/{source_id}/chunks", response_model=ChunkList)
def list_source_chunks(project_id: str, source_id: str, sources: SourceRepository = Depends(get_source_repository)) -> dict:
    try:
        return {"items": [ChunkRead.from_chunk(chunk) for chunk in source_library.list_chunks(sources, project_id, source_id)]}
    except NotFoundError as exc:
        raise not_found_error(str(exc)) from exc


@router.patch("/{source_id}/chunks/{chunk_id}", response_model=ChunkRead)
def update_source_chunk(project_id: str, source_id: str, chunk_id: str, body: ChunkUpdate, sources: SourceRepository = Depends(get_source_repository)) -> dict:
    try:
        return ChunkRead.from_chunk(source_library.edit_chunk(sources, project_id, source_id, chunk_id, body.text))
    except ValueError as exc:
        raise validation_error(str(exc)) from exc
    except NotFoundError as exc:
        raise not_found_error(str(exc)) from exc


@router.post("/{source_id}/chunks/{chunk_id}/translation", response_model=ChunkRead)
def translate_source_chunk(project_id: str, source_id: str, chunk_id: str, translator: ChunkTranslator = Depends(get_chunk_translator)) -> dict:
    try:
        return ChunkRead.from_chunk(source_library.translate_chunk(translator, project_id, source_id, chunk_id))
    except NotFoundError as exc:
        raise not_found_error(str(exc)) from exc
    except TranslationUnusable as exc:
        raise api_error(502, "translation_unusable", str(exc)) from exc
    except Exception as exc:
        raise api_error(503, "translation_provider_unavailable", str(exc)) from exc


@router.post("/{source_id}/translations", response_model=ChunkList)
def translate_source_stale_chunks(project_id: str, source_id: str, translator: ChunkTranslator = Depends(get_chunk_translator)) -> dict:
    try:
        return {"items": [ChunkRead.from_chunk(chunk) for chunk in source_library.translate_stale_chunks(translator, project_id, source_id)]}
    except NotFoundError as exc:
        raise not_found_error(str(exc)) from exc
    except Exception as exc:
        raise api_error(503, "translation_provider_unavailable", str(exc)) from exc


def _operation_read(operation: SourceOperation) -> dict:
    """The operation as the SourceOperationRead payload it has always been."""

    return asdict(operation)


def _operation_canceled_error(message: str) -> HTTPException:
    return api_error(status.HTTP_409_CONFLICT, "operation_canceled", message)


def _operation_conflict_error(message: str) -> HTTPException:
    return api_error(status.HTTP_409_CONFLICT, "operation_conflict", message)


def _operation_not_cancellable_error(message: str) -> HTTPException:
    return api_error(status.HTTP_409_CONFLICT, "operation_not_cancellable", message)


def _operation_state_conflict_error(message: str) -> HTTPException:
    return api_error(status.HTTP_409_CONFLICT, "operation_state_conflict", message)


def _source_file_missing_error(message: str) -> HTTPException:
    return api_error(status.HTTP_409_CONFLICT, "source_file_missing", message)
