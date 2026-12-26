import { expect, type Page, test } from "@playwright/test"
import type { ObligationPublic } from "../src/client"

// These browser tests isolate the mobile UI from database fixtures. API and
// authorization enforcement are covered by the existing backend/e2e suites.
test.use({ storageState: { cookies: [], origins: [] } })

const ledgerId = "mobile-ledger"
const name = "Electricity with a long category name"
const key = "ELEC-2026-10"

async function mockWorkspace(
  page: Page,
  options: {
    viewer?: boolean
    lifecycle?: ObligationPublic["lifecycle"]
    incomplete?: boolean
    readOnly?: boolean
    secondObligation?: boolean
    language?: "en" | "pl" | "de"
  } = {},
) {
  const obligation: ObligationPublic = {
    id: "mobile-obligation",
    ledger_id: ledgerId,
    category_id: "category",
    counterparty_id: null,
    counterparty: null,
    category_code: "ELEC",
    key,
    name,
    notes: `Invoice reference ${"X".repeat(120)}`,
    lifecycle: options.lifecycle ?? "draft",
    period: { year: 2026, month: 10 },
    effective_value_source: "manual",
    current_amount: options.incomplete ? null : "125.00",
    amount_state: options.incomplete ? "unknown" : "confirmed",
    amount_source: "manual",
    issue_date: "2026-10-01",
    issue_date_state: "confirmed",
    issue_date_source: "manual",
    due_date: "2026-10-20",
    due_date_state: "confirmed",
    due_date_source: "manual",
    currency: "PLN",
    paid_at: null,
    created_at: "2026-10-01T12:00:00Z",
    updated_at: "2026-10-01T12:00:00Z",
  }
  const secondObligation: ObligationPublic = {
    ...obligation,
    id: "second-obligation",
    category_id: "second-category",
    category_code: "GAS",
    key: "GAS-2026-10",
    name: "Gas bill",
  }
  const ledger = {
    id: ledgerId,
    owner_user_id: "owner",
    name: "Mobile ledger",
    description: null,
  }
  const mutations: string[] = []
  const unexpected: string[] = []
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname
    if (route.request().method() !== "GET") {
      mutations.push(path)
      if (path.endsWith("/ready")) obligation.lifecycle = "ready"
      else if (path.endsWith("/mark-paid")) {
        obligation.lifecycle = "paid"
        obligation.paid_at = "2026-10-06T12:00:00Z"
      } else if (path.endsWith(`/obligations/${key}`)) {
        obligation.current_amount = route
          .request()
          .postDataJSON().current_amount
        obligation.amount_state = "confirmed"
      } else unexpected.push(path)
      await route.fulfill({ json: obligation })
      return
    }
    let json: unknown
    if (path.endsWith("/utils/public-config"))
      json = {
        environment: options.readOnly ? "demo" : "local",
        is_demo: !!options.readOnly,
        demo_writes_enabled: !options.readOnly,
        demo_credentials: null,
      }
    else if (path.endsWith("/users/me"))
      json = {
        id: options.viewer ? "viewer" : "owner",
        email: "mobile@example.com",
        is_active: true,
        is_superuser: false,
        language: options.language,
      }
    else if (path.endsWith(`/ledgers/${ledgerId}`)) json = ledger
    else if (path.endsWith("/ledgers/") || path.endsWith("/ledgers"))
      json = { data: [ledger], count: 1 }
    else if (path.endsWith("/members"))
      json = { data: [{ user_id: "viewer", role: "viewer" }], count: 1 }
    else if (path.endsWith(`/obligations/${key}`)) json = obligation
    else if (path.endsWith("/obligations"))
      json = {
        data: options.secondObligation
          ? [obligation, secondObligation]
          : [obligation],
        count: options.secondObligation ? 2 : 1,
      }
    else if (path.endsWith("/actions") || path.endsWith("/categories"))
      json = { data: [], count: 0 }
    else {
      unexpected.push(path)
      json = { data: [], count: 0 }
    }
    await route.fulfill({ json })
  })
  return { obligation, mutations, unexpected }
}

