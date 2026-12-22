"""Weekly React Email/Jinja regression tests; synthetic data and no database."""

import copy
import html
import importlib
import re
import sys
from datetime import date
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
sys.path.insert(0, str(ROOT / "emails/scripts"))

from app.email_i18n import EmailLocale
from weekly_fixtures import load_weekly_fixture, render_weekly_fixture

CASES = sorted(path.stem for path in (ROOT / "emails/fixtures/weekly").glob("*.json"))


def visible_text(markup: str) -> str:
    markup = re.sub(r"<!--.*?-->", "", markup, flags=re.DOTALL)
    return " ".join(html.unescape(re.sub(r"<[^>]*>", " ", markup)).split())


@pytest.mark.parametrize("language", ["en", "pl", "de"])
@pytest.mark.parametrize("name", CASES)
def test_weekly_matrix_preserves_every_metric_and_payment(name, language):
    raw = load_weekly_fixture(name)
    locale = EmailLocale(language)
    markup, text = render_weekly_fixture(raw, language)
    assert f'lang="{language}"' in markup
    assert "{%" not in markup and "{{" not in markup
    assert "OBLIDOG_JINJA_" not in markup
    assert 'role="presentation"' in markup
    assert "<script" not in markup and "<img" not in markup
    assert 'href="' + html.escape(raw["app_url"], quote=True) + '"' in markup
    for body in (visible_text(markup), " ".join(text.split())):
        assert locale.tr("weekly_subject") in body
        assert locale.tr("weekly_footer") in body
        assert locale.date(raw["report_date"]) in body
        assert locale.period(date.fromisoformat(raw["period"] + "-01")) in body
        if not raw["ledgers"]:
            assert locale.tr("weekly_empty") in body
        for ledger in raw["ledgers"]:
            assert ledger["ledger_name"] in body
            if not ledger["currencies"]:
                assert locale.tr("no_obligations") in body
            for item in ledger["currencies"]:
                assert (item["currency"] or locale.tr("currency_unspecified")) in body
                for label, field in (
                    ("total_known", "total_known_amount"),
                    ("paid_known", "paid_known_amount"),
                    ("remaining_known", "remaining_known_amount"),
                    ("previous_total", "previous_total_known_amount"),
                ):
                    # Colons differ between authored text and the card layout.
                    assert locale.tr(label) in body
                    assert (
                        locale.amount(item[field])
                        + " "
                        + (item["currency"] or locale.tr("currency_unspecified"))
                        in body
                    )
                assert locale.tr("weekly_amount_progress") in body
                percentage = item["paid_percentage"]
                assert (
                    locale.tr("na")
                    if percentage is None
                    else locale.amount(percentage) + "%"
                ) in body
                for label, field in (
                    ("ready", "ready_count"),
                    ("paid", "paid_count"),
                    ("not_ready", "not_ready_count"),
                ):
                    assert re.search(
                        re.escape(locale.tr(label)) + r"\s*[:=]\s*" + str(item[field]),
                        body,
                    )
                if item["incomplete_count"]:
                    assert locale.tr("weekly_attention") in body
                elif item["ready_count"] + item["paid_count"] + item["not_ready_count"]:
                    assert locale.tr("weekly_data_complete") in body
                else:
                    assert locale.tr("no_obligations") in body
                    assert locale.tr("weekly_data_complete") not in body
                if item["overdue_count"]:
                    assert locale.tr("section_overdue") in body
                    assert locale.amount(item["overdue_known_amount"]) in body
                elif not item.get("verify_payment_count", 0):
                    assert locale.tr("weekly_no_overdue") in body
                assert (
                    locale.tr("weekly_comparison_unavailable")
                    if item["total_change"] is None
                    else locale.amount(item["total_change"])
                ) in body
                if (
                    not item["total_is_complete"]
                    or not item["previous_total_is_complete"]
                ):
                    assert locale.tr("incomplete") in body
                if item.get("verify_payment_count", 0):
                    assert locale.tr("weekly_verify_payment") in body
                    assert locale.amount(item["verify_payment_known_amount"]) in body
                    assert locale.tr("weekly_verify_payment_help") in body
                for payment in item["upcoming"]:
                    if payment.get("payment_execution"):
                        assert (
                            locale.tr(
                                "payment_execution_" + payment["payment_execution"]
                            )
                            in body
                        )
                    assert payment["category_name"] in body
                    assert locale.date(payment["due_date"]) in body
                    assert locale.amount(payment["amount"]) in body
                if not item["upcoming"]:
                    assert locale.tr("none") in body
    assert raw["app_url"] in text
    if name == "long-content":
        assert "&lt;&gt;&amp;" in markup and "<>&" not in markup
        assert markup.count("UnbrokenLongName" * 20) == 40
    if name == "unknown":
        assert locale.tr("weekly_incomplete_notice") in visible_text(markup)


