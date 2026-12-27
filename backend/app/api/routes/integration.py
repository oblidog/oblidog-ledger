"""Ledger-scoped, API-key authenticated integration endpoints."""

import re
from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Path, Query, Response, status

from app.api.deps import ApiContext, require_scope
from app.api.routes.categories import (
    _to_category_data_record_public,
    _to_category_data_schema_public,
)
from app.api.routes.integration_instances import router as instances_router
from app.api.routes.obligations import (
    to_obligation_component_public,
    to_obligation_public,
)
from app.core.api_errors import ApplicationError as HTTPException
from app.domain import (
    BillingPeriod,
    ObligationActionActor,
    ObligationKey,
    ObligationLifecycle,
)
from app.schemas import (
    CategoryDataRecordPublic,
    CategoryDataRecordsPublic,
    CategoryDataSchemaCreate,
    CategoryDataSchemaPublic,
    IntegrationCategoryDataRecordCreate,
    IntegrationObligationComponentUpsert,
    ObligationComponentsPublic,
    ObligationComponentUpsertResult,
    ObligationIntegrationUpdate,
    ObligationNoteAppend,
    ObligationPublic,
    ObligationsPublic,
)
from app.schemas.categories import (
    CategoryDataSchemaProposalCreate,
    CategoryDataSchemaProposalPublic,
)
from app.use_cases import categories as category_use_cases
from app.use_cases import category_data_records as record_use_cases
from app.use_cases import obligations as obligation_use_cases
from app.use_cases.exceptions import (
    CategoryDataSchemaAlreadyActiveError,
    CategoryDataSchemaConflictError,
    CategoryDataSchemaNotFoundError,
    CategoryDataValidationError,
    CategoryNotFoundError,
    InvalidCategoryDataSchemaError,
    ObligationInvalidLifecycleError,
    ObligationNotFoundError,
    ObligationReadOnlyError,
)

router = APIRouter(prefix="/integration", tags=["integration"])
router.include_router(instances_router)

IntegrationObligationPeriodPath = Annotated[
    str,
    Path(
        description=(
            "Billing period in YYYY-MM format. Full obligation keys are temporarily "
            "accepted for client migration."
        ),
        examples=["2026-09"],
    ),
]


def _integration_action_actor(context: ApiContext) -> ObligationActionActor:
    run_id = (
        context.integration.current_run_id
        if context.integration.current_finished_at is None
        else None
    )
    return ObligationActionActor.integration(
        integration_id=context.integration.id,
        display_name=context.integration.name,
        run_id=run_id,
    )


@router.get(
    "/category/data-records/latest",
    response_model=CategoryDataRecordPublic,
)
def read_latest_integration_category_data_record(
    context: ApiContext = Depends(require_scope("ledger:read")),
) -> CategoryDataRecordPublic:
    try:
        category_data = category_use_cases.get_category_data_record(
            session=context.session,
            ledger_id=context.ledger.id,
            category_id=context.category.id,
        )
    except (CategoryNotFoundError, CategoryDataSchemaNotFoundError) as caught_error:
        raise HTTPException(
            code="category_data_not_found",
            status_code=404,
            detail="Category data record not found",
        ) from caught_error
    return _to_category_data_record_public(category_data)


