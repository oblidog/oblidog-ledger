from __future__ import annotations

import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from threading import Barrier
from typing import Any

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from sqlalchemy.orm import Session

from app.core.config import settings
from app.domain import BillingPeriod, LedgerAccessRole
from app.models import Category, Ledger
from app.use_cases import categories as category_use_cases
from app.use_cases import ledgers as ledger_use_cases
from app.use_cases import obligations as obligation_use_cases
from tests.utils.ledger_domain import create_category_tree
from tests.utils.user import authentication_token_from_email, create_random_user


def _create_integration(
    client: TestClient, db: Session
) -> tuple[dict[str, Any], dict[str, str], Ledger, Category]:
    ledger, group, category = create_category_tree(db)
    headers = authentication_token_from_email(
        client=client, email=ledger.owner.email, db=db
    )
    response = client.post(
        f"{settings.API_V1_STR}/ledgers/{ledger.id}/integrations",
        headers=headers,
        json={"name": "Meter", "category_id": str(category.id)},
    )
    assert response.status_code == 201, response.text
    return response.json(), headers, ledger, category


def test_creation_returns_secret_once_and_context_is_credential_scoped(
    client: TestClient, db: Session
) -> None:
    created, headers, ledger, category = _create_integration(client, db)
    assert set(created) == {"integration", "credential", "connection_key"}
    integration = created["integration"]
    assert integration["category_id"] == str(category.id)
    assert "key" not in integration and "provider" not in integration
    connection_headers = {"Authorization": f"Bearer {created['connection_key']}"}
    context = client.get(
        f"{settings.API_V1_STR}/integration/context", headers=connection_headers
    )
    assert context.status_code == 200
    assert context.json() == {
        "integration": {
            "id": integration["id"],
            "name": "Meter",
            "enabled": True,
            "revision": 0,
        },
        "category": {
            "id": str(category.id),
            "code": category.code,
            "name": category.name,
        },
    }
    listed = client.get(
        f"{settings.API_V1_STR}/ledgers/{ledger.id}/integrations", headers=headers
    )
    assert "connection_key" not in listed.json()["data"][0]


def test_rotation_preserves_health_and_revocation_invalidates_only_that_key(
    client: TestClient, db: Session
) -> None:
    created, headers, ledger, _ = _create_integration(client, db)
    integration = created["integration"]
    first = {"Authorization": f"Bearer {created['connection_key']}"}
    started = client.post(
        f"{settings.API_V1_STR}/integration/runs/start",
        headers=first,
        json={"run_id": str(uuid.uuid4()), "expected_revision": 0},
    )
    assert started.status_code == 200
    rotated = client.post(
        f"{settings.API_V1_STR}/ledgers/{ledger.id}/integrations/{integration['id']}/credentials",
        headers=headers,
    )
    assert rotated.status_code == 201
    assert rotated.json()["connection_key"] != created["connection_key"]
    assert (
        client.get(
            f"{settings.API_V1_STR}/integration/context", headers=first
        ).status_code
        == 200
    )
    revoke = client.delete(
        f"{settings.API_V1_STR}/ledgers/{ledger.id}/integrations/{integration['id']}/credentials/{created['credential']['id']}",
        headers=headers,
    )
    assert revoke.status_code == 200
    assert (
        client.get(
            f"{settings.API_V1_STR}/integration/context", headers=first
        ).status_code
        == 401
    )
    second = {"Authorization": f"Bearer {rotated.json()['connection_key']}"}
    refreshed = client.get(
        f"{settings.API_V1_STR}/ledgers/{ledger.id}/integrations/{integration['id']}",
        headers=headers,
    )
    assert refreshed.json()["health"] == "running"
    assert (
        client.get(
            f"{settings.API_V1_STR}/integration/context", headers=second
        ).status_code
        == 200
    )


