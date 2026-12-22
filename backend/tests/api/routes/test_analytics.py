import uuid
from datetime import date
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.config import settings
from app.domain import (
    BillingPeriod,
    Currency,
    ObligationKey,
    ObligationLifecycle,
    ValueState,
)
from app.models import Category, Obligation, ObligationComponent
from app.use_cases import categories as category_use_cases
from app.use_cases import ledgers as ledger_use_cases
from app.use_cases import obligations as obligation_use_cases
from tests.utils.user import authentication_token_from_email, create_random_user
from tests.utils.utils import random_lower_string

PERIOD = BillingPeriod(2026, 8)


def _create_obligation(
    db: Session,
    *,
    ledger_id: uuid.UUID,
    code: str,
    amount: Decimal | None,
    currency: Currency = Currency.PLN,
) -> Obligation:
    group = category_use_cases.create_category_group(
        session=db, ledger_id=ledger_id, name=f"group-{code}"
    )
    category_use_cases.create_category(
        session=db,
        ledger_id=ledger_id,
        category_group_id=group.id,
        name=f"Category {code}",
        code=code,
        currency=currency,
    )
    return obligation_use_cases.create_manual_obligation(
        session=db,
        ledger_id=ledger_id,
        category_code=code,
        period=PERIOD,
        data_ready=amount is not None,
        current_amount=amount,
        due_date=date(2026, 8, 20) if amount is not None else None,
    )


def _summary_url(ledger_id: uuid.UUID) -> str:
    return (
        f"{settings.API_V1_STR}/ledgers/{ledger_id}/analytics/period-summary"
        "?year=2026&month=8"
    )


def _create_history_category(
    db: Session,
    *,
    ledger_id: uuid.UUID,
    currency: Currency = Currency.PLN,
    code: str = "HIST",
) -> Category:
    group = category_use_cases.create_category_group(
        session=db, ledger_id=ledger_id, name=f"group-{random_lower_string()}"
    )
    return category_use_cases.create_category(
        session=db,
        ledger_id=ledger_id,
        category_group_id=group.id,
        name=f"Category {random_lower_string()}",
        code=code,
        currency=currency,
    )


def _create_history_obligation(
    db: Session,
    *,
    ledger_id: uuid.UUID,
    category_code: str,
    period: BillingPeriod,
    amount: Decimal | None,
) -> Obligation:
    return obligation_use_cases.create_manual_obligation(
        session=db,
        ledger_id=ledger_id,
        category_code=category_code,
        period=period,
        data_ready=amount is not None,
        current_amount=amount,
        due_date=date(period.year, period.month, 20) if amount is not None else None,
    )


@pytest.mark.parametrize(
    ("paid_indexes", "expected_paid_count", "expected_paid_percentage"),
    [({0, 1}, 2, "100"), (set(), 0, "0"), ({0}, 1, "50")],
)
def test_period_summary_reports_all_none_and_partially_paid_obligations(
    client: TestClient,
    db: Session,
    paid_indexes: set[int],
    expected_paid_count: int,
    expected_paid_percentage: str,
) -> None:
    owner = create_random_user(db)
    headers = authentication_token_from_email(client=client, email=owner.email, db=db)
    ledger = ledger_use_cases.create_ledger(
        session=db, owner_user_id=owner.id, name=f"ledger-{random_lower_string()}"
    )
    obligations = [
        _create_obligation(db, ledger_id=ledger.id, code=code, amount=Decimal("50.00"))
        for code in ("PAID", "UNPD")
    ]
    for index in paid_indexes:
        obligation_use_cases.mark_obligation_paid(
            session=db,
            ledger_id=ledger.id,
            key=ObligationKey.parse(obligations[index].business_key),
        )

    response = client.get(_summary_url(ledger.id), headers=headers)

    assert response.status_code == 200
    assert response.json() == {
        "period": {"year": 2026, "month": 8},
        "total_obligation_count": 2,
        "paid_obligation_count": expected_paid_count,
        "paid_percentage": expected_paid_percentage,
        "unknown_amount_count": 0,
        "is_complete": True,
        "amount_summaries": [
            {
                "currency": "PLN",
                "total_known_amount": "100.00",
                "paid_known_amount": f"{expected_paid_count * 50}.00",
                "paid_percentage": expected_paid_percentage,
            }
        ],
    }


def test_period_summary_keeps_unknown_amounts_and_currencies_separate(
    client: TestClient, db: Session
) -> None:
    owner = create_random_user(db)
    headers = authentication_token_from_email(client=client, email=owner.email, db=db)
    ledger = ledger_use_cases.create_ledger(
        session=db, owner_user_id=owner.id, name=f"ledger-{random_lower_string()}"
    )
    paid_pln = _create_obligation(
        db, ledger_id=ledger.id, code="PAID", amount=Decimal("50.00")
    )
    _create_obligation(db, ledger_id=ledger.id, code="UNPD", amount=Decimal("50.00"))
    paid_eur = _create_obligation(
        db,
        ledger_id=ledger.id,
        code="EURO",
        amount=Decimal("20.00"),
        currency=Currency.EUR,
    )
    _create_obligation(db, ledger_id=ledger.id, code="UNKN", amount=None)
    for obligation in (paid_pln, paid_eur):
        obligation_use_cases.mark_obligation_paid(
            session=db,
            ledger_id=ledger.id,
            key=ObligationKey.parse(obligation.business_key),
        )

    other_ledger = ledger_use_cases.create_ledger(
        session=db, owner_user_id=owner.id, name=f"ledger-{random_lower_string()}"
    )
    _create_obligation(
        db, ledger_id=other_ledger.id, code="OTHR", amount=Decimal("999.00")
    )

    response = client.get(_summary_url(ledger.id), headers=headers)

    assert response.status_code == 200
    assert response.json()["total_obligation_count"] == 4
    assert response.json()["paid_obligation_count"] == 2
    assert response.json()["paid_percentage"] == "50"
    assert response.json()["unknown_amount_count"] == 1
    assert response.json()["is_complete"] is False
    assert response.json()["amount_summaries"] == [
        {
            "currency": "EUR",
            "total_known_amount": "20.00",
            "paid_known_amount": "20.00",
            "paid_percentage": "100",
        },
        {
            "currency": "PLN",
            "total_known_amount": "100.00",
            "paid_known_amount": "50.00",
            "paid_percentage": "50",
        },
    ]