@router.get("/category/data-records", response_model=CategoryDataRecordsPublic)
def read_integration_category_data_records(
    observed_from: datetime | None = Query(default=None, alias="from"),
    observed_to: datetime | None = Query(default=None, alias="to"),
    limit: int = Query(default=100, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    context: ApiContext = Depends(require_scope("ledger:read")),
) -> CategoryDataRecordsPublic:
    try:
        records = record_use_cases.list_category_data_records(
            session=context.session,
            ledger_id=context.ledger.id,
            category_id=context.category.id,
            observed_from=observed_from,
            observed_to=observed_to,
            limit=limit,
            offset=offset,
        )
        count = record_use_cases.count_category_data_records(
            session=context.session,
            ledger_id=context.ledger.id,
            category_id=context.category.id,
            observed_from=observed_from,
            observed_to=observed_to,
        )
    except CategoryNotFoundError as caught_error:
        raise HTTPException(
            code="category_not_found", status_code=404, detail="Category not found"
        ) from caught_error
    return CategoryDataRecordsPublic(
        data=[_to_category_data_record_public(record) for record in records],
        count=count,
    )


@router.post("/category/data-records", response_model=CategoryDataRecordPublic)
def create_integration_category_data_record(
    category_data_in: IntegrationCategoryDataRecordCreate,
    context: ApiContext = Depends(require_scope("ledger:write")),
) -> CategoryDataRecordPublic:
    try:
        category_data = category_use_cases.create_category_data_record(
            session=context.session,
            ledger_id=context.ledger.id,
            category_id=context.category.id,
            observed_at=category_data_in.observed_at,
            data=category_data_in.data,
            source=context.integration.name,
            external_id=category_data_in.external_id,
        )
    except CategoryNotFoundError as caught_error:
        raise HTTPException(
            code="category_not_found", status_code=404, detail="Category not found"
        ) from caught_error
    except CategoryDataSchemaNotFoundError as caught_error:
        raise HTTPException(
            code="category_schema_not_configured",
            status_code=409,
            detail="Category data schema not configured",
        ) from caught_error
    except CategoryDataValidationError as exc:
        raise HTTPException(
            code="category_data_invalid", status_code=422, detail=str(exc)
        ) from exc
    return _to_category_data_record_public(category_data)


@router.get("/category/schema", response_model=CategoryDataSchemaPublic)
def read_integration_category_data_schema(
    context: ApiContext = Depends(require_scope("ledger:read")),
) -> CategoryDataSchemaPublic:
    try:
        category_schema = category_use_cases.get_category_data_schema(
            session=context.session,
            ledger_id=context.ledger.id,
            category_id=context.category.id,
        )
    except CategoryNotFoundError as caught_error:
        raise HTTPException(
            code="category_not_found", status_code=404, detail="Category not found"
        ) from caught_error
    except CategoryDataSchemaNotFoundError as caught_error:
        raise HTTPException(
            code="category_schema_not_found",
            status_code=404,
            detail="Category data schema not found",
        ) from caught_error
    return _to_category_data_schema_public(category_schema)


@router.put(
    "/category/schema",
    response_model=CategoryDataSchemaPublic,
    status_code=status.HTTP_201_CREATED,
    responses={
        200: {
            "model": CategoryDataSchemaPublic,
            "description": "The active schema already matches the submitted definition",
        }
    },
)
def ensure_integration_category_data_schema(
    category_schema_in: CategoryDataSchemaCreate,
    response: Response,
    context: ApiContext = Depends(require_scope("ledger:write")),
) -> CategoryDataSchemaPublic:
    """Register the initial schema for the credential-bound category."""
    try:
        category_schema, created = category_use_cases.ensure_category_data_schema(
            session=context.session,
            ledger_id=context.ledger.id,
            category_id=context.category.id,
            schema=category_schema_in.definition,
        )
    except CategoryNotFoundError as caught_error:
        raise HTTPException(
            code="category_not_found", status_code=404, detail="Category not found"
        ) from caught_error
    except InvalidCategoryDataSchemaError as exc:
        raise HTTPException(
            code="category_schema_invalid",
            status_code=422,
            detail=f"Invalid JSON Schema: {exc}",
        ) from exc
    except CategoryDataSchemaConflictError as exc:
        raise HTTPException(
            code="category_schema_conflict",
            status_code=409,
            detail=str(exc),
            params={"active_schema_version": exc.active_schema_version},
        ) from exc
    if not created:
        response.status_code = status.HTTP_200_OK
    return _to_category_data_schema_public(category_schema)


@router.put(
    "/category/schema-proposal",
    response_model=CategoryDataSchemaProposalPublic,
    responses={204: {"description": "The integration withdrew its pending proposal"}},
)
def propose_integration_category_data_schema(
    proposal_in: CategoryDataSchemaProposalCreate,
    context: ApiContext = Depends(require_scope("ledger:write")),
) -> CategoryDataSchemaProposalPublic | Response:
    """Submit a schema update for user approval in the credential-bound category."""
    try:
        proposal = category_use_cases.propose_category_data_schema(
            session=context.session,
            ledger_id=context.ledger.id,
            category_id=context.category.id,
            integration_id=context.integration.id,
            expected_active_version=proposal_in.expected_active_version,
            schema=proposal_in.definition,
        )
    except CategoryNotFoundError as exc:
        raise HTTPException(
            code="category_not_found", status_code=404, detail="Category not found"
        ) from exc
    except CategoryDataSchemaNotFoundError as exc:
        raise HTTPException(
            code="category_schema_not_configured",
            status_code=409,
            detail="Register the initial category data schema first",
        ) from exc
    except InvalidCategoryDataSchemaError as exc:
        raise HTTPException(
            code="category_schema_invalid",
            status_code=422,
            detail=f"Invalid JSON Schema: {exc}",
        ) from exc
    except CategoryDataSchemaConflictError as exc:
        raise HTTPException(
            code="category_schema_conflict",
            status_code=409,
            detail="The active category data schema version has changed",
            params={"active_schema_version": exc.active_schema_version},
        ) from exc
    except CategoryDataSchemaAlreadyActiveError as exc:
        raise HTTPException(
            code="category_schema_already_active",
            status_code=409,
            detail="The proposed category data schema is already active",
        ) from exc
    if proposal is None:
        context.session.commit()
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    response = CategoryDataSchemaProposalPublic.model_validate(proposal)
    context.session.commit()
    return response


_OBLIGATION_PERIOD_PATTERN = re.compile(r"(?P<year>\d{4})-(?P<month>\d{2})")


def _resolve_integration_obligation_key(
    *, context: ApiContext, period: str
) -> ObligationKey:
    """Resolve a period in the credential-bound category to a domain key.

    Full obligation keys remain accepted temporarily so an updated Ledger can
    be deployed before all integration clients have migrated to period-based
    addressing.
    """
    legacy_key: ObligationKey | None = None
    try:
        legacy_key = ObligationKey.parse(period)
    except ValueError:
        pass

    if legacy_key is not None:
        if legacy_key.category_code != context.category.code:
            raise HTTPException(
                code="obligation_not_found",
                status_code=404,
                detail="Obligation not found",
            )
        return legacy_key

    match = _OBLIGATION_PERIOD_PATTERN.fullmatch(period)
    if match is None:
        raise HTTPException(
            code="obligation_invalid_period",
            status_code=422,
            detail="Invalid obligation period",
        )
    year = int(match["year"])
    month = int(match["month"])
    if year < 1:
        raise HTTPException(
            code="obligation_invalid_period",
            status_code=422,
            detail="Invalid obligation period",
        )
    try:
        billing_period = BillingPeriod(year=year, month=month)
    except ValueError as exc:
        raise HTTPException(
            code="obligation_invalid_period",
            status_code=422,
            detail="Invalid obligation period",
        ) from exc
    return ObligationKey(
        category_code=context.category.code,
        period=billing_period,
    )


def _not_found_as_http(call: Any) -> ObligationPublic:
    try:
        return to_obligation_public(call())
    except ObligationNotFoundError as caught_error:
        raise HTTPException(
            code="obligation_not_found", status_code=404, detail="Obligation not found"
        ) from caught_error


@router.get("/obligations", response_model=ObligationsPublic)
def read_integration_obligations(
    context: ApiContext = Depends(require_scope("ledger:read")),
    year: int | None = Query(default=None, ge=1, le=9999),
    month: int | None = Query(default=None, ge=1, le=12),
    lifecycle: ObligationLifecycle | None = None,
) -> ObligationsPublic:
    obligations = obligation_use_cases.list_obligations_for_ledger(
        session=context.session,
        ledger_id=context.ledger.id,
        year=year,
        month=month,
        category_id=context.category.id,
        lifecycle=lifecycle,
    )
    return ObligationsPublic(
        data=[to_obligation_public(obligation) for obligation in obligations],
        count=len(obligations),
    )


@router.get("/obligations/{period}", response_model=ObligationPublic)
def read_integration_obligation(
    period: IntegrationObligationPeriodPath,
    context: ApiContext = Depends(require_scope("ledger:read")),
) -> ObligationPublic:
    key = _resolve_integration_obligation_key(context=context, period=period)
    return _not_found_as_http(
        lambda: obligation_use_cases.get_obligation_by_key(
            session=context.session, ledger_id=context.ledger.id, key=key
        )
    )


@router.get(
    "/obligations/{period}/components",
    response_model=ObligationComponentsPublic,
)
def read_integration_obligation_components(
    period: IntegrationObligationPeriodPath,
    context: ApiContext = Depends(require_scope("ledger:read")),
) -> ObligationComponentsPublic:
    key = _resolve_integration_obligation_key(context=context, period=period)
    try:
        components = obligation_use_cases.list_obligation_components(
            session=context.session, ledger_id=context.ledger.id, key=key
        )
    except ObligationNotFoundError as caught_error:
        raise HTTPException(
            code="obligation_not_found", status_code=404, detail="Obligation not found"
        ) from caught_error
    return ObligationComponentsPublic(
        data=[to_obligation_component_public(component) for component in components],
        count=len(components),
    )


@router.put(
    "/obligations/{period}/components/upsert",
    response_model=ObligationComponentUpsertResult,
)
def upsert_integration_obligation_component(
    period: IntegrationObligationPeriodPath,
    component_in: IntegrationObligationComponentUpsert,
    context: ApiContext = Depends(require_scope("ledger:write")),
) -> ObligationComponentUpsertResult:
    key = _resolve_integration_obligation_key(context=context, period=period)
    try:
        outcome = obligation_use_cases.upsert_obligation_component(
            session=context.session,
            ledger_id=context.ledger.id,
            key=key,
            source=context.integration.name,
            actor=_integration_action_actor(context),
            **component_in.model_dump(),
        )
    except ObligationNotFoundError as caught_error:
        raise HTTPException(
            code="obligation_not_found", status_code=404, detail="Obligation not found"
        ) from caught_error
    return ObligationComponentUpsertResult(
        component=to_obligation_component_public(outcome.component),
        result=outcome.result,
    )


@router.patch("/obligations/{period}", response_model=ObligationPublic)
def update_integration_obligation(
    period: IntegrationObligationPeriodPath,
    obligation_in: ObligationIntegrationUpdate,
    context: ApiContext = Depends(require_scope("ledger:write")),
) -> ObligationPublic:
    key = _resolve_integration_obligation_key(context=context, period=period)
    try:
        obligation = obligation_use_cases.update_integration_obligation(
            session=context.session,
            ledger_id=context.ledger.id,
            key=key,
            actor=_integration_action_actor(context),
            **obligation_in.model_dump(exclude_unset=True),
        )
    except ObligationNotFoundError as caught_error:
        raise HTTPException(
            code="obligation_not_found", status_code=404, detail="Obligation not found"
        ) from caught_error
    except ObligationReadOnlyError as caught_error:
        raise HTTPException(
            code="obligation_read_only",
            status_code=409,
            detail="Only draft and collecting data obligations can be edited",
        ) from caught_error
    except ValueError as exc:
        raise HTTPException(
            code="obligation_invalid_values", status_code=422, detail=str(exc)
        ) from exc
    return to_obligation_public(obligation)


def _run_integration_action(
    *, context: ApiContext, period: str, action: Any
) -> ObligationPublic:
    key = _resolve_integration_obligation_key(context=context, period=period)
    try:
        obligation = action(
            session=context.session,
            ledger_id=context.ledger.id,
            key=key,
            actor=_integration_action_actor(context),
        )
    except ObligationNotFoundError as caught_error:
        raise HTTPException(
            code="obligation_not_found", status_code=404, detail="Obligation not found"
        ) from caught_error
    except ObligationInvalidLifecycleError as caught_error:
        raise HTTPException(
            code="obligation_invalid_lifecycle",
            status_code=409,
            detail="Invalid obligation lifecycle",
        ) from caught_error
    except ValueError as exc:
        raise HTTPException(
            code="obligation_invalid_lifecycle", status_code=422, detail=str(exc)
        ) from exc
    return to_obligation_public(obligation)


@router.patch("/obligations/{period}/ready", response_model=ObligationPublic)
def mark_integration_obligation_ready(
    period: IntegrationObligationPeriodPath,
    context: ApiContext = Depends(require_scope("ledger:write")),
) -> ObligationPublic:
    return _run_integration_action(
        context=context,
        period=period,
        action=obligation_use_cases.mark_obligation_ready,
    )


@router.post("/obligations/{period}/mark-paid", response_model=ObligationPublic)
def mark_integration_obligation_paid(
    period: IntegrationObligationPeriodPath,
    context: ApiContext = Depends(require_scope("ledger:write")),
) -> ObligationPublic:
    return _run_integration_action(
        context=context,
        period=period,
        action=obligation_use_cases.mark_obligation_paid,
    )


@router.post("/obligations/{period}/cancel", response_model=ObligationPublic)
def cancel_integration_obligation(
    period: IntegrationObligationPeriodPath,
    context: ApiContext = Depends(require_scope("ledger:write")),
) -> ObligationPublic:
    return _run_integration_action(
        context=context,
        period=period,
        action=obligation_use_cases.cancel_obligation,
    )


@router.post("/obligations/{period}/reopen", response_model=ObligationPublic)
def reopen_integration_obligation(
    period: IntegrationObligationPeriodPath,
    context: ApiContext = Depends(require_scope("ledger:write")),
) -> ObligationPublic:
    return _run_integration_action(
        context=context,
        period=period,
        action=obligation_use_cases.reopen_obligation,
    )


@router.post("/obligations/{period}/error", response_model=ObligationPublic)
def mark_integration_obligation_error(
    period: IntegrationObligationPeriodPath,
    context: ApiContext = Depends(require_scope("ledger:write")),
) -> ObligationPublic:
    return _run_integration_action(
        context=context,
        period=period,
        action=obligation_use_cases.mark_obligation_error,
    )


@router.post("/obligations/{period}/notes", response_model=ObligationPublic)
def append_integration_obligation_note(
    period: IntegrationObligationPeriodPath,
    note_in: ObligationNoteAppend,
    context: ApiContext = Depends(require_scope("ledger:write")),
) -> ObligationPublic:
    key = _resolve_integration_obligation_key(context=context, period=period)
    try:
        obligation = obligation_use_cases.append_integration_note(
            session=context.session,
            ledger_id=context.ledger.id,
            key=key,
            integration_name=context.integration.name,
            text=note_in.text,
        )
    except ObligationNotFoundError as caught_error:
        raise HTTPException(
            code="obligation_not_found", status_code=404, detail="Obligation not found"
        ) from caught_error
    return to_obligation_public(obligation)
