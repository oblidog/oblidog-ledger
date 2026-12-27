from __future__ import annotations

import re
import uuid
from collections.abc import Collection, Iterator
from datetime import date, datetime
from graphlib import CycleError, TopologicalSorter
from typing import Any, cast

from jsonschema import FormatChecker, SchemaError, ValidationError
from jsonschema.validators import validator_for
from referencing import Registry, Resource
from referencing.exceptions import Unresolvable
from referencing.jsonschema import specification_with
from sqlalchemy import Select, select
from sqlalchemy.orm import Session

from app.domain import Currency, DataSourcePolicy, RecurrenceUnit
from app.models import (
    Category,
    CategoryDataRecord,
    CategoryDataSchema,
    CategoryDataSchemaProposal,
    CategoryGroup,
    Ledger,
)
from app.models.base import get_datetime_utc
from app.services import categories as category_service
from app.use_cases.exceptions import (
    CategoryDataSchemaAlreadyActiveError,
    CategoryDataSchemaConflictError,
    CategoryDataSchemaNotFoundError,
    CategoryDataSchemaProposalStaleError,
    CategoryDataValidationError,
    CategoryGroupArchivedError,
    CategoryGroupHasActiveChildrenError,
    CategoryGroupNotFoundError,
    CategoryNotFoundError,
    CrossLedgerReferenceError,
    DuplicateCategoryCodeError,
    DuplicateCategoryError,
    DuplicateCategoryGroupError,
    InvalidCategoryCodeError,
    InvalidCategoryDataSchemaError,
    LedgerNotFoundError,
)


def _require_ledger(*, session: Session, ledger_id: uuid.UUID) -> Ledger:
    ledger = session.get(Ledger, ledger_id)
    if ledger is None:
        raise LedgerNotFoundError
    return ledger


def _normalize_name(value: str) -> str:
    normalized = value.strip()
    if not normalized:
        raise ValueError("name must not be empty")
    return normalized


def _normalize_code(value: str) -> str:
    normalized = value.strip()
    if re.fullmatch(r"[A-Z]{4}", normalized) is None:
        raise InvalidCategoryCodeError
    return normalized


def _require_category(
    *,
    session: Session,
    ledger_id: uuid.UUID,
    category_id: uuid.UUID,
    for_update: bool = False,
) -> Category:
    statement = select(Category).where(
        Category.id == category_id, Category.ledger_id == ledger_id
    )
    if for_update:
        statement = statement.with_for_update()
    category = session.scalar(statement)
    if category is None:
        raise CategoryNotFoundError
    return category


def get_category_by_code(
    *, session: Session, ledger_id: uuid.UUID, category_code: str
) -> Category:
    category = session.scalar(
        select(Category).where(
            Category.ledger_id == ledger_id,
            Category.code == category_code,
        )
    )
    if category is None:
        raise CategoryNotFoundError
    return category


def _validate_schema(schema: dict[str, Any]) -> None:
    if schema.get("type") != "object":
        raise InvalidCategoryDataSchemaError(
            "Category data schema root type must be object"
        )
    try:
        validator_for(schema).check_schema(schema)
    except SchemaError as exc:
        raise InvalidCategoryDataSchemaError(str(exc.message)) from exc


def _validate_data(*, schema: dict[str, Any], data: dict[str, Any]) -> None:
    validator = validator_for(schema)
    try:
        validator(schema, format_checker=FormatChecker()).validate(data)
    except ValidationError as exc:
        location = ".".join(str(part) for part in exc.absolute_path)
        prefix = f"{location}: " if location else ""
        raise CategoryDataValidationError(f"{prefix}{exc.message}") from exc
    except RecursionError as exc:
        raise CategoryDataValidationError(
            "Category data validation exceeded the recursion limit"
        ) from exc


def get_category_data_schema(
    *, session: Session, ledger_id: uuid.UUID, category_id: uuid.UUID
) -> CategoryDataSchema:
    _require_category(session=session, ledger_id=ledger_id, category_id=category_id)
    schema = session.scalar(_active_category_data_schema_query(category_id))
    if schema is None:
        raise CategoryDataSchemaNotFoundError
    return schema