def test_period_summary_includes_known_draft_and_error_amounts(
    client: TestClient, db: Session
) -> None:
    owner = create_random_user(db)
    headers = authentication_token_from_email(client=client, email=owner.email, db=db)
    ledger = ledger_use_cases.create_ledger(
        session=db, owner_user_id=owner.id, name=f"ledger-{random_lower_string()}"
    )
    paid = _create_obligation(
        db, ledger_id=ledger.id, code="PAID", amount=Decimal("10.00")
    )
    draft = _create_obligation(
        db, ledger_id=ledger.id, code="DRFT", amount=Decimal("30.00")
    )
    error = _create_obligation(
        db, ledger_id=ledger.id, code="ERRO", amount=Decimal("60.00")
    )
    obligation_use_cases.mark_obligation_paid(
        session=db,
        ledger_id=ledger.id,
        key=ObligationKey.parse(paid.business_key),
    )
    draft.lifecycle = ObligationLifecycle.DRAFT
    error.lifecycle = ObligationLifecycle.ERROR
    db.commit()

    response = client.get(_summary_url(ledger.id), headers=headers)

    assert response.status_code == 200
    assert response.json()["paid_obligation_count"] == 1
    assert response.json()["total_obligation_count"] == 3
    assert response.json()["paid_percentage"] == "33.33"
    assert response.json()["amount_summaries"] == [
        {
            "currency": "PLN",
            "total_known_amount": "100.00",
            "paid_known_amount": "10.00",
            "paid_percentage": "10",
        }
    ]


def test_period_summary_excludes_missing_error_amount_from_amount_totals(
    client: TestClient, db: Session
) -> None:
    owner = create_random_user(db)
    headers = authentication_token_from_email(client=client, email=owner.email, db=db)
    ledger = ledger_use_cases.create_ledger(
        session=db, owner_user_id=owner.id, name=f"ledger-{random_lower_string()}"
    )
    known = _create_obligation(
        db, ledger_id=ledger.id, code="KNWN", amount=Decimal("40.00")
    )
    unknown_error = _create_obligation(
        db, ledger_id=ledger.id, code="UNKN", amount=None
    )
    known.lifecycle = ObligationLifecycle.READY
    unknown_error.lifecycle = ObligationLifecycle.ERROR
    db.commit()

    response = client.get(_summary_url(ledger.id), headers=headers)

    assert response.status_code == 200
    assert response.json()["unknown_amount_count"] == 1
    assert response.json()["is_complete"] is False
    assert response.json()["amount_summaries"] == [
        {
            "currency": "PLN",
            "total_known_amount": "40.00",
            "paid_known_amount": "0.00",
            "paid_percentage": "0",
        }
    ]


def test_period_summary_returns_no_amount_percentage_for_zero_total(
    client: TestClient, db: Session
) -> None:
    owner = create_random_user(db)
    headers = authentication_token_from_email(client=client, email=owner.email, db=db)
    ledger = ledger_use_cases.create_ledger(
        session=db, owner_user_id=owner.id, name=f"ledger-{random_lower_string()}"
    )
    _create_obligation(db, ledger_id=ledger.id, code="ZERO", amount=Decimal("0.00"))

    response = client.get(_summary_url(ledger.id), headers=headers)

    assert response.status_code == 200
    assert response.json()["amount_summaries"] == [
        {
            "currency": "PLN",
            "total_known_amount": "0.00",
            "paid_known_amount": "0.00",
            "paid_percentage": None,
        }
    ]


def test_period_summary_rounds_percentages_to_two_decimal_places(
    client: TestClient, db: Session
) -> None:
    owner = create_random_user(db)
    headers = authentication_token_from_email(client=client, email=owner.email, db=db)
    ledger = ledger_use_cases.create_ledger(
        session=db, owner_user_id=owner.id, name="rounded-percentages"
    )
    obligations = [
        _create_obligation(db, ledger_id=ledger.id, code=code, amount=Decimal("10"))
        for code in ("ONEE", "TWOO", "THRE")
    ]
    for obligation in obligations[:2]:
        obligation_use_cases.mark_obligation_paid(
            session=db,
            ledger_id=ledger.id,
            key=ObligationKey.parse(obligation.business_key),
        )

    response = client.get(_summary_url(ledger.id), headers=headers)

    assert response.status_code == 200
    assert response.json()["paid_percentage"] == "66.67"
    assert response.json()["amount_summaries"][0]["paid_percentage"] == "66.67"