def test_credential_cannot_access_another_category_obligation(
    client: TestClient, db: Session
) -> None:
    created, _, ledger, category = _create_integration(client, db)
    other = category_use_cases.create_category(
        session=db,
        ledger_id=ledger.id,
        category_group_id=category.category_group_id,
        name="Other",
        code="OTHR",
    )
    obligation = obligation_use_cases.create_manual_obligation(
        session=db,
        ledger_id=ledger.id,
        category_code=other.code,
        period=BillingPeriod(2026, 8),
    )
    connection_headers = {"Authorization": f"Bearer {created['connection_key']}"}
    listed = client.get(
        f"{settings.API_V1_STR}/integration/obligations", headers=connection_headers
    )
    assert listed.status_code == 200 and listed.json()["count"] == 0
    response = client.get(
        f"{settings.API_V1_STR}/integration/obligations/{obligation.business_key}",
        headers=connection_headers,
    )
    assert response.status_code == 404


def test_integration_resolves_obligation_period_in_credential_category(
    client: TestClient, db: Session
) -> None:
    created, _, ledger, category = _create_integration(client, db)
    other = category_use_cases.create_category(
        session=db,
        ledger_id=ledger.id,
        category_group_id=category.category_group_id,
        name="Other",
        code="OTHR",
    )
    period = BillingPeriod(2026, 8)
    expected = obligation_use_cases.create_manual_obligation(
        session=db,
        ledger_id=ledger.id,
        category_code=category.code,
        period=period,
    )
    obligation_use_cases.create_manual_obligation(
        session=db,
        ledger_id=ledger.id,
        category_code=other.code,
        period=period,
    )
    connection_headers = {"Authorization": f"Bearer {created['connection_key']}"}

    response = client.get(
        f"{settings.API_V1_STR}/integration/obligations/2026-08",
        headers=connection_headers,
    )
    legacy_response = client.get(
        f"{settings.API_V1_STR}/integration/obligations/{expected.business_key}",
        headers=connection_headers,
    )

    assert response.status_code == 200
    assert response.json()["key"] == expected.business_key
    assert legacy_response.status_code == 200
    assert legacy_response.json()["key"] == expected.business_key


def test_integration_rejects_invalid_obligation_periods(
    client: TestClient, db: Session
) -> None:
    created, _, _, _ = _create_integration(client, db)
    connection_headers = {"Authorization": f"Bearer {created['connection_key']}"}

    for period in ("2026-13", "0000-01", "not-a-period"):
        response = client.get(
            f"{settings.API_V1_STR}/integration/obligations/{period}",
            headers=connection_headers,
        )
        assert response.status_code == 422
        assert response.json()["detail"] == "Invalid obligation period"


def test_integration_registers_initial_schema_and_writes_snapshot(
    client: TestClient, db: Session
) -> None:
    created, owner_headers, ledger, category = _create_integration(client, db)
    headers = {"Authorization": f"Bearer {created['connection_key']}"}
    url = f"{settings.API_V1_STR}/integration/category/schema"
    schema = {
        "type": "object",
        "$defs": {"reading": {"type": "number", "maximum": 1e20}},
        "properties": {"reading": {"$ref": "#/$defs/reading"}},
        "required": ["reading"],
        "additionalProperties": False,
    }
    rejected = client.put(
        url, headers=headers, json={"schema": schema, "category_id": str(uuid.uuid4())}
    )
    assert rejected.status_code == 422

    response = client.put(url, headers=headers, json={"schema": schema})
    assert response.status_code == 201, response.text
    registered = response.json()
    assert registered["schema"] == schema
    assert isinstance(registered["schema"]["$defs"]["reading"]["maximum"], int)
    assert registered["version"] == 1
    assert registered["is_active"] is True

    retried = client.put(
        url, headers=headers, json={"schema": dict(reversed(list(schema.items())))}
    )
    assert retried.status_code == 200, retried.text
    assert retried.json() == registered

    snapshot = client.post(
        f"{settings.API_V1_STR}/integration/category/data-records",
        headers=headers,
        json={"observed_at": "2026-08-01T10:00:00Z", "data": {"reading": 10}},
    )
    assert snapshot.status_code == 200, snapshot.text
    assert snapshot.json()["schema_version"] == 1

    conflict = client.put(
        url, headers=headers, json={"schema": {**schema, "title": "New title"}}
    )
    assert conflict.status_code == 409, conflict.text
    assert conflict.json()["code"] == "category_schema_conflict"
    assert conflict.json()["params"] == {"active_schema_version": 1}

    history = client.get(
        f"{settings.API_V1_STR}/ledgers/{ledger.id}/categories/{category.id}/data-schemas",
        headers=owner_headers,
    )
    assert history.status_code == 200
    assert history.json() == {"data": [registered], "count": 1}

    other, _, _, _ = _create_integration(client, db)
    other_headers = {"Authorization": f"Bearer {other['connection_key']}"}
    assert client.get(url, headers=other_headers).status_code == 404