@pytest.mark.parametrize("language", ["en", "pl", "de"])
def test_progress_is_monetary_not_by_obligation_count(language):
    markup, text = render_weekly_fixture(load_weekly_fixture("normal"), language)
    locale = EmailLocale(language)
    # One of four obligations is paid, but 900 of 1200.1234 monetary units are paid.
    for body in (visible_text(markup), " ".join(text.split())):
        assert (
            locale.tr("weekly_amount_progress") + ": " + locale.amount("74.99") + "%"
            in body
        )
        assert locale.amount("900.00") in body
        assert locale.amount("300.1234") in body


def test_runtime_collections_currency_blocks_and_escaping_are_not_frozen():
    raw = load_weekly_fixture("multi-ledger-currency")
    markup, _ = render_weekly_fixture(raw, "en")
    blocks = re.split(r"<h3\b[^>]*>", markup)[1:]
    assert len(blocks) == 3
    assert "PLN" in blocks[0] and "1200.1234" in blocks[0]
    assert "EUR" in blocks[1] and "24.90" in blocks[1]
    assert "1200.1234" not in blocks[1] and "24.90" not in blocks[0]
    assert "GBP" in blocks[2] and "1200.1234" in blocks[2]
    malicious = '<img src=x onerror="bad()"> & {{ 7*7 }}'
    raw["project_name"] = malicious
    raw["ledgers"][0]["ledger_name"] = malicious
    raw["ledgers"][0]["currencies"][0]["upcoming"][0]["category_name"] = malicious
    raw["app_url"] = 'https://example.com/?a=1&b="quoted"'
    markup, text = render_weekly_fixture(raw, "en")
    assert "<img src=x" not in markup
    assert "&lt;img src=x onerror=&#34;bad()&#34;&gt; &amp; {{ 7*7 }}" in markup
    assert 'href="https://example.com/?a=1&amp;b=&#34;quoted&#34;"' in markup
    assert malicious in text and raw["app_url"] in text
    changed = copy.deepcopy(raw)
    changed["ledgers"] = []
    markup, text = render_weekly_fixture(changed, "pl")
    assert "1200.1234" not in markup and "Internet_Custom" not in text
    assert "Brak zobowiązań w tym zestawieniu." in markup


def test_actual_weekly_render_adds_configured_application_link_and_keeps_cadence(
    monkeypatch,
):
    for line in (ROOT / ".github/ci.env").read_text().splitlines():
        if line and not line.startswith("#"):
            key, value = line.split("=", 1)
            monkeypatch.setenv(key, value)
    module = importlib.import_module("app.services.weekly_monthly_overview_report")
    monkeypatch.setattr(module, "_build_user_overviews", lambda **kwargs: [])
    monkeypatch.setattr(module.settings, "FRONTEND_HOST", "https://example.com/app/")
    report = module.WeeklyMonthlyOverviewReport()
    user = SimpleNamespace(id="synthetic", language="pl")
    monday = SimpleNamespace(business_date=date(2026, 10, 19))
    mail = report.render(session=None, user=user, context=monday)
    assert mail is not None
    assert 'href="https://example.com/app/ledgers"' in mail.html_content
    assert "https://example.com/app/ledgers" in mail.text_content
    assert report.delivery_key(user=user, context=monday) == "weekly:synthetic:2026-W43"
    assert (
        report.render(
            session=None,
            user=user,
            context=SimpleNamespace(business_date=date(2026, 10, 20)),
        )
        is None
    )