async function openWorkspace(page: Page) {
  await page.goto(
    `/ledgers/${ledgerId}?year=2026&month=10&category=ELEC&lifecycle=unpaid`,
  )
  await expect(page.getByText(name, { exact: true })).toBeVisible()
}

async function expectNoOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true)
}

for (const width of [320, 375, 414]) {
  test(`phone workflow at ${width}px preserves filters and prevents duplicate payment`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 })
    const fixture = await mockWorkspace(page)
    await openWorkspace(page)
    await expectNoOverflow(page)
    const ready = page.getByRole("button", {
      name: "Mark as ready",
      exact: true,
    })
    expect((await ready.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    await ready.click()
    await expect(
      page.getByRole("button", { name: "Mark as paid", exact: true }),
    ).toBeVisible()
    expect(fixture.mutations.filter((p) => p.endsWith("/ready"))).toHaveLength(
      1,
    )
    await page.getByText(name, { exact: true }).click()
    const details = page.getByRole("dialog", { name, exact: true })
    await expect(
      details
        .getByRole("region", { name: "Payment summary" })
        .getByText("125.00 PLN", { exact: true }),
    ).toBeVisible()
    await expect(
      details
        .getByRole("region", { name: "Payment summary" })
        .getByText("20 Oct 2026", { exact: true }),
    ).toBeVisible()
    await expectNoOverflow(page)
    expect(
      await details
        .getByRole("region", { name: "Payment summary" })
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true)
    await details.getByRole("tab", { name: "Activity" }).click()
    await expect(
      details.getByRole("region", { name: "Action history" }),
    ).toBeVisible()
    await details
      .getByRole("button", { name: "Mark as paid", exact: true })
      .click()
    const confirmation = page.getByRole("dialog", {
      name: "Mark obligation as paid?",
    })
    await confirmation
      .getByRole("button", { name: "Cancel", exact: true })
      .click()
    expect(
      fixture.mutations.filter((p) => p.endsWith("/mark-paid")),
    ).toHaveLength(0)
    await details
      .getByRole("button", { name: "Mark as paid", exact: true })
      .click()
    // Delayed failure lets us exercise the disabled state and same-tick taps.
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    let attempts = 0
    await page.route("**/mark-paid*", async (route) => {
      attempts += 1
      await gate
      await route.fulfill({
        status: 500,
        json: { detail: "Payment failed. Try again." },
      })
    })
    const pay = confirmation.getByRole("button", {
      name: "Mark as paid",
      exact: true,
    })
    await expect(pay).toBeEnabled()
    await pay.evaluate((button) => {
      ;(button as HTMLButtonElement).click()
      ;(button as HTMLButtonElement).click()
    })
    await expect(pay).toBeDisabled()
    await expect.poll(() => attempts).toBe(1)
    release()
    await expect(
      page.getByText("Could not complete this action. Try again.", {
        exact: true,
      }),
    ).toBeVisible()
    await expect(
      page.getByText("Payment failed. Try again.", { exact: true }),
    ).toHaveCount(0)
    await expect(pay).toBeEnabled()
    await expect(confirmation).toBeVisible()
    await page.unroute("**/mark-paid*")
    await pay.click()
    await expect(confirmation).toBeHidden()
    await details.getByRole("button", { name: "Close", exact: true }).click()
    await expect(
      page.getByRole("combobox", { name: "Category", exact: true }),
    ).toHaveValue("ELEC")
    await expect(page.getByLabel("Lifecycle")).toHaveValue("unpaid")
    await expect(
      page.getByRole("button", { name: "Remove filter: Period: October 2026" }),
    ).toBeVisible()
    await expect(
      page.getByRole("button", { name: "Mark as paid", exact: true }),
    ).toHaveCount(0)
    await expectNoOverflow(page)
    expect(
      fixture.mutations.filter((p) => p.endsWith("/mark-paid")),
    ).toHaveLength(1)
    expect(fixture.unexpected).toEqual([])
  })
}