def test_concurrent_integration_schema_registration_creates_one_version(
    client: TestClient, db: Session
) -> None:
    created, _, _, _ = _create_integration(client, db)
    headers = {"Authorization": f"Bearer {created['connection_key']}"}
    url = f"{settings.API_V1_STR}/integration/category/schema"
    ready = Barrier(2, timeout=5)

    def register_schema() -> Response:
        ready.wait()
        return client.put(url, headers=headers, json={"schema": {"type": "object"}})

    with ThreadPoolExecutor(max_workers=2) as pool:
        requests = [pool.submit(register_schema) for _ in range(2)]
        responses = [request.result(timeout=10) for request in requests]

    assert sorted(response.status_code for response in responses) == [200, 201]
    first, second = responses
    assert first.json() == second.json()
    assert first.json()["version"] == 1


def test_integration_accepts_schema_that_recurses_into_properties(
    client: TestClient, db: Session
) -> None:
    created, _, _, _ = _create_integration(client, db)
    headers = {"Authorization": f"Bearer {created['connection_key']}"}
    response = client.put(
        f"{settings.API_V1_STR}/integration/category/schema",
        headers=headers,
        json={
            "schema": {
                "type": "object",
                "$ref": "#/$defs/node",
                "$defs": {
                    "node": {
                        "type": "object",
                        "properties": {"child": {"$ref": "#/$defs/node"}},
                    }
                },
            }
        },
    )
    assert response.status_code == 201, response.text

    snapshot = client.post(
        f"{settings.API_V1_STR}/integration/category/data-records",
        headers=headers,
        json={"observed_at": "2026-08-01T10:00:00Z", "data": {"child": {"child": {}}}},
    )
    assert snapshot.status_code == 200, snapshot.text


@pytest.mark.parametrize(
    "schema",
    [
        {"type": "array"},
        {"type": "object", "required": "reading"},
        {"type": "object", "$ref": "#"},
        {"type": "object", "allOf": [{"$ref": "#"}]},
        {
            "type": "object",
            "$ref": "#/$defs/first",
            "$defs": {
                "first": {"$ref": "#/$defs/second"},
                "second": {"$ref": "#/$defs/first"},
            },
        },
        {"type": "object", "required": ["reading"], "$ref": "#/required/x"},
        {"type": "object", "examples": [{"type": 5}], "$ref": "#/examples/0"},
        {"type": "object", "properties": {"reading": {"$ref": "#/$defs/missing"}}},
        {"type": "object", "properties": {"reading": {"$ref": "#missing"}}},
        {
            "type": "object",
            "properties": {"reading": {"$ref": "https://example.com/schema.json"}},
        },
    ],
)
def test_integration_rejects_invalid_category_schemas(
    client: TestClient, db: Session, schema: dict[str, Any]
) -> None:
    created, _, _, _ = _create_integration(client, db)
    headers = {"Authorization": f"Bearer {created['connection_key']}"}
    url = f"{settings.API_V1_STR}/integration/category/schema"

    response = client.put(url, headers=headers, json={"schema": schema})
    assert response.status_code == 422, response.text
    assert response.json()["code"] == "category_schema_invalid"
    assert client.get(url, headers=headers).status_code == 404