@pytest.mark.parametrize("language", ["en", "pl", "de"])
def test_large_weekly_summary_blocks_are_bounded_with_matching_notices(language):
    from app.services.weekly_overview_rendering import WEEKLY_OVERVIEW_HTML_BUDGET

    raw = load_weekly_fixture("normal")
    item = raw["ledgers"][0]["currencies"][0]
    raw["ledgers"][0]["currencies"] = [
        {**copy.deepcopy(item), "currency": code}
        for code in ("PLN", "EUR", "USD", "GBP")
    ]
    raw["ledgers"] = [
        {**copy.deepcopy(raw["ledgers"][0]), "ledger_name": f"Ledger_{index}"}
        for index in range(6)
    ]
    original = copy.deepcopy(raw)
    markup, text = render_weekly_fixture(raw, language)
    assert raw == original
    assert len(markup.encode("utf-8")) <= WEEKLY_OVERVIEW_HTML_BUDGET
    shown = markup.count("<h3")
    assert 0 < shown < 24
    locale = EmailLocale(language)
    notice = locale.tr(
        "weekly_size_notice",
        shown_groups=shown,
        total_groups=24,
        shown_payments=0,
        total_payments=48,
    )
    for body in (visible_text(markup), " ".join(text.split())):
        assert notice in body
        assert locale.tr("weekly_empty") not in body
        assert locale.amount("1200.1234") in body
        assert locale.amount("900.00") in body
        assert locale.amount("300.1234") in body
    assert raw["app_url"] in text
    assert markup.count('href="' + html.escape(raw["app_url"], quote=True) + '"') == 2
    from emails.message import Message

    message = Message(
        html=markup,
        text=text,
        subject="Weekly test",
        mail_from=("Oblidog", "noreply@example.com"),
    )
    for part in message.as_message().walk():
        if part.get_content_type() == "text/html":
            assert len(part.get_payload(decode=True)) <= WEEKLY_OVERVIEW_HTML_BUDGET


@pytest.mark.parametrize("language", ["en", "pl", "de"])
def test_large_payment_list_preserves_all_summaries_and_reports_exact_omissions(
    language,
):
    from app.services.weekly_overview_rendering import WEEKLY_OVERVIEW_HTML_BUDGET

    raw = load_weekly_fixture("normal")
    item = raw["ledgers"][0]["currencies"][0]
    item["upcoming"] = [
        {
            "category_name": f"Payment_{index}_" + "ą<&" * 25,
            "due_date": "2026-10-20",
            "amount": "9007199254740993.00100",
        }
        for index in range(350)
    ]
    original = copy.deepcopy(raw)
    markup, text = render_weekly_fixture(raw, language)
    assert raw == original
    assert len(markup.encode("utf-8")) <= WEEKLY_OVERVIEW_HTML_BUDGET
    shown = markup.count("Payment_")
    assert 0 < shown < 350
    locale = EmailLocale(language)
    for body in (visible_text(markup), " ".join(text.split())):
        assert (
            locale.tr(
                "weekly_size_notice",
                shown_groups=1,
                total_groups=1,
                shown_payments=shown,
                total_payments=350,
            )
            in body
        )
        assert locale.tr("weekly_upcoming_omitted", shown=shown, total=350) in body
        assert locale.amount("1200.1234") in body
        assert locale.amount("9007199254740993.00100") in body
        assert "Payment_0_" in body and f"Payment_{shown - 1}_" in body
        assert f"Payment_{shown}_" not in body
    assert "&lt;&amp;" in markup and "<&" in text


@pytest.mark.parametrize("language", ["en", "pl", "de"])
def test_huge_escaped_ledger_can_be_omitted_without_claiming_empty_month(language):
    from app.services.weekly_overview_rendering import render_weekly_overview
    from weekly_fixtures import weekly_context

    raw = load_weekly_fixture("normal")
    raw["ledgers"][0]["ledger_name"] = "ą<&" * 50000
    markup, text = render_weekly_overview(
        context=weekly_context(raw, language), language=language
    )
    locale = EmailLocale(language)
    assert len(markup.encode("utf-8")) <= 90 * 1024
    for body in (visible_text(markup), " ".join(text.split())):
        assert (
            locale.tr(
                "weekly_size_notice",
                shown_groups=0,
                total_groups=1,
                shown_payments=0,
                total_payments=2,
            )
            in body
        )
        assert locale.tr("weekly_empty") not in body
    assert raw["app_url"] in text


def test_small_weekly_stays_complete_and_impossibly_small_budget_fails():
    from app.services.weekly_overview_rendering import render_weekly_overview
    from weekly_fixtures import weekly_context

    raw = load_weekly_fixture("normal")
    markup, text = render_weekly_fixture(raw, "en")
    assert "This email was shortened" not in markup + text
    assert markup.count("Internet_Custom") == 1
    with pytest.raises(ValueError, match="exceeds HTML budget"):
        render_weekly_overview(context=weekly_context(raw, "en"), html_budget=100)


