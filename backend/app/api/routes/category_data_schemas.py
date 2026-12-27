import uuid
from typing import Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from app.api.deps import (
    SessionDep,
    require_ledger_edit_access,
    require_ledger_view_access,
)
from app.core.api_errors import ApplicationError as HTTPException
from app.models import CategoryDataSchema, Ledger
from app.schemas import CategoryDataSchemaPublic
from app.schemas.categories import (
    CategoryDataSchemaProposalApprove,
    CategoryDataSchemaProposalPublic,
)
from app.services import demo_limits
from app.use_cases import categories as category_use_cases
from app.use_cases import category_data_schemas as category_data_schema_use_cases
from app.use_cases.exceptions import (
    CategoryDataSchemaNotFoundError,
    CategoryDataSchemaProposalStaleError,
    CategoryNotFoundError,
)

router = APIRouter(tags=["categories"])


class CategoryDataSchemasPublic(BaseModel):
    data: list[CategoryDataSchemaPublic]
    count: int


def _to_category_data_schema_public(
    category_schema: CategoryDataSchema,
) -> CategoryDataSchemaPublic:
    return CategoryDataSchemaPublic(
        version=category_schema.version,
        definition=category_schema.schema,
        is_active=category_schema.is_active,
        created_at=category_schema.created_at,
    )


@router.get(
    "/ledgers/{ledger_id}/categories/{category_id}/data-schemas",
    response_model=CategoryDataSchemasPublic,
)
def read_category_data_schemas(
    *,
    session: SessionDep,
    category_id: uuid.UUID,
    ledger: Ledger = Depends(require_ledger_view_access),
) -> Any:
    try:
        category_schemas = category_data_schema_use_cases.list_category_data_schemas(
            session=session,
            ledger_id=ledger.id,
            category_id=category_id,
        )
    except CategoryNotFoundError as caught_error:
        raise HTTPException(
            code="category_not_found", status_code=404, detail="Category not found"
        ) from caught_error

    return CategoryDataSchemasPublic(
        data=[
            _to_category_data_schema_public(category_schema)
            for category_schema in category_schemas
        ],
        count=len(category_schemas),
    )


@router.get(
    "/ledgers/{ledger_id}/categories/{category_id}/data-schemas/{version}",
    response_model=CategoryDataSchemaPublic,
)
def read_category_data_schema_version(
    *,
    session: SessionDep,
    category_id: uuid.UUID,
    version: int,
    ledger: Ledger = Depends(require_ledger_view_access),
) -> Any:
    try:
        category_schema = (
            category_data_schema_use_cases.get_category_data_schema_version(
                session=session,
                ledger_id=ledger.id,
                category_id=category_id,
                version=version,
            )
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


@router.get(
    "/ledgers/{ledger_id}/categories/{category_id}/data-schema-proposal",
    response_model=CategoryDataSchemaProposalPublic | None,
)
def read_category_data_schema_proposal(
    *,
    session: SessionDep,
    category_id: uuid.UUID,
    ledger: Ledger = Depends(require_ledger_view_access),
) -> CategoryDataSchemaProposalPublic | None:
    try:
        proposal = category_use_cases.read_category_data_schema_proposal(
            session=session, ledger_id=ledger.id, category_id=category_id
        )
    except CategoryNotFoundError as exc:
        raise HTTPException(
            code="category_not_found", status_code=404, detail="Category not found"
        ) from exc
    return (
        CategoryDataSchemaProposalPublic.model_validate(proposal) if proposal else None
    )


@router.post(
    "/ledgers/{ledger_id}/categories/{category_id}/data-schema-proposal/approve",
    response_model=CategoryDataSchemaPublic,
)
def approve_category_data_schema_proposal(
    *,
    session: SessionDep,
    category_id: uuid.UUID,
    approval: CategoryDataSchemaProposalApprove,
    ledger: Ledger = Depends(require_ledger_edit_access),
) -> CategoryDataSchemaPublic:
    demo_limits.remaining_capacity(
        session,
        owner_user_id=ledger.owner_user_id,
        model=CategoryDataSchema,
        predicate=CategoryDataSchema.category_id == category_id,
        limit=demo_limits.MAX_SCHEMA_VERSIONS,
        resource="schema versions per category",
    )
    try:
        schema = category_use_cases.approve_category_data_schema_proposal(
            session=session,
            ledger_id=ledger.id,
            category_id=category_id,
            proposal_id=approval.proposal_id,
            expected_active_version=approval.expected_active_version,
        )
    except CategoryNotFoundError as exc:
        raise HTTPException(
            code="category_not_found", status_code=404, detail="Category not found"
        ) from exc
    except CategoryDataSchemaProposalStaleError as exc:
        raise HTTPException(
            code="category_schema_proposal_stale",
            status_code=409,
            detail="The proposal or active schema changed. Review the current proposal.",
        ) from exc
    return _to_category_data_schema_public(schema)