def test_schema_proposal_requires_user_approval_and_preserves_history(
    client: TestClient, db: Session
) -> None:
    created, owner, ledger, category = _create_integration(client, db)
    runner = {"Authorization": f"Bearer {created['connection_key']}"}
    root = f"{settings.API_V1_STR}/integration/category"
    category_url = f"{settings.API_V1_STR}/ledgers/{ledger.id}/categories/{category.id}"
    review_url = f"{category_url}/data-schema-proposal"
    initial = {"type": "object", "properties": {"reading": {"type": "number"}}}
    proposed = {**initial, "required": ["reading"]}

    assert (
        client.put(
            f"{root}/schema", headers=runner, json={"schema": initial}
        ).status_code
        == 201
    )
    snapshot = {"observed_at": "2026-08-01T10:00:00Z", "data": {}}
    old_record = client.post(f"{root}/data-records", headers=runner, json=snapshot)
    assert old_record.status_code == 200
    assert old_record.json()["schema_version"] == 1

    assert client.get(review_url, headers=owner).json() is None
    submission = {"schema": proposed, "expected_active_version": 1}
    submitted = client.put(f"{root}/schema-proposal", headers=runner, json=submission)
    assert submitted.status_code == 200, submitted.text
    proposal = submitted.json()
    assert proposal["integration_id"] == created["integration"]["id"]
    assert proposal["integration_name"] == "Meter"
    assert proposal["base_version"] == 1
    assert proposal["proposed_schema"] == proposed
    assert (
        client.put(f"{root}/schema-proposal", headers=runner, json=submission).json()
        == proposal
    )
    assert client.get(review_url, headers=owner).json() == proposal
    assert client.get(f"{root}/schema", headers=runner).json()["schema"] == initial

    _, foreign_owner, _, _ = _create_integration(client, db)
    approval = {"proposal_id": proposal["id"], "expected_active_version": 1}
    assert client.get(review_url, headers=foreign_owner).status_code == 404
    assert (
        client.post(
            f"{review_url}/approve", headers=foreign_owner, json=approval
        ).status_code
        == 404
    )
    assert (
        client.post(f"{review_url}/approve", headers=runner, json=approval).status_code
        == 403
    )

    for role in (LedgerAccessRole.VIEWER, LedgerAccessRole.EDITOR):
        user = create_random_user(db)
        ledger_use_cases.share_ledger(
            session=db, ledger_id=ledger.id, target_user_id=user.id, role=role
        )
        headers = authentication_token_from_email(
            client=client, email=user.email, db=db
        )
        assert client.get(review_url, headers=headers).json() == proposal
        approved = client.post(f"{review_url}/approve", headers=headers, json=approval)
        if role is LedgerAccessRole.VIEWER:
            assert approved.status_code == 404

    assert approved.status_code == 200, approved.text
    assert approved.json()["schema"] == proposed
    assert approved.json()["version"] == 2
    assert client.get(review_url, headers=owner).json() is None

    retry = client.post(f"{review_url}/approve", headers=owner, json=approval)
    assert retry.status_code == 409
    assert retry.json()["code"] == "category_schema_proposal_stale"
    assert (
        client.post(f"{root}/data-records", headers=runner, json=snapshot).status_code
        == 422
    )

    snapshot["data"] = {"reading": 5}
    record = client.post(f"{root}/data-records", headers=runner, json=snapshot)
    assert record.status_code == 200
    assert record.json()["schema_version"] == 2
    history = client.get(f"{root}/data-records", headers=runner).json()["data"]
    assert {item["id"]: item["schema_version"] for item in history} == {
        old_record.json()["id"]: 1,
        record.json()["id"]: 2,
    }


