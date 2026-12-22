"""The write policy must not narrow the readable domain or response schema."""

from datetime import date

import pytest
from pydantic import ValidationError

from app.domain import BillingPeriod, ObligationKey, due_date_range
from app.domain.obligations import validate_new_billing_year
from app.schemas.obligations import BillingPeriodInput, ObligationPeriodPublic


@pytest.mark.parametrize("year", [1970, 2199])
@pytest.mark.parametrize("month", [1, 12])
def test_supported_billing_period_boundaries(year: int, month: int) -> None:
    validate_new_billing_year(year)
    assert BillingPeriodInput(year=year, month=month).year == year


@pytest.mark.parametrize("year", [1, 999, 1969, 2200, 9999])
def test_new_periods_rejected_but_existing_periods_remain_readable(year: int) -> None:
    with pytest.raises(ValueError, match="between 1970 and 2199"):
        validate_new_billing_year(year)
    with pytest.raises(ValidationError):
        BillingPeriodInput(year=year, month=10)
    assert ObligationPeriodPublic(year=year, month=10).year == year
    assert ObligationKey.parse(f"TEST-{year:04d}-10").period == BillingPeriod(year, 10)


def test_legacy_period_due_date_range_stays_within_representable_dates() -> None:
    assert due_date_range(BillingPeriod(9999, 12)) == (date(9999, 12, 1), date.max)