def _active_category_data_schema_query(
    category_id: uuid.UUID,
) -> Select[tuple[CategoryDataSchema]]:
    return select(CategoryDataSchema).where(
        CategoryDataSchema.category_id == category_id,
        CategoryDataSchema.is_active.is_(True),
    )


def set_category_data_schema(
    *,
    session: Session,
    ledger_id: uuid.UUID,
    category_id: uuid.UUID,
    schema: dict[str, Any],
) -> CategoryDataSchema:
    _require_category(
        session=session, ledger_id=ledger_id, category_id=category_id, for_update=True
    )
    _validate_schema(schema)
    current_schema = session.scalar(_active_category_data_schema_query(category_id))
    return _save_category_data_schema_version(
        session=session, category_id=category_id, schema=schema, previous=current_schema
    )


def ensure_category_data_schema(
    *,
    session: Session,
    ledger_id: uuid.UUID,
    category_id: uuid.UUID,
    schema: dict[str, Any],
) -> tuple[CategoryDataSchema, bool]:
    """Register the first schema or return the matching active version."""
    _validate_schema(schema)
    _require_category(
        session=session, ledger_id=ledger_id, category_id=category_id, for_update=True
    )
    active = session.execute(
        _active_category_data_schema_query(category_id).add_columns(
            CategoryDataSchema.schema == schema
        )
    ).one_or_none()
    if active is not None:
        current_schema, matches = active
        if not matches:
            raise CategoryDataSchemaConflictError(current_schema.version)
        return current_schema, False

    _require_local_schema_references(schema)
    return (
        _save_category_data_schema_version(
            session=session, category_id=category_id, schema=schema
        ),
        True,
    )


def propose_category_data_schema(
    *,
    session: Session,
    ledger_id: uuid.UUID,
    category_id: uuid.UUID,
    integration_id: uuid.UUID,
    expected_active_version: int,
    schema: dict[str, Any],
) -> CategoryDataSchemaProposal | None:
    _validate_schema(schema)
    _require_local_schema_references(schema)
    _require_category(
        session=session, ledger_id=ledger_id, category_id=category_id, for_update=True
    )
    active = session.execute(
        _active_category_data_schema_query(category_id).add_columns(
            CategoryDataSchema.schema == schema
        )
    ).one_or_none()
    if active is None:
        raise CategoryDataSchemaNotFoundError
    current_schema, matches_active = active
    if current_schema.version != expected_active_version:
        raise CategoryDataSchemaConflictError(current_schema.version)

    pending = session.execute(
        select(
            CategoryDataSchemaProposal,
            CategoryDataSchemaProposal.proposed_schema == schema,
        ).where(CategoryDataSchemaProposal.category_id == category_id)
    ).one_or_none()
    if matches_active:
        if pending is None or pending[0].integration_id != integration_id:
            raise CategoryDataSchemaAlreadyActiveError
        session.delete(pending[0])
        return None

    proposal: CategoryDataSchemaProposal
    if pending is None:
        proposal = CategoryDataSchemaProposal(category_id=category_id)
        session.add(proposal)
    else:
        proposal = cast(CategoryDataSchemaProposal, pending[0])
        if (
            pending[1]
            and proposal.integration_id == integration_id
            and proposal.base_version == expected_active_version
        ):
            return proposal

    proposal.id = uuid.uuid4()
    proposal.integration_id = integration_id
    proposal.base_version = expected_active_version
    proposal.proposed_schema = schema
    proposal.submitted_at = get_datetime_utc()
    session.flush()
    return proposal


def read_category_data_schema_proposal(
    *, session: Session, ledger_id: uuid.UUID, category_id: uuid.UUID
) -> CategoryDataSchemaProposal | None:
    _require_category(session=session, ledger_id=ledger_id, category_id=category_id)
    return session.get(CategoryDataSchemaProposal, category_id)