def test_period_summary_excludes_canceled_obligations(
    client: TestClient, db: Session
) -> None:
    owner = create_random_user(db)
    headers = authentication_token_from_email(client=client, email=owner.email, db=db)
    ledger = ledger_use_cases.create_ledger(
        session=db, owner_user_id=owner.id, name=f"ledger-{random_lower_string()}"
    )
    paid = _create_obligation(
        db, ledger_id=ledger.id, code="PAID", amount=Decimal("50.00")
    )
    canceled = _create_obligation(
        db, ledger_id=ledger.id, code="CNCL", amount=Decimal("50.00")
    )
    obligation_use_cases.mark_obligation_paid(
        session=db,
        ledger_id=ledger.id,
        key=ObligationKey.parse(paid.business_key),
    )
    canceled.lifecycle = ObligationLifecycle.CANCELED
    db.commit()

    response = client.get(_summary_url(ledger.id), headers=headers)

    assert response.status_code == 200
    assert response.json()["total_obligation_count"] == 1
    assert response.json()["paid_obligation_count"] == 1
    assert response.json()["paid_percentage"] == "100"
    assert response.json()["unknown_amount_count"] == 0
    assert response.json()["is_complete"] is True
    assert response.json()["amount_summaries"] == [
        {
            "currency": "PLN",
            "total_known_amount": "50.00",
            "paid_known_amount": "50.00",
            "paid_percentage": "100",
        }
    ]


def test_period_summary_for_an_empty_period_is_complete_without_percentages(
    client: TestClient, db: Session
) -> None:
    owner = create_random_user(db)
    headers = authentication_token_from_email(client=client, email=owner.email, db=db)
    ledger = ledger_use_cases.create_ledger(
        session=db, owner_user_id=owner.id, name=f"ledger-{random_lower_string()}"
    )

    response = client.get(_summary_url(ledger.id), headers=headers)

    assert response.status_code == 200
    assert response.json() == {
        "period": {"year": 2026, "month": 8},
        "total_obligation_count": 0,
        "paid_obligation_count": 0,
        "paid_percentage": None,
        "unknown_amount_count": 0,
        "is_complete": True,
        "amount_summaries": [],
    }