def test_zero_overdue_is_neutral_and_every_summary_amount_has_currency():
    raw = load_weekly_fixture("zero")
    markup, text = render_weekly_fixture(raw, "en")
    assert "#8a3b26" not in markup
    assert "No overdue payments" in visible_text(markup)
    for body in (visible_text(markup), " ".join(text.split())):
        assert "0.00 PLN" in body
        assert (
            EmailLocale("en").tr("weekly_amount_progress")
            + ": "
            + EmailLocale("en").tr("na")
            in body
        )


def test_upcoming_preparation_relative_dates_and_subtotal_survive_truncation():
    from app.services.weekly_overview_rendering import render_weekly_overview
    from weekly_fixtures import weekly_context

    raw = load_weekly_fixture("normal")
    item = raw["ledgers"][0]["currencies"][0]
    item["upcoming"][0].update(due_date=raw["report_date"], needs_preparation=True)
    context = weekly_context(raw, "pl")
    large = copy.deepcopy(context)
    large["ledgers"][0].currencies[0].upcoming *= 60
    large["ledgers"][0].currencies[0].upcoming_known_amount *= 60
    for source, budget in ((context, 90000), (large, 20000)):
        markup, text = render_weekly_overview(
            context=source, language="pl", html_budget=budget
        )
        expected_total = (
            EmailLocale("pl").amount(
                source["ledgers"][0].currencies[0].upcoming_known_amount
            )
            + " PLN"
        )
        for body in (visible_text(markup), " ".join(text.split())):
            assert expected_total in body
        if "Internet_Custom" in markup:
            assert "Dzisiaj" in visible_text(markup)
            assert "Wymaga przygotowania lub potwierdzenia" in visible_text(markup)


@pytest.fixture
def report_module(monkeypatch):
    for line in (
        (Path(__file__).resolve().parents[1] / ".github/ci.env")
        .read_text()
        .splitlines()
    ):
        if line and not line.startswith("#"):
            key, value = line.split("=", 1)
            monkeypatch.setenv(key, value)
    return importlib.import_module("app.services.weekly_monthly_overview_report")


def obligation(
    *,
    amount="100",
    lifecycle="ready",
    amount_state="confirmed",
    due_state="confirmed",
    due=date(2026, 11, 2),
    execution=None,
):
    from app.domain import ObligationLifecycle, PaymentExecution, ValueState

    return SimpleNamespace(
        current_amount=Decimal(amount) if amount is not None else None,
        lifecycle=ObligationLifecycle(lifecycle),
        amount_state=ValueState(amount_state),
        due_date_state=ValueState(due_state),
        due_date=due,
        category=SimpleNamespace(name="Payment"),
        payment_execution=PaymentExecution(execution) if execution else None,
    )


def summarize(module, items, *, total="1000", paid="900", **kwargs):
    return module._summarize_currency(
        obligations=items,
        currency="PLN",
        report_date=date(2026, 11, 2),
        current_total=Decimal(total),
        paid_total=Decimal(paid),
        previous_total=Decimal(1000),
        current_complete=True,
        previous_complete=True,
        **kwargs,
    )


def test_amount_progress_differs_from_count_and_zero_has_no_ratio(report_module):
    items = [obligation(amount="900", lifecycle="paid"), obligation(amount="100")]
    summary = summarize(report_module, items)
    assert summary.paid_percentage == Decimal("90.00")
    assert summary.upcoming_known_amount == Decimal(100)
    assert len(summary.upcoming) == 1
    assert summarize(report_module, [], total="0", paid="0").paid_percentage is None
    assert summarize(report_module, items, paid="0").paid_percentage == Decimal("0.00")


def test_unknown_unconfirmed_and_missing_dates_are_distinct(report_module):
    items = [
        obligation(amount=None, amount_state="unknown"),
        obligation(amount="50", amount_state="estimated"),
        obligation(amount="0", due_state="estimated"),
        obligation(amount="30", due=None),
        obligation(amount="20", lifecycle="paid"),
    ]
    summary = summarize(report_module, items, total="100", paid="20")
    assert summary.incomplete_count == 4
    assert summary.missing_amount_count == 1
    assert summary.unconfirmed_amount_count == 1
    assert summary.missing_due_date_count == 1
    assert summary.unconfirmed_due_date_count == 1
    assert summary.upcoming_known_amount == Decimal(50)
    assert all(item.needs_preparation for item in summary.upcoming)
    assert all(item.days_until_due == 0 for item in summary.upcoming)