def approve_category_data_schema_proposal(
    *,
    session: Session,
    ledger_id: uuid.UUID,
    category_id: uuid.UUID,
    proposal_id: uuid.UUID,
    expected_active_version: int,
) -> CategoryDataSchema:
    _require_category(
        session=session, ledger_id=ledger_id, category_id=category_id, for_update=True
    )
    proposal = session.get(CategoryDataSchemaProposal, category_id)
    current_schema = session.scalar(_active_category_data_schema_query(category_id))
    if (
        proposal is None
        or proposal.id != proposal_id
        or proposal.base_version != expected_active_version
        or current_schema is None
        or current_schema.version != expected_active_version
    ):
        raise CategoryDataSchemaProposalStaleError

    session.delete(proposal)
    return _save_category_data_schema_version(
        session=session,
        category_id=category_id,
        schema=proposal.proposed_schema,
        previous=current_schema,
    )


def _require_local_schema_references(schema: dict[str, Any]) -> None:
    root_validator = validator_for(schema)
    meta_schema = root_validator.META_SCHEMA
    specification = specification_with(meta_schema.get("$id") or meta_schema["id"])
    root = Resource.from_contents(schema, default_specification=specification)
    # A registry without a retrieval callback only resolves resources in this document.
    resolver = Registry().resolver_with_root(root)
    pending = [(root, resolver)]
    visited: set[int] = set()
    checked_targets: set[int] = set()
    same_instance: TopologicalSorter[int] = TopologicalSorter()
    while pending:
        resource, resolver = pending.pop()
        node = resource.contents
        if not isinstance(node, dict) or id(node) in visited:
            continue
        visited.add(id(node))
        validator = validator_for(node, default=root_validator)
        keywords = validator.VALIDATORS.keys()
        # A definition or property can contain a schema without applying it to
        # the same instance location as its parent.
        in_place_children = tuple(_same_instance_subschemas(node, keywords))
        same_instance.add(id(node), *(id(child) for child in in_place_children))
        for child in in_place_children:
            child_resource = Resource.from_contents(
                child, default_specification=specification
            )
            pending.append((child_resource, resolver.in_subresource(child_resource)))
        for keyword in ("$ref", "$dynamicRef", "$recursiveRef"):
            reference = node.get(keyword)
            if not isinstance(reference, str):
                continue
            if reference and not reference.startswith("#"):
                raise InvalidCategoryDataSchemaError(
                    f"{keyword} must refer to the same schema document"
                )
            try:
                target = resolver.lookup(reference)
            except (Unresolvable, ValueError, TypeError) as exc:
                raise InvalidCategoryDataSchemaError(
                    f"{keyword} {reference!r} does not resolve in the schema document"
                ) from exc
            if not isinstance(target.contents, (dict, bool)):
                raise InvalidCategoryDataSchemaError(
                    f"{keyword} {reference!r} must refer to a schema"
                )
            target_id = id(target.contents)
            if target_id not in checked_targets:
                try:
                    # The validator protocol annotates only object schemas.
                    validator_for(target.contents, default=validator).check_schema(
                        target.contents  # type: ignore[arg-type]
                    )
                except SchemaError as exc:
                    raise InvalidCategoryDataSchemaError(
                        f"{keyword} {reference!r} refers to an invalid schema: {exc.message}"
                    ) from exc
                checked_targets.add(target_id)
            if keyword in keywords:
                same_instance.add(id(node), target_id)
            pending.append(
                (
                    Resource.from_contents(
                        target.contents, default_specification=specification
                    ),
                    target.resolver,
                )
            )
        pending.extend(
            (child, resolver.in_subresource(child)) for child in resource.subresources()
        )

    try:
        same_instance.prepare()
    except CycleError as exc:
        raise InvalidCategoryDataSchemaError(
            "References form a cycle without descending into the data"
        ) from exc