def test_only_submitting_integration_can_withdraw_its_pending_schema_proposal(
    client: TestClient, db: Session
) -> None:
    created, owner, ledger, category = _create_integration(client, db)
    runner = {"Authorization": f"Bearer {created['connection_key']}"}
    root = f"{settings.API_V1_STR}/integration/category"
    ledger_url = f"{settings.API_V1_STR}/ledgers/{ledger.id}"
    review_url = f"{ledger_url}/categories/{category.id}/data-schema-proposal"
    initial = {"type": "object"}
    rollback = {"schema": initial, "expected_active_version": 1}

    registered = client.put(f"{root}/schema", headers=runner, json={"schema": initial})
    assert registered.status_code == 201
    submitted = client.put(
        f"{root}/schema-proposal",
        headers=runner,
        json={**rollback, "schema": {**initial, "title": "Next schema"}},
    )
    assert submitted.status_code == 200
    proposal = submitted.json()

    other = client.post(
        f"{ledger_url}/integrations",
        headers=owner,
        json={"name": "Other source", "category_id": str(category.id)},
    )
    assert other.status_code == 201
    other_runner = {"Authorization": f"Bearer {other.json()['connection_key']}"}
    untouched = client.put(
        f"{root}/schema-proposal", headers=other_runner, json=rollback
    )
    assert untouched.status_code == 409
    assert untouched.json()["code"] == "category_schema_already_active"
    assert client.get(review_url, headers=owner).json() == proposal

    withdrawn = client.put(f"{root}/schema-proposal", headers=runner, json=rollback)
    assert withdrawn.status_code == 204
    assert withdrawn.content == b""
    assert client.get(review_url, headers=owner).json() is None

    stale = client.post(
        f"{review_url}/approve",
        headers=owner,
        json={"proposal_id": proposal["id"], "expected_active_version": 1},
    )
    assert stale.status_code == 409
    assert stale.json()["code"] == "category_schema_proposal_stale"
    assert client.get(f"{root}/schema", headers=runner).json() == registered.json()


def test_schema_proposal_cannot_be_approved_after_replacement_or_manual_update(
    client: TestClient, db: Session
) -> None:
    created, owner, ledger, category = _create_integration(client, db)
    runner = {"Authorization": f"Bearer {created['connection_key']}"}
    root = f"{settings.API_V1_STR}/integration/category"
    category_url = f"{settings.API_V1_STR}/ledgers/{ledger.id}/categories/{category.id}"
    review_url = f"{category_url}/data-schema-proposal"
    initial = {"type": "object"}
    schema = {**initial, "title": "First"}
    submission = {"schema": schema, "expected_active_version": 1}

    missing = client.put(f"{root}/schema-proposal", headers=runner, json=submission)
    assert missing.status_code == 409
    assert missing.json()["code"] == "category_schema_not_configured"
    assert (
        client.put(
            f"{root}/schema", headers=runner, json={"schema": initial}
        ).status_code
        == 201
    )

    unchanged = client.put(
        f"{root}/schema-proposal",
        headers=runner,
        json={**submission, "schema": initial},
    )
    assert unchanged.status_code == 409
    assert unchanged.json()["code"] == "category_schema_already_active"
    invalid = client.put(
        f"{root}/schema-proposal",
        headers=runner,
        json={**submission, "schema": {"type": "array"}},
    )
    assert invalid.status_code == 422

    first = client.put(f"{root}/schema-proposal", headers=runner, json=submission)
    assert first.status_code == 200
    replacement = client.put(
        f"{root}/schema-proposal",
        headers=runner,
        json={**submission, "schema": {**schema, "title": "Second"}},
    )
    assert replacement.status_code == 200
    assert first.json()["id"] != replacement.json()["id"]

    obsolete = client.post(
        f"{review_url}/approve",
        headers=owner,
        json={"proposal_id": first.json()["id"], "expected_active_version": 1},
    )
    assert obsolete.status_code == 409

    manual = client.post(
        f"{category_url}/data-schema",
        headers=owner,
        json={"schema": {**initial, "title": "Manual"}},
    )
    assert manual.status_code == 200
    assert manual.json()["version"] == 2
    stale = client.post(
        f"{review_url}/approve",
        headers=owner,
        json={"proposal_id": replacement.json()["id"], "expected_active_version": 1},
    )
    assert stale.status_code == 409
    assert stale.json()["code"] == "category_schema_proposal_stale"
    stale_submission = client.put(
        f"{root}/schema-proposal", headers=runner, json=submission
    )
    assert stale_submission.status_code == 409
    assert stale_submission.json()["params"] == {"active_schema_version": 2}
    assert client.get(f"{root}/schema", headers=runner).json() == manual.json()