def test_comparison_requires_existing_confirmed_amounts_in_both_months(report_module):
    check = report_module._amounts_are_confirmed
    assert check([obligation(amount="0")])
    assert check([])  # An empty month has no unconfirmed values.
    assert not check([obligation(amount=None)])
    assert not check([obligation(amount="100", amount_state="estimated")])
    for current, previous in ((False, True), (True, False)):
        summary = report_module._summarize_currency(
            obligations=[obligation()],
            currency="PLN",
            report_date=date(2026, 11, 2),
            current_total=Decimal(100),
            paid_total=Decimal(0),
            previous_total=Decimal(500),
            current_complete=current,
            previous_complete=previous,
        )
        assert summary.total_change is None


@pytest.mark.parametrize("current_has_data", [False, True])
def test_empty_month_does_not_claim_unconfirmed_or_confirmed_data(
    report_module, monkeypatch, current_has_data
):
    from uuid import UUID

    class Rows(list):
        def unique(self):
            return self

    row = obligation(amount="380")
    row.currency = "EUR"
    row.period_year = 2026
    row.period_month = 11 if current_has_data else 10
    ledger = SimpleNamespace(id=UUID(int=1), name="EmptyMonthRegression")
    responses = iter(([ledger], Rows([row])))
    session = SimpleNamespace(scalars=lambda statement: next(responses))
    monkeypatch.setattr(
        report_module,
        "summarize_period_payment_progress",
        lambda **kwargs: SimpleNamespace(amount_summaries=[]),
    )
    point = SimpleNamespace(
        currency_summaries=[
            SimpleNamespace(currency="EUR", total_known_amount=Decimal(380))
        ]
    )
    empty_point = SimpleNamespace(currency_summaries=[])
    monkeypatch.setattr(
        report_module,
        "get_obligation_period_totals",
        lambda **kwargs: SimpleNamespace(
            points=[empty_point, point] if current_has_data else [point, empty_point]
        ),
    )
    ledgers = report_module._build_user_overviews(
        session=session,
        user=SimpleNamespace(id=UUID(int=2)),
        report_date=date(2026, 11, 2),
    )
    summary = ledgers[0].currencies[0]
    assert summary.total_is_complete
    assert summary.previous_total_is_complete
    assert summary.total_change is None
    assert summary.incomplete_count == 0
    from app.services.weekly_overview_rendering import render_weekly_overview

    markup, text = render_weekly_overview(
        context={
            "project_name": "Oblidog",
            "report_date": "02.11.2026",
            "period": "11.2026",
            "app_url": "https://example.com/ledgers",
            "ledgers": ledgers,
        },
        language="pl",
    )
    locale = EmailLocale("pl")
    for body in (visible_text(markup), text):
        assert locale.tr("weekly_incomplete_notice") not in body
        assert locale.tr("weekly_comparison_unavailable") in body
        if not current_has_data:
            assert locale.tr("no_obligations") in body
            assert locale.tr("weekly_data_complete") not in body


@pytest.mark.parametrize("paid,total", [("1.00", "160.00"), ("3.00", "160.00")])
def test_weekly_progress_rounds_half_up_like_analytics(report_module, paid, total):
    from app.use_cases.analytics import _percentage

    summary = summarize(report_module, [obligation()], total=total, paid=paid)
    assert summary.paid_percentage == _percentage(Decimal(paid), Decimal(total))
    if paid == "1.00":
        assert summary.paid_percentage == Decimal("0.63")