def _same_instance_subschemas(
    schema: dict[str, Any], keywords: Collection[str]
) -> Iterator[dict[str, Any] | bool]:
    # Drafts through draft-07 ignore siblings of $ref.
    if "$ref" in schema and not {"$recursiveRef", "$dynamicRef"}.intersection(keywords):
        return

    for keyword in ("allOf", "anyOf", "oneOf", "extends", "type", "disallow"):
        if keyword in keywords:
            value = schema.get(keyword)
            if isinstance(value, dict):
                yield value
            elif isinstance(value, list):
                yield from (child for child in value if isinstance(child, (dict, bool)))

    if "not" in keywords and "not" in schema:
        yield schema["not"]
    if "if" in keywords and "if" in schema:
        yield schema["if"]
        for keyword in ("then", "else"):
            if keyword in schema:
                yield schema[keyword]
    for keyword in ("dependencies", "dependentSchemas"):
        if keyword in keywords:
            yield from (
                child
                for child in schema.get(keyword, {}).values()
                if isinstance(child, (dict, bool))
            )


def _save_category_data_schema_version(
    *,
    session: Session,
    category_id: uuid.UUID,
    schema: dict[str, Any],
    previous: CategoryDataSchema | None = None,
) -> CategoryDataSchema:
    if previous is not None:
        previous.is_active = False
        session.flush()
    latest_version = session.scalar(
        select(CategoryDataSchema.version)
        .where(CategoryDataSchema.category_id == category_id)
        .order_by(CategoryDataSchema.version.desc())
        .limit(1)
    )
    category_schema = CategoryDataSchema(
        category_id=category_id,
        version=(latest_version or 0) + 1,
        schema=schema,
        is_active=True,
    )
    session.add(category_schema)
    session.flush()
    session.commit()
    session.refresh(category_schema)
    return category_schema


def get_category_data_record(
    *, session: Session, ledger_id: uuid.UUID, category_id: uuid.UUID
) -> CategoryDataRecord:
    _require_category(session=session, ledger_id=ledger_id, category_id=category_id)
    category_data = session.scalar(
        select(CategoryDataRecord)
        .where(CategoryDataRecord.category_id == category_id)
        .order_by(CategoryDataRecord.observed_at.desc(), CategoryDataRecord.id.desc())
        .limit(1)
    )
    if category_data is None:
        raise CategoryDataSchemaNotFoundError
    return category_data


def create_category_data_record(
    *,
    session: Session,
    ledger_id: uuid.UUID,
    category_id: uuid.UUID,
    observed_at: datetime,
    data: dict[str, Any],
    source: str | None = None,
    external_id: str | None = None,
) -> CategoryDataRecord:
    _require_category(
        session=session, ledger_id=ledger_id, category_id=category_id, for_update=True
    )
    if source is not None and external_id is not None:
        existing_record = session.scalar(
            select(CategoryDataRecord).where(
                CategoryDataRecord.category_id == category_id,
                CategoryDataRecord.source == source,
                CategoryDataRecord.external_id == external_id,
            )
        )
        if existing_record is not None:
            return existing_record
    active_schema = get_category_data_schema(
        session=session, ledger_id=ledger_id, category_id=category_id
    )
    _validate_data(schema=active_schema.schema, data=data)
    category_data = CategoryDataRecord(
        category_id=category_id,
        schema_version=active_schema.version,
        observed_at=observed_at,
        data=data,
        source=source,
        external_id=external_id,
    )
    session.add(category_data)
    session.commit()
    session.refresh(category_data)
    return category_data


def create_category_group(
    *,
    session: Session,
    ledger_id: uuid.UUID,
    name: str,
    description: str | None = None,
    commit: bool = True,
) -> CategoryGroup:
    _require_ledger(session=session, ledger_id=ledger_id)
    normalized_name = _normalize_name(name)

    existing = session.scalar(
        select(CategoryGroup.id).where(
            CategoryGroup.ledger_id == ledger_id,
            CategoryGroup.name == normalized_name,
        )
    )
    if existing is not None:
        raise DuplicateCategoryGroupError

    category_group = CategoryGroup(
        ledger_id=ledger_id,
        name=normalized_name,
        description=description,
        is_active=True,
    )
    session.add(category_group)
    if commit:
        session.commit()
    else:
        session.flush()
    session.refresh(category_group)
    return category_group