def test_category_history_is_continuous_and_distinguishes_missing_and_unknown(
    client: TestClient, db: Session
) -> None:
    owner = create_random_user(db)
    headers = authentication_token_from_email(client=client, email=owner.email, db=db)
    ledger = ledger_use_cases.create_ledger(
        session=db, owner_user_id=owner.id, name=f"ledger-{random_lower_string()}"
    )
    category = _create_history_category(db, ledger_id=ledger.id, currency=Currency.EUR)
    _create_history_obligation(
        db,
        ledger_id=ledger.id,
        category_code=category.code,
        period=BillingPeriod(2025, 12),
        amount=Decimal("10.00"),
    )
    _create_history_obligation(
        db,
        ledger_id=ledger.id,
        category_code=category.code,
        period=BillingPeriod(2026, 2),
        amount=None,
    )

    response = client.get(
        f"{settings.API_V1_STR}/ledgers/{ledger.id}/analytics/categories/"
        f"{category.id}/history?from=2025-12&to=2026-02",
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json()["points"] == [
        {
            "period": {"year": 2025, "month": 12},
            "state": "known",
            "current_amount": "10.00",
            "currency": "EUR",
        },
        {
            "period": {"year": 2026, "month": 1},
            "state": "missing",
            "current_amount": None,
            "currency": "EUR",
        },
        {
            "period": {"year": 2026, "month": 2},
            "state": "unknown",
            "current_amount": None,
            "currency": "EUR",
        },
    ]


def test_category_history_preserves_each_obligations_currency(
    client: TestClient, db: Session
) -> None:
    owner = create_random_user(db)
    headers = authentication_token_from_email(client=client, email=owner.email, db=db)
    ledger = ledger_use_cases.create_ledger(
        session=db, owner_user_id=owner.id, name=f"ledger-{random_lower_string()}"
    )
    category = _create_history_category(db, ledger_id=ledger.id, currency=Currency.PLN)
    _create_history_obligation(
        db,
        ledger_id=ledger.id,
        category_code=category.code,
        period=BillingPeriod(2025, 12),
        amount=Decimal("10.00"),
    )
    category_use_cases.update_category(
        session=db,
        ledger_id=ledger.id,
        category_id=category.id,
        name=category.name,
        currency=Currency.EUR,
    )
    _create_history_obligation(
        db,
        ledger_id=ledger.id,
        category_code=category.code,
        period=BillingPeriod(2026, 1),
        amount=Decimal("20.00"),
    )

    response = client.get(
        f"{settings.API_V1_STR}/ledgers/{ledger.id}/analytics/categories/"
        f"{category.id}/history?from=2025-12&to=2026-01",
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json()["points"] == [
        {
            "period": {"year": 2025, "month": 12},
            "state": "known",
            "current_amount": "10.00",
            "currency": "PLN",
        },
        {
            "period": {"year": 2026, "month": 1},
            "state": "known",
            "current_amount": "20.00",
            "currency": "EUR",
        },
    ]


def test_category_history_is_scoped_to_its_ledger_and_validates_ranges(
    client: TestClient, db: Session
) -> None:
    owner = create_random_user(db)
    headers = authentication_token_from_email(client=client, email=owner.email, db=db)
    ledger = ledger_use_cases.create_ledger(
        session=db, owner_user_id=owner.id, name=f"ledger-{random_lower_string()}"
    )
    other_ledger = ledger_use_cases.create_ledger(
        session=db, owner_user_id=owner.id, name=f"ledger-{random_lower_string()}"
    )
    category = _create_history_category(db, ledger_id=other_ledger.id)
    base_url = (
        f"{settings.API_V1_STR}/ledgers/{ledger.id}/analytics/categories/"
        f"{category.id}/history"
    )

    wrong_ledger = client.get(f"{base_url}?from=2026-01&to=2026-01", headers=headers)
    invalid_range = client.get(f"{base_url}?from=2026-02&to=2026-01", headers=headers)

    assert wrong_ledger.status_code == 404
    assert invalid_range.status_code == 422


def test_period_totals_are_continuous_currency_preserving_and_ledger_scoped(
    client: TestClient, db: Session
) -> None:
    owner = create_random_user(db)
    headers = authentication_token_from_email(client=client, email=owner.email, db=db)
    ledger = ledger_use_cases.create_ledger(
        session=db, owner_user_id=owner.id, name="period-totals"
    )
    other_ledger = ledger_use_cases.create_ledger(
        session=db, owner_user_id=owner.id, name="other-period-totals"
    )
    pln = _create_history_category(
        db, ledger_id=ledger.id, currency=Currency.PLN, code="PTPL"
    )
    eur = _create_history_category(
        db, ledger_id=ledger.id, currency=Currency.EUR, code="PTEU"
    )
    _create_history_obligation(
        db,
        ledger_id=ledger.id,
        category_code=pln.code,
        period=BillingPeriod(2025, 12),
        amount=Decimal("10.00"),
    )
    _create_history_obligation(
        db,
        ledger_id=ledger.id,
        category_code=pln.code,
        period=BillingPeriod(2026, 1),
        amount=None,
    )
    _create_history_obligation(
        db,
        ledger_id=ledger.id,
        category_code=pln.code,
        period=BillingPeriod(2026, 2),
        amount=Decimal("15.00"),
    )
    _create_history_obligation(
        db,
        ledger_id=ledger.id,
        category_code=eur.code,
        period=BillingPeriod(2026, 2),
        amount=Decimal("20.00"),
    )
    other_category = _create_history_category(
        db, ledger_id=other_ledger.id, code="OTHR"
    )
    _create_history_obligation(
        db,
        ledger_id=other_ledger.id,
        category_code=other_category.code,
        period=BillingPeriod(2026, 2),
        amount=Decimal("999.00"),
    )

    response = client.get(
        f"{settings.API_V1_STR}/ledgers/{ledger.id}/analytics/period-totals"
        "?from=2025-12&to=2026-03",
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json()["points"] == [
        {
            "period": {"year": 2025, "month": 12},
            "total_obligation_count": 1,
            "unknown_amount_count": 0,
            "is_complete": True,
            "currency_summaries": [
                {"currency": "EUR", "total_known_amount": "0.00"},
                {"currency": "PLN", "total_known_amount": "10.00"},
            ],
        },
        {
            "period": {"year": 2026, "month": 1},
            "total_obligation_count": 1,
            "unknown_amount_count": 1,
            "is_complete": False,
            "currency_summaries": [
                {"currency": "EUR", "total_known_amount": "0.00"},
                {"currency": "PLN", "total_known_amount": "0.00"},
            ],
        },
        {
            "period": {"year": 2026, "month": 2},
            "total_obligation_count": 2,
            "unknown_amount_count": 0,
            "is_complete": True,
            "currency_summaries": [
                {"currency": "EUR", "total_known_amount": "20.00"},
                {"currency": "PLN", "total_known_amount": "15.00"},
            ],
        },
        {
            "period": {"year": 2026, "month": 3},
            "total_obligation_count": 0,
            "unknown_amount_count": 0,
            "is_complete": True,
            "currency_summaries": [
                {"currency": "EUR", "total_known_amount": "0.00"},
                {"currency": "PLN", "total_known_amount": "0.00"},
            ],
        },
    ]


def test_period_totals_reject_an_inverted_range(
    client: TestClient, db: Session
) -> None:
    owner = create_random_user(db)
    headers = authentication_token_from_email(client=client, email=owner.email, db=db)
    ledger = ledger_use_cases.create_ledger(
        session=db, owner_user_id=owner.id, name="period-totals-range"
    )

    response = client.get(
        f"{settings.API_V1_STR}/ledgers/{ledger.id}/analytics/period-totals"
        "?from=2026-02&to=2026-01",
        headers=headers,
    )

    assert response.status_code == 422


def test_cashflow_separates_currencies_and_exposes_incomplete_unpaid_data(
    client: TestClient, db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.use_cases import analytics as analytics_use_cases

    monkeypatch.setattr(
        analytics_use_cases, "business_today", lambda: date(2026, 8, 15)
    )
    owner = create_random_user(db)
    headers = authentication_token_from_email(client=client, email=owner.email, db=db)
    ledger = ledger_use_cases.create_ledger(
        session=db, owner_user_id=owner.id, name=f"ledger-{random_lower_string()}"
    )
    pln = _create_history_category(
        db, ledger_id=ledger.id, currency=Currency.PLN, code="PLNC"
    )
    eur = _create_history_category(
        db, ledger_id=ledger.id, currency=Currency.EUR, code="EURC"
    )
    _create_history_obligation(
        db,
        ledger_id=ledger.id,
        category_code=pln.code,
        period=PERIOD,
        amount=Decimal("100.00"),
    ).due_date = date(2026, 8, 10)
    _create_history_obligation(
        db,
        ledger_id=ledger.id,
        category_code=eur.code,
        period=PERIOD,
        amount=Decimal("20.00"),
    ).due_date = date(2026, 8, 20)
    _create_history_obligation(
        db,
        ledger_id=ledger.id,
        category_code=pln.code,
        period=BillingPeriod(2026, 7),
        amount=None,
    )
    db.commit()

    response = client.get(
        f"{settings.API_V1_STR}/ledgers/{ledger.id}/analytics/cashflow?year=2026&month=8",
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json()["unknown_amount_count"] == 0
    assert response.json()["is_complete"] is True
    assert [item["currency"] for item in response.json()["currency_summaries"]] == [
        "EUR",
        "PLN",
    ]


def _cashflow_url(ledger_id: uuid.UUID) -> str:
    return f"{settings.API_V1_STR}/ledgers/{ledger_id}/analytics/cashflow?year=2026&month=8"


def test_cashflow_excludes_paid_obligations_and_isolates_ledgers(
    client: TestClient, db: Session
) -> None:
    owner = create_random_user(db)
    headers = authentication_token_from_email(client=client, email=owner.email, db=db)
    ledger = ledger_use_cases.create_ledger(
        session=db, owner_user_id=owner.id, name="cashflow"
    )
    other = ledger_use_cases.create_ledger(
        session=db, owner_user_id=owner.id, name="other"
    )
    paid = _create_obligation(
        db, ledger_id=ledger.id, code="PAID", amount=Decimal("10")
    )
    obligation_use_cases.mark_obligation_paid(
        session=db, ledger_id=ledger.id, key=ObligationKey.parse(paid.business_key)
    )
    _create_obligation(db, ledger_id=other.id, code="OTHR", amount=Decimal("99"))

    response = client.get(_cashflow_url(ledger.id), headers=headers)

    assert response.status_code == 200
    assert response.json()["currency_summaries"] == []
    assert response.json()["is_complete"] is True


def test_cashflow_reports_unscheduled_and_unknown_unpaid_obligations(
    client: TestClient, db: Session
) -> None:
    owner = create_random_user(db)
    headers = authentication_token_from_email(client=client, email=owner.email, db=db)
    ledger = ledger_use_cases.create_ledger(
        session=db, owner_user_id=owner.id, name="cashflow"
    )
    known = _create_obligation(
        db, ledger_id=ledger.id, code="KNWN", amount=Decimal("30")
    )
    unknown = _create_obligation(db, ledger_id=ledger.id, code="UNKN", amount=None)
    known.due_date = None
    unknown.due_date = None
    db.commit()

    response = client.get(_cashflow_url(ledger.id), headers=headers)

    assert response.status_code == 200
    assert response.json()["unknown_amount_count"] == 1
    assert response.json()["without_due_date_count"] == 2
    assert response.json()["is_complete"] is False
    assert (
        response.json()["currency_summaries"][0]["unscheduled_known_amount"] == "30.00"
    )


def test_cashflow_for_empty_period_returns_an_empty_complete_summary(
    client: TestClient, db: Session
) -> None:
    owner = create_random_user(db)
    headers = authentication_token_from_email(client=client, email=owner.email, db=db)
    ledger = ledger_use_cases.create_ledger(
        session=db, owner_user_id=owner.id, name="cashflow"
    )

    response = client.get(_cashflow_url(ledger.id), headers=headers)

    assert response.status_code == 200
    assert response.json()["currency_summaries"] == []
    assert response.json()["unknown_amount_count"] == 0
    assert response.json()["without_due_date_count"] == 0
    assert response.json()["is_complete"] is True


def test_component_history_matches_invoice_specific_ids_by_normalized_label(
    client: TestClient, db: Session
) -> None:
    owner = create_random_user(db)
    headers = authentication_token_from_email(client=client, email=owner.email, db=db)
    ledger = ledger_use_cases.create_ledger(
        session=db, owner_user_id=owner.id, name="component-history"
    )
    category = _create_history_category(db, ledger_id=ledger.id, code="COMP")
    august = _create_history_obligation(
        db,
        ledger_id=ledger.id,
        category_code=category.code,
        period=BillingPeriod(2026, 8),
        amount=Decimal("31.42"),
    )
    september = _create_history_obligation(
        db,
        ledger_id=ledger.id,
        category_code=category.code,
        period=BillingPeriod(2026, 9),
        amount=Decimal("32.00"),
    )
    db.add_all(
        [
            ObligationComponent(
                obligation_id=august.id,
                type="monthly_fee",
                label="  Ciepło   (opłata stała) ",
                amount=Decimal("31.42"),
                source="ekartoteka",
                external_id="918019:1250689:0",
            ),
            ObligationComponent(
                obligation_id=september.id,
                type="monthly_fee",
                label="CIEPŁO (OPŁATA STAŁA)",
                amount=Decimal("32.00"),
                source="ekartoteka",
                external_id="918019:1262938:0",
            ),
        ]
    )
    db.commit()

    response = client.get(
        f"{settings.API_V1_STR}/ledgers/{ledger.id}/analytics/component-history"
        f"?category_id={category.id}&end_year=2026&end_month=9&periods=2&match_by=label",
        headers=headers,
    )

    assert response.status_code == 200
    body = response.json()
    assert body["match_by"] == "label"
    assert len(body["components"]) == 1
    assert [value["state"] for value in body["components"][0]["values"]] == [
        "added",
        "changed",
    ]
    assert [value["amount"] for value in body["components"][0]["values"]] == [
        "31.42",
        "32.00",
    ]
    assert [total["amount"] for total in body["totals"]] == ["31.42", "32.00"]


def test_component_history_rejects_ambiguous_label_identity(
    client: TestClient, db: Session
) -> None:
    owner = create_random_user(db)
    headers = authentication_token_from_email(client=client, email=owner.email, db=db)
    ledger = ledger_use_cases.create_ledger(
        session=db, owner_user_id=owner.id, name="ambiguous-component-history"
    )
    category = _create_history_category(db, ledger_id=ledger.id, code="AMBG")
    obligation = _create_history_obligation(
        db,
        ledger_id=ledger.id,
        category_code=category.code,
        period=BillingPeriod(2026, 9),
        amount=Decimal("3.00"),
    )
    db.add_all(
        [
            ObligationComponent(
                obligation_id=obligation.id,
                type="fee",
                label="Service fee",
                amount=Decimal("1.00"),
            ),
            ObligationComponent(
                obligation_id=obligation.id,
                type="fee",
                label=" service   fee ",
                amount=Decimal("2.00"),
            ),
        ]
    )
    db.commit()

    response = client.get(
        f"{settings.API_V1_STR}/ledgers/{ledger.id}/analytics/component-history"
        f"?category_id={category.id}&end_year=2026&end_month=9&periods=1&match_by=label",
        headers=headers,
    )

    assert response.status_code == 422
    assert "Ambiguous component identity" in response.json()["detail"]


def test_component_history_reports_removed_missing_and_totals(
    client: TestClient, db: Session
) -> None:
    owner = create_random_user(db)
    headers = authentication_token_from_email(client=client, email=owner.email, db=db)
    ledger = ledger_use_cases.create_ledger(
        session=db, owner_user_id=owner.id, name="component-history-states"
    )
    category = _create_history_category(db, ledger_id=ledger.id, code="STAT")
    july = _create_history_obligation(
        db,
        ledger_id=ledger.id,
        category_code=category.code,
        period=BillingPeriod(2026, 7),
        amount=Decimal("15.00"),
    )
    august = _create_history_obligation(
        db,
        ledger_id=ledger.id,
        category_code=category.code,
        period=BillingPeriod(2026, 8),
        amount=Decimal("20.00"),
    )
    september = _create_history_obligation(
        db,
        ledger_id=ledger.id,
        category_code=category.code,
        period=BillingPeriod(2026, 9),
        amount=Decimal("18.00"),
    )
    september.amount_state = ValueState.ESTIMATED
    db.add_all(
        [
            ObligationComponent(
                obligation_id=july.id,
                type="fee",
                label="Base fee",
                amount=Decimal("10.00"),
            ),
            ObligationComponent(
                obligation_id=july.id,
                type="fee",
                label="Temporary fee",
                amount=Decimal("5.00"),
            ),
            ObligationComponent(
                obligation_id=august.id,
                type="fee",
                label="Base fee",
                amount=Decimal("20.00"),
            ),
        ]
    )
    db.commit()

    response = client.get(
        f"{settings.API_V1_STR}/ledgers/{ledger.id}/analytics/component-history"
        f"?category_id={category.id}&end_year=2026&end_month=10&periods=4&match_by=label",
        headers=headers,
    )

    assert response.status_code == 200
    body = response.json()
    components = {item["label"]: item for item in body["components"]}
    assert [value["state"] for value in components["Base fee"]["values"]] == [
        "added",
        "changed",
        "missing",
        "missing",
    ]
    assert [value["state"] for value in components["Temporary fee"]["values"]] == [
        "added",
        "removed",
        "missing",
        "missing",
    ]
    assert [total["amount"] for total in body["totals"]] == [
        "15.00",
        "20.00",
        None,
        None,
    ]
    assert body["totals"][2]["obligation_amount"] == "18.00"
    assert body["totals"][2]["obligation_amount_state"] == "estimated"
    assert body["totals"][3]["obligation_amount_state"] is None


def test_component_history_preserves_removal_of_the_last_line(
    client: TestClient, db: Session
) -> None:
    owner = create_random_user(db)
    headers = authentication_token_from_email(client=client, email=owner.email, db=db)
    ledger = ledger_use_cases.create_ledger(
        session=db, owner_user_id=owner.id, name="component-history-empty-breakdown"
    )
    category = _create_history_category(db, ledger_id=ledger.id, code="LAST")
    previous, current = [
        _create_history_obligation(
            db,
            ledger_id=ledger.id,
            category_code=category.code,
            period=BillingPeriod(2026, month),
            amount=Decimal("10.00"),
        )
        for month in (7, 8)
    ]
    previous_line, current_line = [
        ObligationComponent(
            obligation_id=obligation.id,
            type="fee",
            label="Base fee",
            amount=Decimal("10.00"),
        )
        for obligation in (previous, current)
    ]
    db.add_all([previous_line, current_line])
    db.commit()
    obligation_use_cases.remove_obligation_component(
        session=db,
        ledger_id=ledger.id,
        key=ObligationKey(category.code, BillingPeriod(2026, 8)),
        component_id=current_line.id,
    )

    response = client.get(
        f"{settings.API_V1_STR}/ledgers/{ledger.id}/analytics/component-history"
        f"?category_id={category.id}&end_year=2026&end_month=8&periods=2&match_by=label",
        headers=headers,
    )

    assert response.status_code == 200
    assert [value["state"] for value in response.json()["components"][0]["values"]] == [
        "added",
        "removed",
    ]


def test_component_history_matches_by_external_id_across_label_changes(
    client: TestClient, db: Session
) -> None:
    owner = create_random_user(db)
    headers = authentication_token_from_email(client=client, email=owner.email, db=db)
    ledger = ledger_use_cases.create_ledger(
        session=db, owner_user_id=owner.id, name="component-history-external-id"
    )
    category = _create_history_category(db, ledger_id=ledger.id, code="EXTI")
    august = _create_history_obligation(
        db,
        ledger_id=ledger.id,
        category_code=category.code,
        period=BillingPeriod(2026, 8),
        amount=Decimal("10.00"),
    )
    september = _create_history_obligation(
        db,
        ledger_id=ledger.id,
        category_code=category.code,
        period=BillingPeriod(2026, 9),
        amount=Decimal("10.00"),
    )
    db.add_all(
        [
            ObligationComponent(
                obligation_id=august.id,
                type="fee",
                label="Old label",
                amount=Decimal("10.00"),
                source="provider",
                external_id="stable-id",
            ),
            ObligationComponent(
                obligation_id=september.id,
                type="fee",
                label="New label",
                amount=Decimal("10.00"),
                source="provider",
                external_id="stable-id",
            ),
        ]
    )
    db.commit()

    response = client.get(
        f"{settings.API_V1_STR}/ledgers/{ledger.id}/analytics/component-history"
        f"?category_id={category.id}&end_year=2026&end_month=9&periods=2&match_by=external_id",
        headers=headers,
    )

    assert response.status_code == 200
    body = response.json()
    assert len(body["components"]) == 1
    assert body["components"][0]["label"] == "New label"
    assert [value["state"] for value in body["components"][0]["values"]] == [
        "added",
        "changed",
    ]


def test_available_history_keeps_gaps_zero_unknown_and_original_currencies(
    client: TestClient, db: Session
) -> None:
    owner = create_random_user(db)
    headers = authentication_token_from_email(client=client, email=owner.email, db=db)
    ledger = ledger_use_cases.create_ledger(
        session=db, owner_user_id=owner.id, name="available-history"
    )
    category = _create_history_category(db, ledger_id=ledger.id, code="AVAL")
    for year, month, amount, currency in [
        (2024, 12, Decimal("196.40"), "PLN"),
        (2026, 7, Decimal("0.00"), "EUR"),
        (2026, 10, None, None),
    ]:
        obligation = _create_history_obligation(
            db,
            ledger_id=ledger.id,
            category_code=category.code,
            period=BillingPeriod(year, month),
            amount=amount,
        )
        obligation.currency = currency
        db.add(
            ObligationComponent(
                obligation_id=obligation.id, type="fee", label="Energy", amount=amount
            )
        )
    db.commit()
    base_url = f"{settings.API_V1_STR}/ledgers/{ledger.id}/analytics"
    catalog = client.get(f"{base_url}/history-periods", headers=headers)
    assert catalog.status_code == 200
    assert catalog.json() == [
        {
            "category_id": str(category.id),
            "period": {"year": y, "month": m},
            "has_components": True,
        }
        for y, m in [(2024, 12), (2026, 7), (2026, 10)]
    ]
    history_url = f"{base_url}/component-history?category_id={category.id}&end_year=2026&end_month=10&periods=6&available_only=true"
    response = client.get(history_url, headers=headers)
    assert response.status_code == 200
    body = response.json()
    assert body["periods"] == [
        {"year": y, "month": m} for y, m in [(2024, 12), (2026, 7), (2026, 10)]
    ]
    assert [total["obligation_amount"] for total in body["totals"]] == [
        "196.40",
        "0.00",
        None,
    ]
    assert [total["currency"] for total in body["totals"]] == ["PLN", "EUR", None]
    assert [total["unpriced_component_count"] for total in body["totals"]] == [0, 0, 1]
    assert [value["state"] for value in body["components"][0]["values"]] == [
        "added",
        "changed",
        "changed",
    ]
    older = client.get(
        history_url.replace("end_month=10&periods=6", "end_month=7&periods=1"),
        headers=headers,
    )
    assert older.status_code == 200
    assert older.json()["periods"] == [{"year": 2026, "month": 7}]


def test_available_history_retains_empty_components_and_scopes_ledger(
    client: TestClient, db: Session
) -> None:
    owner = create_random_user(db)
    headers = authentication_token_from_email(client=client, email=owner.email, db=db)
    ledger = ledger_use_cases.create_ledger(
        session=db, owner_user_id=owner.id, name="empty-components"
    )
    other = ledger_use_cases.create_ledger(
        session=db, owner_user_id=owner.id, name="other-history"
    )
    category = _create_history_category(db, ledger_id=ledger.id, code="EMPT")
    other_category = _create_history_category(db, ledger_id=other.id, code="OTHR")
    for ledger_id, code in [
        (ledger.id, category.code),
        (other.id, other_category.code),
    ]:
        _create_history_obligation(
            db,
            ledger_id=ledger_id,
            category_code=code,
            period=BillingPeriod(2026, 10),
            amount=None,
        )
    base_url = f"{settings.API_V1_STR}/ledgers/{ledger.id}/analytics"
    catalog = client.get(f"{base_url}/history-periods", headers=headers)
    assert catalog.status_code == 200
    assert catalog.json() == [
        {
            "category_id": str(category.id),
            "period": {"year": 2026, "month": 10},
            "has_components": False,
        }
    ]
    history_url = f"{base_url}/component-history?category_id={category.id}&end_year=2026&end_month=10&available_only=true"
    response = client.get(history_url, headers=headers)
    assert response.status_code == 200
    assert response.json()["periods"] == [{"year": 2026, "month": 10}]
    assert response.json()["components"] == []
    no_records = client.get(
        history_url.replace("end_year=2026", "end_year=2025"), headers=headers
    )
    assert no_records.status_code == 200
    assert no_records.json()["periods"] == []
    assert no_records.json()["totals"] == []
    assert (
        client.get(
            history_url.replace(str(category.id), str(other_category.id)),
            headers=headers,
        ).status_code
        == 404
    )
    stranger = create_random_user(db)
    stranger_headers = authentication_token_from_email(
        client=client, email=stranger.email, db=db
    )
    for url in [f"{base_url}/history-periods", history_url]:
        assert client.get(url, headers=stranger_headers).status_code == 404
    client.cookies.clear()
    for url in [f"{base_url}/history-periods", history_url]:
        assert client.get(url).status_code == 401


def test_component_history_keeps_informational_components_separate_from_bill_amount(
    client: TestClient, db: Session
) -> None:
    owner = create_random_user(db)
    headers = authentication_token_from_email(client=client, email=owner.email, db=db)
    ledger = ledger_use_cases.create_ledger(
        session=db, owner_user_id=owner.id, name="informational-components"
    )
    category = _create_history_category(db, ledger_id=ledger.id, code="INFO")
    obligation = _create_history_obligation(
        db,
        ledger_id=ledger.id,
        category_code=category.code,
        period=BillingPeriod(2026, 10),
        amount=Decimal("500.00"),
    )
    db.add(
        ObligationComponent(
            obligation_id=obligation.id,
            type="lease",
            label="Apartment 3B",
            amount=None,
            component_metadata={"area_m2": 68.4},
        )
    )
    db.commit()
    response = client.get(
        f"{settings.API_V1_STR}/ledgers/{ledger.id}/analytics/component-history"
        f"?category_id={category.id}&end_year=2026&end_month=10&available_only=true",
        headers=headers,
    )
    assert response.status_code == 200
    total = response.json()["totals"][0]
    assert total["obligation_amount"] == "500.00"
    assert total["amount"] is None
    assert total["unpriced_component_count"] == 1
    assert "unknown_amount_count" not in total
    assert response.json()["components"][0]["values"][0]["amount"] is None


@pytest.mark.parametrize("role", ["owner", "editor", "viewer"])
def test_attention_is_cross_period_scoped_and_respects_archives(
    client: TestClient, db: Session, monkeypatch: pytest.MonkeyPatch, role: str
) -> None:
    from app.domain import LedgerAccessRole
    from app.use_cases import attention

    monkeypatch.setattr(attention, "business_today", lambda: date(2026, 9, 1))
    owner = create_random_user(db)
    ledger = ledger_use_cases.create_ledger(
        session=db, owner_user_id=owner.id, name="attention"
    )
    other = ledger_use_cases.create_ledger(
        session=db, owner_user_id=owner.id, name="other-attention"
    )
    visible = _create_obligation(
        db, ledger_id=ledger.id, code="OVRD", amount=Decimal("89.99")
    )
    archived = _create_obligation(db, ledger_id=ledger.id, code="ARCH", amount=None)
    paid = _create_obligation(
        db, ledger_id=ledger.id, code="PAID", amount=Decimal("20.00")
    )
    canceled = _create_obligation(db, ledger_id=ledger.id, code="CNCL", amount=None)
    _create_obligation(db, ledger_id=other.id, code="OTHR", amount=Decimal("99.00"))
    archived.category.is_active = False
    paid.lifecycle = ObligationLifecycle.PAID
    canceled.lifecycle = ObligationLifecycle.CANCELED
    db.commit()
    user = owner
    if role != "owner":
        user = create_random_user(db)
        ledger_use_cases.share_ledger(
            session=db,
            ledger_id=ledger.id,
            target_user_id=user.id,
            role=LedgerAccessRole(role),
        )
    headers = authentication_token_from_email(client=client, email=user.email, db=db)
    url = f"{settings.API_V1_STR}/ledgers/{ledger.id}/analytics/attention"
    response = client.get(url, headers=headers)
    assert response.status_code == 200
    body = response.json()
    assert body["as_of_date"] == "2026-09-01"
    assert body["total"] == 1
    assert body["items"][0]["key"] == visible.business_key
    assert body["items"][0]["reasons"] == ["overdue"]
    assert body["items"][0]["amount"] == "89.99"
    assert client.get(url + "?offset=1&limit=1", headers=headers).json()["items"] == []
    assert client.get(url + "?limit=0", headers=headers).status_code == 422
    stranger = create_random_user(db)
    stranger_headers = authentication_token_from_email(
        client=client, email=stranger.email, db=db
    )
    assert client.get(url, headers=stranger_headers).status_code == 404
    client.cookies.clear()
    assert client.get(url).status_code == 401