test("incomplete draft exposes data completion before readiness", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 844 })
  const fixture = await mockWorkspace(page, { incomplete: true })
  await openWorkspace(page)
  await expect(
    page.getByRole("button", { name: "Mark as ready", exact: true }),
  ).toHaveCount(0)
  await page.getByRole("button", { name: "Complete data", exact: true }).click()
  const edit = page.getByRole("dialog", { name: "Edit obligation" })
  await edit.getByLabel("Current amount", { exact: true }).fill("125.00")
  await edit
    .getByRole("button", { name: "Save changes" })
    .evaluate((button) => {
      ;(button as HTMLButtonElement).click()
      ;(button as HTMLButtonElement).click()
    })
  await expect(edit).toBeHidden()
  await expect(
    page.getByRole("button", { name: "Mark as ready", exact: true }),
  ).toBeVisible()
  expect(fixture.mutations).toHaveLength(1)
})

for (const options of [{ viewer: true }, { readOnly: true }]) {
  test(`read access hides mutations: ${JSON.stringify(options)}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 844 })
    const fixture = await mockWorkspace(page, {
      ...options,
      lifecycle: "ready",
    })
    await openWorkspace(page)
    await expect(
      page.getByRole("button", { name: "New obligation" }),
    ).toHaveCount(0)
    await expect(
      page.getByRole("button", { name: "Mark as paid", exact: true }),
    ).toHaveCount(0)
    await page.getByText(name, { exact: true }).click()
    const details = page.getByRole("dialog", { name, exact: true })
    await expect(
      details.getByRole("button", { name: "Mark as paid", exact: true }),
    ).toHaveCount(0)
    await details.getByRole("tab", { name: "Activity" }).click()
    await expect(
      details.getByRole("region", { name: "Action history" }),
    ).toBeVisible()
    expect(fixture.mutations).toEqual([])
  })
}

for (const lifecycle of [
  "collecting_data",
  "ready",
  "paid",
  "canceled",
  "error",
] as const) {
  test(`mobile actions respect ${lifecycle} lifecycle`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 844 })
    await mockWorkspace(page, { lifecycle })
    await page.goto(`/ledgers/${ledgerId}?year=2026&month=10&lifecycle=`)
    await page.getByText(name, { exact: true }).click()
    const details = page.getByRole("dialog", { name, exact: true })
    await expect(
      details.getByRole("button", { name: "Mark as ready", exact: true }),
    ).toHaveCount(lifecycle === "collecting_data" ? 1 : 0)
    await expect(
      details.getByRole("button", { name: "Mark as paid", exact: true }),
    ).toHaveCount(lifecycle === "ready" ? 1 : 0)
    await expect(
      details.getByRole("button", { name: "Reopen", exact: true }),
    ).toHaveCount(lifecycle === "collecting_data" ? 0 : 1)
    await expectNoOverflow(page)
  })
}

test("failed detail request exposes a retry without losing list context", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 844 })
  await mockWorkspace(page)
  await openWorkspace(page)
  await page.route(new RegExp(`/obligations/${key}\\?`), (route) =>
    route.fulfill({ status: 500, json: { detail: "Details unavailable" } }),
  )
  await page.getByText(name, { exact: true }).click()
  const details = page.getByRole("dialog")
  await expect(details.getByRole("alert")).toHaveText(
    "Unable to load obligation details.",
    { timeout: 15000 },
  )
  await page.unroute(new RegExp(`/obligations/${key}\\?`))
  await details.getByRole("button", { name: "Try again" }).click()
  await expect(details.getByRole("tab", { name: "Details" })).toBeVisible()
  await expectNoOverflow(page)
})

for (const fail of [false, true]) {
  test(`only the active obligation shows a spinner after ${fail ? "failed" : "successful"} submission`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 844 })
    const fixture = await mockWorkspace(page, { secondObligation: true })
    await page.goto(`/ledgers/${ledgerId}?year=2026&month=10&lifecycle=unpaid`)
    const activeTile = page
      .locator(".rounded-xl")
      .filter({ has: page.getByText(name, { exact: true }) })
    const otherTile = page
      .locator(".rounded-xl")
      .filter({ has: page.getByText("Gas bill", { exact: true }) })
    const activeButton = activeTile.getByRole("button", {
      name: "Mark as ready",
      exact: true,
    })
    const otherButton = otherTile.getByRole("button", {
      name: "Mark as ready",
      exact: true,
    })
    await expect(activeButton).toBeEnabled()
    await expect(otherButton).toBeEnabled()
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    let requests = 0
    await page.route("**/ready*", async (route) => {
      requests += 1
      await gate
      if (fail)
        await route.fulfill({
          status: 500,
          json: { detail: "Unable to mark ready" },
        })
      else await route.fallback()
    })
    await activeButton.evaluate((button) => {
      ;(button as HTMLButtonElement).click()
      ;(button as HTMLButtonElement).click()
    })
    await expect(activeButton).toBeDisabled()
    await expect(otherButton).toBeDisabled()
    await expect(activeButton.locator(".animate-spin")).toHaveCount(1)
    await expect(otherButton.locator(".animate-spin")).toHaveCount(0)
    // A blocked sibling must not start another mutation even when clicked directly.
    await otherButton.evaluate((button) =>
      (button as HTMLButtonElement).click(),
    )
    await expect.poll(() => requests).toBe(1)
    release()
    await expect(otherButton).toBeEnabled()
    await expect(activeTile.locator(".animate-spin")).toHaveCount(0)
    await expect(otherTile.locator(".animate-spin")).toHaveCount(0)
    await expect(
      activeTile.getByRole("button", {
        name: fail ? "Mark as ready" : "Mark as paid",
        exact: true,
      }),
    ).toBeEnabled()
    expect(requests).toBe(1)
    expect(
      fixture.mutations.filter((path) => path.endsWith("/ready")),
    ).toHaveLength(fail ? 0 : 1)
  })
}

test("create dialog shares value fields, keeps period bounds and refreshes the list", async ({
  page,
}) => {
  const fixture = await mockWorkspace(page)
  await page.route("**/api/v1/ledgers/mobile-ledger/categories?**", (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: "manual",
            code: "WATR",
            name: "Water",
            is_active: true,
            currency: "EUR",
            data_source_policy: "manual",
          },
          {
            id: "automatic",
            code: "AUTO",
            name: "Automatic",
            is_active: true,
            currency: "PLN",
            data_source_policy: "automatic",
          },
        ],
        count: 2,
      },
    }),
  )
  let submitted: unknown
  let listReads = 0
  page.on("request", (request) => {
    if (
      request.method() === "GET" &&
      new URL(request.url()).pathname.endsWith("/obligations")
    )
      listReads++
  })
  await page.route(
    "**/api/v1/ledgers/mobile-ledger/obligations?**",
    async (route) => {
      if (route.request().method() !== "POST") return route.fallback()
      submitted = route.request().postDataJSON()
      await route.fulfill({
        json: { ...fixture.obligation, key: "WATR-2026-10" },
      })
    },
  )
  await openWorkspace(page)
  await page.getByRole("button", { name: "New obligation" }).click()
  const dialog = page.getByRole("dialog", {
    name: "Create manual obligation",
    exact: true,
  })
  await dialog.getByLabel("Category", { exact: true }).selectOption("WATR")
  await expect(dialog.locator('option[value="AUTO"]')).toHaveCount(0)
  await expect(dialog.getByLabel("Billing period")).toHaveValue("2026-10")
  const amount = dialog.getByLabel("Current amount")
  const saveIncomplete = dialog.getByRole("button", {
    name: "Save for completion",
  })
  await expect(saveIncomplete).toBeEnabled()
  await amount.pressSequentially("1e")
  await expect(amount).toHaveAccessibleDescription("Enter a valid number.")
  await expect(saveIncomplete).toBeDisabled()
  await amount.press("Backspace")
  await expect(saveIncomplete).toBeEnabled()
  await amount.fill("")
  await expect(saveIncomplete).toBeEnabled()
  const readiness = dialog.getByRole("switch", { name: "Ready to pay" })
  await expect(readiness).not.toBeChecked()
  await readiness.click()
  await expect(readiness).toBeChecked()
  const submit = dialog.getByRole("button", { name: "Save as ready" })
  await expect(submit).toBeDisabled()
  await expect(dialog.getByLabel("Current amount")).toHaveAccessibleDescription(
    "Enter an amount.",
  )
  await expect(dialog.getByLabel("Due date")).toHaveAccessibleDescription(
    /Enter a due date/,
  )
  await dialog.getByLabel("Current amount").fill("0")
  await expect(dialog.getByLabel("Current amount")).toHaveAttribute(
    "aria-invalid",
    "false",
  )
  await expect(submit).toBeDisabled()
  await dialog.getByLabel("Issue date").fill("2026-10-05")
  await expect(dialog.getByLabel("Due date")).toHaveAttribute(
    "min",
    "2026-10-05",
  )
  await expect(dialog.getByLabel("Due date")).toHaveAttribute(
    "max",
    "2026-11-10",
  )
  await dialog.getByLabel("Due date").fill("2026-11-11")
  await expect(submit).toBeDisabled()
  await dialog.getByLabel("Due date").fill("2026-10-04")
  await expect(submit).toBeDisabled()
  await dialog.getByLabel("Due date").fill("2026-10-20")
  await expect(submit).toBeEnabled()
  const notesToggle = dialog.getByText("Notes (optional)", { exact: true })
  const notes = dialog.getByLabel("Notes", { exact: true })
  await expect(notes).toBeHidden()
  await notesToggle.press("Enter")
  await notes.fill("Invoice notes")
  await notesToggle.click()
  await expect(notes).toBeHidden()
  await notesToggle.click()
  await expect(notes).toHaveValue("Invoice notes")
  await notesToggle.click()
  const before = listReads
  await submit.click()
  await expect(dialog).not.toBeVisible()
  expect(submitted).toEqual({
    category_code: "WATR",
    period: { year: 2026, month: 10 },
    data_ready: true,
    current_amount: "0",
    issue_date: "2026-10-05",
    due_date: "2026-10-20",
    notes: "Invoice notes",
  })
  await expect.poll(() => listReads).toBeGreaterThan(before)
})

test("a December Rent conflict preserves input and opens the existing obligation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const { obligation } = await mockWorkspace(page)
  const existing = {
    ...obligation,
    key: "RENT-2026-12",
    name: "Rent",
    category_code: "RENT",
    period: { year: 2026, month: 12 },
  }
  await page.route(/\/categories\/?(?:\?|$)/, (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: "rent",
            code: "RENT",
            name: "Rent",
            is_active: true,
            currency: "EUR",
            data_source_policy: "manual",
          },
        ],
        count: 1,
      },
    }),
  )
  await page.route(/\/obligations\/?(?:\?|$)/, (route) =>
    route.request().method() !== "POST"
      ? route.fallback()
      : route.fulfill({
          status: 409,
          json: {
            code: "obligation_conflict",
            detail: "Obligation already exists",
          },
        }),
  )
  await page.route(/\/obligations\/RENT-2026-12\/?(?:\?|$)/, (route) =>
    route.fulfill({ json: existing }),
  )
  await openWorkspace(page)
  await page.getByRole("button", { name: "New obligation" }).click()
  const dialog = page.getByRole("dialog", { name: "Create manual obligation" })
  const period = dialog.getByLabel("Billing period")
  const amount = dialog.getByLabel("Current amount")

  await dialog.getByLabel("Category", { exact: true }).selectOption("RENT")
  await period.fill("2026-12")
  await amount.fill("120")
  await dialog.getByRole("button", { name: "Save for completion" }).click()
  const conflict = dialog.getByRole("alert")
  await expect(conflict).toHaveText(
    "An obligation already exists for this category and billing period.",
  )
  await expect(conflict).toBeInViewport({ ratio: 1 })
  await expect(amount).toHaveValue("120")
  const openExisting = dialog.getByRole("button", {
    name: "Open existing obligation",
  })
  await expect(openExisting).toBeInViewport({ ratio: 1 })

  await period.fill("2027-01")
  await expect(conflict).toHaveCount(0)
  await period.fill("2026-12")
  await openExisting.click()
  await expect(dialog).toBeHidden()
  await expect(
    page
      .getByRole("dialog")
      .getByRole("heading", { name: "Rent", exact: true }),
  ).toBeVisible()
})

for (const width of [320, 1363]) {
  test(`obligation edit uses the responsive form layout at ${width}px in German`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width === 320 ? 640 : 936 })
    const { obligation } = await mockWorkspace(page, {
      lifecycle: "collecting_data",
      language: "de",
    })
    obligation.payment_execution = "automatic_collection"
    await openWorkspace(page)
    await page.getByText(name, { exact: true }).click()
    await page
      .getByRole("dialog", { name, exact: true })
      .getByRole("button", { name: "Bearbeiten", exact: true })
      .click()

    const form = page.getByRole("dialog", {
      name: "Zahlungsverpflichtung bearbeiten",
    })
    const body = form.locator('[data-slot="form-dialog-body"]')
    const amount = form.getByLabel("Aktueller Betrag")
    const execution = form.getByRole("combobox", { name: "Zahlungsausführung" })
    const issueDate = form.getByLabel("Ausstellungsdatum")
    const dueDate = form.getByLabel("Fälligkeitsdatum")
    const dueDateRange = form.getByText(/Zulässige Fälligkeit:/)
    const notes = form.getByLabel("Notizen")
    const save = form.getByRole("button", { name: "Änderungen speichern" })
    const cancel = form.getByRole("button", { name: "Abbrechen" })

    await expect(execution).toContainText("Automatischer Einzug")
    await expect(notes).toHaveValue(obligation.notes ?? "")
    await expect(save).toBeInViewport()
    await expect(cancel).toBeInViewport()
    expect(
      await body.evaluate((element) => element.scrollWidth),
    ).toBeLessThanOrEqual(await body.evaluate((element) => element.clientWidth))

    const amountBox = (await amount.boundingBox())!
    const executionBox = (await execution.boundingBox())!
    const issueBox = (await issueDate.boundingBox())!
    const dueBox = (await dueDate.boundingBox())!
    expect((await dueDateRange.boundingBox())!.y).toBeGreaterThan(dueBox.y)
    if (width === 320) {
      expect(executionBox.y).toBeGreaterThan(amountBox.y)
      expect(issueBox.y).toBeGreaterThan(executionBox.y)
      expect(dueBox.y).toBeGreaterThan(issueBox.y)
      await notes.scrollIntoViewIfNeeded()
      await expect(save).toBeInViewport()
      await expect(cancel).toBeInViewport()
    } else {
      expect((await form.boundingBox())!.width).toBeGreaterThan(512)
      expect(executionBox.x).toBeGreaterThan(amountBox.x + amountBox.width)
      expect(dueBox.x).toBeGreaterThan(issueBox.x + issueBox.width)
      expect(Math.abs(issueBox.y - dueBox.y)).toBeLessThan(3)
      expect((await save.boundingBox())!.x).toBeGreaterThan(
        (await cancel.boundingBox())!.x,
      )
    }
  })
}

test("edit dismissals protect changes and a failed save keeps the draft open", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 844 })
  const { obligation, mutations } = await mockWorkspace(page, {
    lifecycle: "collecting_data",
  })
  let attempts = 0
  let release: () => void = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(`**/obligations/${key}*`, async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback()
    attempts += 1
    if (attempts === 1) {
      await gate
      await route.fulfill({ status: 500, json: { detail: "Unable to save." } })
      return
    }
    await route.fallback()
  })
  await openWorkspace(page)
  await page.getByText(name, { exact: true }).click()
  const details = page.getByRole("dialog", { name, exact: true })
  const openEdit = () =>
    details.getByRole("button", { name: "Edit", exact: true }).click()
  const edit = page.getByRole("dialog", { name: "Edit obligation" })
  const amount = edit.getByLabel("Current amount")
  const notes = edit.getByLabel("Notes")
  const save = edit.getByRole("button", { name: "Save changes" })
  const cancel = edit.getByRole("button", { name: "Cancel", exact: true })
  const confirm = page.getByRole("dialog", { name: "Discard unsaved changes?" })

  await openEdit()
  await cancel.click()
  await expect(edit).toHaveCount(0)
  await expect(confirm).toHaveCount(0)
  await openEdit()
  await notes.fill("Edited note")
  await notes.fill(obligation.notes ?? "")
  await edit.getByRole("button", { name: "Close", exact: true }).click()
  await expect(edit).toHaveCount(0)
  await expect(confirm).toHaveCount(0)

  await openEdit()
  await amount.fill("130.50")
  await amount.press("Escape")
  await confirm.getByRole("button", { name: "Keep editing" }).click()
  await expect(amount).toBeFocused()
  await expect(amount).toHaveValue("130.50")
  await cancel.click()
  await confirm.getByRole("button", { name: "Discard changes" }).click()
  await expect(edit).toHaveCount(0)
  expect(mutations).toEqual([])

  await openEdit()
  await expect(amount).toHaveValue("125.00")
  await amount.fill("130.50")
  await save.click()
  await expect.poll(() => attempts).toBe(1)
  await expect(amount).toBeDisabled()
  await expect(notes).toBeDisabled()
  release()
  await expect(save).toBeEnabled()
  await expect(notes).toBeEnabled()
  await expect(amount).toHaveValue("130.50")
  await save.click()
  await expect(edit).toHaveCount(0)
  await expect(confirm).toHaveCount(0)
  await expect(
    details
      .getByRole("region", { name: "Payment summary" })
      .getByText("130.50 PLN", { exact: true }),
  ).toBeVisible()
  expect(mutations).toHaveLength(1)
})

test("an invalid number cannot erase the stored amount in edit", async ({
  page,
}) => {
  const { obligation, mutations } = await mockWorkspace(page, {
    lifecycle: "collecting_data",
  })
  await openWorkspace(page)
  const item = page
    .getByTestId(/obligation-(row|card)$/)
    .filter({ hasText: key })
  await item.getByText(name, { exact: true }).click()
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Edit", exact: true })
    .click()
  const edit = page.getByRole("dialog", { name: "Edit obligation" })
  const amount = edit.getByLabel("Current amount", { exact: true })
  const save = edit.getByRole("button", { name: "Save changes" })
  await expect(amount).toHaveValue("125.00")
  await amount.fill("")
  await amount.pressSequentially("1e")
  await expect(amount).toHaveAccessibleDescription("Enter a valid number.")
  await expect(save).toBeDisabled()
  expect(mutations).toHaveLength(0)
  expect(obligation.current_amount).toBe("125.00")

  await amount.press("Backspace")
  await expect(amount).toHaveAttribute("aria-invalid", "false")
  await amount.fill("")
  await expect(save).toBeEnabled()
  await save.click()
  await expect(edit).toHaveCount(0)
  expect(obligation.current_amount).toBeNull()
})