def list_category_groups_for_ledger(
    *,
    session: Session,
    ledger_id: uuid.UUID,
    include_archived: bool = False,
) -> list[CategoryGroup]:
    _require_ledger(session=session, ledger_id=ledger_id)

    statement = select(CategoryGroup).where(CategoryGroup.ledger_id == ledger_id)
    if not include_archived:
        statement = statement.where(CategoryGroup.is_active.is_(True))

    return list(
        session.scalars(
            statement.order_by(CategoryGroup.name.asc(), CategoryGroup.id.asc())
        ).all()
    )


def update_category_group(
    *,
    session: Session,
    ledger_id: uuid.UUID,
    category_group_id: uuid.UUID,
    name: str,
    description: str | None = None,
) -> CategoryGroup:
    _require_ledger(session=session, ledger_id=ledger_id)
    category_group = session.scalar(
        select(CategoryGroup).where(
            CategoryGroup.id == category_group_id,
            CategoryGroup.ledger_id == ledger_id,
        )
    )
    if category_group is None:
        raise CategoryGroupNotFoundError

    normalized_name = _normalize_name(name)
    existing = session.scalar(
        select(CategoryGroup.id).where(
            CategoryGroup.ledger_id == ledger_id,
            CategoryGroup.name == normalized_name,
            CategoryGroup.id != category_group_id,
        )
    )
    if existing is not None:
        raise DuplicateCategoryGroupError

    category_group.name = normalized_name
    category_group.description = description
    session.commit()
    session.refresh(category_group)
    return category_group


def create_category(
    *,
    session: Session,
    ledger_id: uuid.UUID,
    category_group_id: uuid.UUID,
    name: str,
    description: str | None = None,
    code: str,
    data_source_policy: DataSourcePolicy = DataSourcePolicy.HYBRID,
    recurrence_interval: int | None = None,
    recurrence_unit: RecurrenceUnit | None = None,
    first_due_date: date | None = None,
    currency: Currency | None = None,
    automatic_collection: bool = False,
    commit: bool = True,
) -> Category:
    ledger = _require_ledger(session=session, ledger_id=ledger_id)
    normalized_name = _normalize_name(name)

    category_group = session.scalar(
        select(CategoryGroup).where(
            CategoryGroup.id == category_group_id,
            CategoryGroup.ledger_id == ledger_id,
        )
    )
    if category_group is None:
        category_group_in_other_ledger = session.scalar(
            select(CategoryGroup.id).where(CategoryGroup.id == category_group_id)
        )
        if category_group_in_other_ledger is not None:
            raise CrossLedgerReferenceError
        raise CategoryGroupNotFoundError
    if not category_group.is_active:
        raise CategoryGroupArchivedError

    existing = session.scalar(
        select(Category.id).where(
            Category.ledger_id == ledger_id,
            Category.category_group_id == category_group_id,
            Category.name == normalized_name,
        )
    )
    if existing is not None:
        raise DuplicateCategoryError

    normalized_code = _normalize_code(code)
    while (
        session.scalar(
            select(Category.id).where(
                Category.ledger_id == ledger_id, Category.code == normalized_code
            )
        )
        is not None
    ):
        raise DuplicateCategoryCodeError

    if data_source_policy is DataSourcePolicy.MANUAL:
        recurrence_interval = recurrence_unit = first_due_date = None

    category = Category(
        ledger_id=ledger_id,
        category_group_id=category_group_id,
        name=normalized_name,
        description=description,
        is_active=True,
        code=normalized_code,
        data_source_policy=data_source_policy,
        recurrence_interval=recurrence_interval,
        recurrence_unit=recurrence_unit,
        first_due_date=first_due_date,
        automatic_collection=automatic_collection,
        currency=currency if currency is not None else ledger.default_currency,
    )
    session.add(category)
    if commit:
        session.commit()
    else:
        session.flush()
    session.refresh(category)
    return category