def test_integration_derives_category_data_and_component_source_from_context(
    client: TestClient, db: Session
) -> None:
    created, _, ledger, category = _create_integration(client, db)
    category_use_cases.set_category_data_schema(
        session=db,
        ledger_id=ledger.id,
        category_id=category.id,
        schema={
            "type": "object",
            "properties": {"reading": {"type": "number"}},
            "required": ["reading"],
        },
    )
    obligation_use_cases.create_manual_obligation(
        session=db,
        ledger_id=ledger.id,
        category_code=category.code,
        period=BillingPeriod(2026, 8),
    )
    connection_headers = {"Authorization": f"Bearer {created['connection_key']}"}

    rejected_data = client.post(
        f"{settings.API_V1_STR}/integration/category/data-records",
        headers=connection_headers,
        json={
            "observed_at": datetime(2026, 8, 1, tzinfo=UTC).isoformat(),
            "data": {"reading": 10},
            "source": "forged-source",
        },
    )
    assert rejected_data.status_code == 422

    category_data = client.post(
        f"{settings.API_V1_STR}/integration/category/data-records",
        headers=connection_headers,
        json={
            "observed_at": datetime(2026, 8, 1, tzinfo=UTC).isoformat(),
            "data": {"reading": 10},
            "external_id": "reading-1",
        },
    )
    assert category_data.status_code == 200
    assert category_data.json()["source"] == "Meter"

    component_url = (
        f"{settings.API_V1_STR}/integration/obligations/2026-08/components/upsert"
    )
    rejected_component = client.put(
        component_url,
        headers=connection_headers,
        json={
            "type": "invoice",
            "label": "August invoice",
            "external_id": "FV/2026/08/12345",
            "source": "forged-source",
        },
    )
    assert rejected_component.status_code == 422

    component = client.put(
        component_url,
        headers=connection_headers,
        json={
            "type": "invoice",
            "label": "August invoice",
            "external_id": "FV/2026/08/12345",
        },
    )
    assert component.status_code == 200
    assert component.json()["result"] == "created"
    assert component.json()["component"]["source"] == "Meter"

    unchanged_component = client.put(
        component_url,
        headers=connection_headers,
        json={
            "type": "invoice",
            "label": "August invoice",
            "external_id": "FV/2026/08/12345",
        },
    )
    assert unchanged_component.status_code == 200
    assert unchanged_component.json()["result"] == "unchanged"


def test_integration_obligation_actions_are_attributed_to_the_current_run(
    client: TestClient, db: Session
) -> None:
    created, owner_headers, ledger, category = _create_integration(client, db)
    period = BillingPeriod(2026, 8)
    obligation = obligation_use_cases.create_manual_obligation(
        session=db,
        ledger_id=ledger.id,
        category_code=category.code,
        period=period,
    )
    connection_headers = {"Authorization": f"Bearer {created['connection_key']}"}
    run_id = uuid.uuid4()
    started = client.post(
        f"{settings.API_V1_STR}/integration/runs/start",
        headers=connection_headers,
        json={"run_id": str(run_id), "expected_revision": 0},
    )
    assert started.status_code == 200, started.text

    updated = client.patch(
        f"{settings.API_V1_STR}/integration/obligations/2026-08",
        headers=connection_headers,
        json={"current_amount": "77.40"},
    )
    assert updated.status_code == 200, updated.text

    history = client.get(
        f"{settings.API_V1_STR}/ledgers/{ledger.id}/obligations/"
        f"{obligation.business_key}/actions",
        headers=owner_headers,
    )
    assert history.status_code == 200
    action = history.json()["data"][0]
    integration_id = created["integration"]["id"]
    assert action["action"] == "values_updated"
    assert action["actor_type"] == "integration"
    assert action["actor_id"] == integration_id
    assert action["actor_display_name"] == "Meter"
    assert action["integration_id"] == integration_id
    assert action["run_id"] == str(run_id)