@pytest.mark.parametrize(
    "execution", [None, "automatic_collection", "scheduled_transfer"]
)
@pytest.mark.parametrize("days", [-1, 0, 1, 7, 8])
@pytest.mark.parametrize("lifecycle", ["ready", "collecting_data", "error", "paid"])
def test_weekly_plans_label_upcoming_and_separate_verification_without_changing_money(
    report_module, execution, days, lifecycle
):
    from datetime import timedelta

    from app.domain import PaymentExecution

    item = obligation(
        amount="37",
        lifecycle=lifecycle,
        execution=execution,
        due=date(2026, 11, 2) + timedelta(days=days),
    )
    paid = "37" if lifecycle == "paid" else "0"
    summary = summarize(report_module, [item], total="37", paid=paid)
    is_past_due = days < 0 and lifecycle != "paid"
    verify = is_past_due and execution is not None and lifecycle != "error"
    assert summary.verify_payment_count == int(verify)
    assert summary.overdue_count == int(is_past_due and not verify)
    assert summary.verify_payment_known_amount == (
        Decimal(37) if verify else Decimal(0)
    )
    assert summary.overdue_known_amount + summary.verify_payment_known_amount == (
        Decimal(37) if is_past_due else Decimal(0)
    )
    assert summary.total_known_amount == Decimal(37)
    assert summary.remaining_known_amount == (
        Decimal(0) if lifecycle == "paid" else Decimal(37)
    )
    assert len(summary.upcoming) == int(lifecycle != "paid" and 0 <= days <= 7)
    if summary.upcoming:
        assert summary.upcoming[0].payment_execution == (
            PaymentExecution(execution) if execution else None
        )
        assert summary.upcoming[0].needs_preparation == (lifecycle != "ready")
        assert summary.upcoming_known_amount == Decimal(37)


@pytest.mark.parametrize("execution", ["automatic_collection", "scheduled_transfer"])
def test_weekly_planned_unknown_amount_stays_incomplete_and_requires_verification(
    report_module, execution
):
    item = obligation(
        amount=None,
        amount_state="unknown",
        execution=execution,
        lifecycle="collecting_data",
        due=date(2026, 11, 1),
    )
    summary = summarize(report_module, [item], total="0", paid="0")
    assert summary.verify_payment_count == 1
    assert summary.verify_payment_known_amount == Decimal(0)
    assert summary.incomplete_count == summary.missing_amount_count == 1
    assert summary.overdue_count == 0


@pytest.mark.parametrize("language", ["pl", "en", "de"])
def test_weekly_verification_only_is_not_presented_as_no_overdue(language):
    raw = load_weekly_fixture("planned-payments")
    html, text = render_weekly_fixture(raw, language)
    locale = EmailLocale(language)
    for body in (visible_text(html), text):
        assert locale.tr("weekly_verify_payment") in body
        assert locale.amount("74.00") in body
        assert locale.tr("weekly_no_overdue") not in body
        assert locale.tr("section_overdue") not in body
        assert locale.tr("payment_execution_automatic_collection") in body
        assert locale.tr("payment_execution_scheduled_transfer") in body
        assert locale.amount("248.00") in body


def test_weekly_trimming_keeps_verification_summary_with_production_dataclasses(
    report_module,
):
    from dataclasses import replace
    from datetime import timedelta

    from app.services.weekly_overview_rendering import render_weekly_overview

    items = [
        obligation(amount="37", due=date(2026, 11, 1), execution="scheduled_transfer")
    ]
    items.extend(
        obligation(
            amount="37",
            due=date(2026, 11, 2) + timedelta(days=day),
            execution="automatic_collection",
        )
        for day in range(7)
    )
    summary = summarize(report_module, items, total="296", paid="0")

    def context(currency):
        return {
            "project_name": "Oblidog",
            "report_date": "2026-11-02",
            "period": "2026-11",
            "app_url": "https://example.com/ledgers",
            "ledgers": [
                report_module.LedgerOverview(ledger_name="Home", currencies=[currency])
            ],
        }

    without_payments, _ = render_weekly_overview(
        context=context(replace(summary, upcoming=[])), language="en"
    )
    markup, text = render_weekly_overview(
        context=context(summary),
        language="en",
        html_budget=len(without_payments.encode("utf-8")) + 1000,
    )
    for body in (visible_text(markup), text):
        assert "Verify payment after due date" in body
        assert "37.00" in body
        assert "296.00" in body
        assert "No overdue" not in body
    assert len(summary.upcoming) == 7
    assert summary.verify_payment_count == 1


@pytest.mark.parametrize("language", ["en", "pl", "de"])
@pytest.mark.parametrize(
    "complete,percentage,expected",
    [
        (True, "75", False),
        (False, "75", True),
        (False, None, False),
    ],
)
def test_monthly_progress_note_only_when_needed(
    language, complete, percentage, expected
):
    raw = load_weekly_fixture("normal")
    for ledger in raw["ledgers"]:
        for item in ledger["currencies"]:
            item["total_is_complete"] = complete
            item["paid_percentage"] = percentage
    markup, text = render_weekly_fixture(raw, language)
    note = EmailLocale(language).tr("weekly_progress_notice")
    for body in (visible_text(markup), text):
        assert (note in body) is expected