def update_category(
    *,
    session: Session,
    ledger_id: uuid.UUID,
    category_id: uuid.UUID,
    category_group_id: uuid.UUID | None = None,
    name: str,
    description: str | None = None,
    data_source_policy: DataSourcePolicy = DataSourcePolicy.HYBRID,
    recurrence_interval: int | None = None,
    recurrence_unit: RecurrenceUnit | None = None,
    first_due_date: date | None = None,
    currency: Currency | None = None,
    automatic_collection: bool | None = None,
) -> Category:
    _require_ledger(session=session, ledger_id=ledger_id)
    category = session.scalar(
        select(Category).where(
            Category.id == category_id,
            Category.ledger_id == ledger_id,
        )
    )
    if category is None:
        raise CategoryNotFoundError

    target_group_id = category_group_id or category.category_group_id
    category_group = session.scalar(
        select(CategoryGroup).where(
            CategoryGroup.id == target_group_id,
            CategoryGroup.ledger_id == ledger_id,
        )
    )
    if category_group is None:
        raise CategoryGroupNotFoundError
    if not category_group.is_active:
        raise CategoryGroupArchivedError

    normalized_name = _normalize_name(name)
    existing_name = session.scalar(
        select(Category.id).where(
            Category.ledger_id == ledger_id,
            Category.category_group_id == target_group_id,
            Category.name == normalized_name,
            Category.id != category_id,
        )
    )
    if existing_name is not None:
        raise DuplicateCategoryError

    category.category_group_id = target_group_id
    category.name = normalized_name
    category.description = description
    category.data_source_policy = data_source_policy
    if data_source_policy is DataSourcePolicy.MANUAL:
        recurrence_interval = recurrence_unit = first_due_date = None
    category.recurrence_interval = recurrence_interval
    category.recurrence_unit = recurrence_unit
    category.first_due_date = first_due_date
    if automatic_collection is not None:
        category.automatic_collection = automatic_collection
    if currency is not None:
        category.currency = currency
    session.commit()
    session.refresh(category)
    return category


def list_categories_for_ledger(
    *,
    session: Session,
    ledger_id: uuid.UUID,
    category_group_id: uuid.UUID | None = None,
    include_archived: bool = False,
) -> list[Category]:
    _require_ledger(session=session, ledger_id=ledger_id)

    statement = (
        select(Category)
        .where(Category.ledger_id == ledger_id)
        .execution_options(populate_existing=True)
    )
    if category_group_id is not None:
        statement = statement.where(Category.category_group_id == category_group_id)
    if not include_archived:
        statement = statement.where(Category.is_active.is_(True))

    return list(
        session.scalars(
            statement.order_by(Category.name.asc(), Category.id.asc())
        ).all()
    )


def archive_category(
    *,
    session: Session,
    ledger_id: uuid.UUID,
    category_id: uuid.UUID,
) -> Category:
    _require_ledger(session=session, ledger_id=ledger_id)

    try:
        category = category_service.archive_category(
            session=session,
            ledger_id=ledger_id,
            category_id=category_id,
        )
    except category_service.CategoryNotFoundError as exc:
        raise CategoryNotFoundError from exc

    session.commit()
    session.refresh(category)
    return category


def archive_category_group(
    *,
    session: Session,
    ledger_id: uuid.UUID,
    category_group_id: uuid.UUID,
) -> CategoryGroup:
    _require_ledger(session=session, ledger_id=ledger_id)

    try:
        category_group = category_service.archive_category_group(
            session=session,
            ledger_id=ledger_id,
            category_group_id=category_group_id,
        )
    except category_service.CategoryGroupNotFoundError as exc:
        raise CategoryGroupNotFoundError from exc
    except category_service.CategoryGroupHasActiveChildrenError as exc:
        raise CategoryGroupHasActiveChildrenError from exc

    session.commit()
    session.refresh(category_group)
    return category_group


def restore_category(
    *, session: Session, ledger_id: uuid.UUID, category_id: uuid.UUID
) -> Category:
    _require_ledger(session=session, ledger_id=ledger_id)
    try:
        category = category_service.restore_category(
            session=session,
            ledger_id=ledger_id,
            category_id=category_id,
        )
    except category_service.CategoryNotFoundError as exc:
        raise CategoryNotFoundError from exc
    except category_service.CategoryGroupNotFoundError as exc:
        raise CategoryGroupNotFoundError from exc
    except category_service.CategoryGroupHasActiveChildrenError as exc:
        raise CategoryGroupArchivedError from exc

    session.commit()
    session.refresh(category)
    return category