@pytest.mark.parametrize("caller", ["regular", "integration"])
def test_category_data_history_preserves_filters_order_and_access_boundaries(
    client: TestClient, db: Session, caller: str
) -> None:
    created, headers, ledger, category = _create_integration(client, db)
    schema = {
        "type": "object",
        "properties": {"reading": {"type": "number"}},
        "required": ["reading"],
    }
    category_use_cases.set_category_data_schema(
        session=db, ledger_id=ledger.id, category_id=category.id, schema=schema
    )
    records = []
    for reading, day in enumerate((1, 2, 2, 3)):
        if reading == 2:
            category_use_cases.set_category_data_schema(
                session=db, ledger_id=ledger.id, category_id=category.id, schema=schema
            )
        records.append(
            category_use_cases.create_category_data_record(
                session=db,
                ledger_id=ledger.id,
                category_id=category.id,
                observed_at=datetime(2026, 1, day, tzinfo=UTC),
                data={"reading": reading},
            )
        )
    other_category = category_use_cases.create_category(
        session=db,
        ledger_id=ledger.id,
        category_group_id=category.category_group_id,
        name="Other history",
        code="OTHR",
    )
    foreign_ledger, _, foreign_category = create_category_tree(db)
    for other_ledger, other in (
        (ledger, other_category),
        (foreign_ledger, foreign_category),
    ):
        category_use_cases.set_category_data_schema(
            session=db, ledger_id=other_ledger.id, category_id=other.id, schema=schema
        )
        category_use_cases.create_category_data_record(
            session=db,
            ledger_id=other_ledger.id,
            category_id=other.id,
            observed_at=datetime(2026, 1, 2, tzinfo=UTC),
            data={"reading": 999},
        )
    if caller == "integration":
        url = f"{settings.API_V1_STR}/integration/category/data-records"
        from_param, to_param = "from", "to"
        headers = {"Authorization": f"Bearer {created['connection_key']}"}
    else:
        url = f"{settings.API_V1_STR}/ledgers/{ledger.id}/categories/{category.id}/data-records"
        from_param, to_param = "observed_from", "observed_to"

    expected = sorted(
        records, key=lambda record: (record.observed_at, record.id), reverse=True
    )
    response = client.get(url, headers=headers)
    assert response.status_code == 200, response.text
    assert set(response.json()) == {"data", "count"}
    assert response.json()["count"] == 4
    assert [record["id"] for record in response.json()["data"]] == [
        str(record.id) for record in expected
    ]
    assert {record["schema_version"] for record in response.json()["data"]} == {1, 2}

    boundary = datetime(2026, 1, 2, tzinfo=UTC).isoformat()
    params: dict[str, str | int] = {
        from_param: boundary,
        to_param: boundary,
        "limit": 1,
        "offset": 1,
    }
    page = client.get(url, headers=headers, params=params)
    assert page.status_code == 200, page.text
    assert page.json()["count"] == 2
    assert [record["id"] for record in page.json()["data"]] == [str(expected[2].id)]

    params["offset"] = 2
    empty_page = client.get(url, headers=headers, params=params)
    assert empty_page.status_code == 200
    assert empty_page.json() == {"data": [], "count": 2}

    for query, expected_count in (
        ({from_param: boundary}, 3),
        ({to_param: boundary}, 3),
        ({from_param: datetime(2027, 1, 1, tzinfo=UTC).isoformat()}, 0),
    ):
        filtered = client.get(url, headers=headers, params=query)
        assert filtered.status_code == 200, filtered.text
        assert filtered.json()["count"] == expected_count
        assert len(filtered.json()["data"]) == expected_count

    for invalid_query in ({"limit": 0}, {"limit": 101}, {"offset": -1}):
        assert client.get(url, headers=headers, params=invalid_query).status_code == 422


@pytest.mark.parametrize("year", [999, 1969, 2200])
def test_integration_can_read_and_update_existing_out_of_range_periods(
    client: TestClient, db: Session, year: int
) -> None:
    created, _, ledger, category = _create_integration(client, db)
    obligation = obligation_use_cases.create_manual_obligation(
        session=db,
        ledger_id=ledger.id,
        category_code=category.code,
        period=BillingPeriod(2026, 8),
    )
    obligation.period_year = year
    db.commit()
    headers = {"Authorization": f"Bearer {created['connection_key']}"}
    url = f"{settings.API_V1_STR}/integration/obligations/{year:04d}-08"
    response = client.get(url, headers=headers)
    assert response.status_code == 200
    assert response.json()["period"]["year"] == year
    updated = client.patch(url, headers=headers, json={"current_amount": "12.34"})
    assert updated.status_code == 200
    assert updated.json()["current_amount"] == "12.34"
