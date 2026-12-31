import { expect, type Locator, type Page, test } from "@playwright/test"
import type { CategoryPublic, ObligationPublic } from "../src/client"

test.use({ storageState: { cookies: [], origins: [] } })

const ledgerId = "first-payment-ledger"
const ledgerPath = `/ledgers/${ledgerId}`
const group = { id: "bills", name: "Household", is_active: true }
const category = {
  id: "internet",
  code: "INET",
  name: "Home internet",
  category_group_id: group.id,
  data_source_policy: "hybrid",
  first_due_date: "2026-11-01",
  recurrence_interval: 1,
  recurrence_unit: "month",
  currency: "PLN",
  is_active: true,
} satisfies Partial<CategoryPublic>
const obligation: ObligationPublic = {
  id: "first-obligation",
  ledger_id: ledgerId,
  counterparty_id: null,
  counterparty: null,
  notes: null,
  current_amount: null,
  amount_source: "unknown",
  amount_state: "unknown",
  issue_date: null,
  issue_date_source: "unknown",
  issue_date_state: "unknown",
  paid_at: null,
  created_at: "2026-11-01T00:00:00Z",
  updated_at: "2026-11-01T00:00:00Z",
  key: "INET-2026-11",
  category_id: category.id,
  category_code: category.code,
  name: category.name,
  period: { year: 2026, month: 11 },
  lifecycle: "collecting_data",
  currency: "PLN",
  due_date: "2026-10-30",
  due_date_source: "automatic",
  due_date_state: "estimated",
  effective_value_source: "automatic",
}

async function mockWorkspace(
  page: Page,
  {
    empty = false,
    emptyGroups = empty,
    emptyCategories = empty,
    firstExists = false,
    initialObligation = obligation,
    racesWithScheduler = false,
    automatic = false,
    firstDueDate = category.first_due_date,
    otherPayments = [] as ObligationPublic[],
    unscheduled = false,
    manual = false,
    viewer = false,
    demoWrites = undefined as boolean | undefined,
    language = "en",
  } = {},
) {
  let ledgers = !empty
  let groups = !emptyGroups
  const extraCategories: CategoryPublic[] = []
  let categories = !emptyCategories
  let guideEnabled = true
  let exists = firstExists
  let savedObligation = initialObligation
  let secondPayment: ObligationPublic | undefined
  const savedCategory = {
    ...category,
    data_source_policy: manual
      ? "manual"
      : automatic
        ? "automatic"
        : category.data_source_policy,
    first_due_date: unscheduled ? null : firstDueDate,
  }
  const submissions: unknown[] = []
  const ledger = {
    id: ledgerId,
    name: "Household ledger",
    owner_user_id: "owner",
    default_currency: "PLN",
    business_calendar_country: "PL",
    created_at: "2026-10-01T00:00:00Z",
  }
  await page.addInitScript((lang) => {
    localStorage.setItem("oblidog-language", lang)
  }, language)
  await page.route("**/api/v1/**", (route) => {
    const request = route.request()
    const { pathname, searchParams } = new URL(request.url())
    const path = pathname.replace(/\/$/, "")
    const post = request.method() === "POST"
    const send = (json: unknown, status = 200) =>
      route.fulfill({ json, status })
    const list = (data: unknown[]) => send({ data, count: data.length })
    if (path.endsWith("/utils/public-config")) {
      return send({
        environment: demoWrites === undefined ? "local" : "demo",
        is_demo: demoWrites !== undefined,
        demo_writes_enabled: demoWrites ?? false,
      })
    }
    if (path.endsWith("/users/me")) {
      if (request.method() === "PATCH") {
        guideEnabled = request.postDataJSON().onboarding_guide_enabled
      }
      return send({
        id: viewer ? "viewer" : "owner",
        email: "owner@example.com",
        is_active: true,
        onboarding_guide_enabled: guideEnabled,
        language,
      })
    }
    if (path.endsWith("/ledgers/preference-options")) {
      return send({
        countries: ["PL"],
        currencies: ["PLN"],
        default_business_calendar_country: "PL",
        default_currency: "PLN",
      })
    }
    if (path.endsWith("/ledgers")) {
      if (post) {
        ledgers = true
        return send(ledger)
      }
      return list(ledgers ? [ledger] : [])
    }
    if (path.endsWith(ledgerPath)) return send(ledger)
    if (path.endsWith("/members")) {
      return list(viewer ? [{ user_id: "viewer", role: "viewer" }] : [])
    }
    if (path.endsWith("/category-groups")) {
      if (post) {
        groups = true
        return send(group)
      }
      return list(groups ? [group] : [])
    }
    if (path.endsWith("/categories")) {
      if (post) {
        const payload = request.postDataJSON()
        if (categories) {
          const created = { ...savedCategory, ...payload, id: payload.code }
          extraCategories.push(created)
          return send(created)
        }
        expect(payload).toMatchObject({
          category_group_id: group.id,
          first_due_date: category.first_due_date,
          data_source_policy: "hybrid",
        })
        categories = true
        return send(savedCategory)
      }
      return list(categories ? [savedCategory, ...extraCategories] : [])
    }
    if (path === `/api/v1/onboarding/dashboard/${ledgerId}`) {
      return send({
        completed: exists && !manual,
        has_obligations: exists || otherPayments.length > 0,
        payment:
          categories && !exists && !unscheduled && !manual
            ? {
                category_code: category.code,
                period: obligation.period,
                automatic,
              }
            : null,
      })
    }
    if (path.endsWith("/analytics/attention")) {
      return send({
        as_of_date: "2026-11-01",
        items: [],
        total: 0,
        offset: 0,
        limit: 8,
      })
    }
    if (path.endsWith("/analytics/period-summary")) {
      return send({
        period: obligation.period,
        total_obligation_count: 0,
        paid_obligation_count: 0,
        paid_percentage: null,
        unknown_amount_count: 0,
        is_complete: true,
        amount_summaries: [],
      })
    }
    if (path.endsWith("/analytics/cashflow")) {
      return send({
        period: obligation.period,
        as_of_date: "2026-11-01",
        unknown_amount_count: 0,
        without_due_date_count: 0,
        is_complete: true,
        currency_summaries: [],
      })
    }
    if (path.includes("/analytics/")) return send({ points: [] })
    if (path.endsWith("/schedule-preview")) {
      return send({
        period_year: 2026,
        period_month: 11,
        scheduled_date: "2026-11-01",
        due_date: "2026-10-30",
        calendar_country: "PL",
      })
    }
    if (path.endsWith("/obligations")) {
      if (!post) {
        const year = searchParams.get("year")
        const month = searchParams.get("month")
        const categoryCode = searchParams.get("category_code")
        const payments = [...otherPayments]
        if (exists) payments.push(savedObligation)
        if (secondPayment) payments.push(secondPayment)
        return list(
          payments
            .filter(
              ({ period, category_code }) =>
                (!year || period.year === Number(year)) &&
                (!month || period.month === Number(month)) &&
                (!categoryCode || category_code === categoryCode),
            )
            .sort((a, b) => b.key.localeCompare(a.key)),
        )
      }
      const payload = request.postDataJSON()
      submissions.push(payload)
      if (payload.category_code === "PHON") {
        secondPayment = {
          ...obligation,
          id: "phone-payment",
          category_id: "PHON",
          category_code: "PHON",
          key: "PHON-2026-11",
          name: "Phone bill",
        }
        return send(secondPayment)
      }
      exists = true
      if (racesWithScheduler) return send({ code: "obligation_conflict" }, 409)
      return send(savedObligation)
    }
    if (path.endsWith(`/obligations/${obligation.key}`)) {
      if (!exists) return send({ code: "obligation_not_found" }, 404)
      if (request.method() === "PATCH") {
        expect(request.postDataJSON()).toEqual({ current_amount: "49.99" })
        savedObligation = {
          ...savedObligation,
          current_amount: "49.99",
          amount_state: "estimated",
          amount_source: "manual",
        }
      }
      return send(savedObligation)
    }
    if (path.endsWith("/obligations/PHON-2026-11")) {
      return secondPayment
        ? send(secondPayment)
        : send({ code: "obligation_not_found" }, 404)
    }
    if (path.includes("/onboarding")) return send({ dismissed: true })
    return list([])
  })
  return submissions
}

async function viewCategoryObligations(page: Page) {
  await page
    .getByRole("button", { name: `More actions for ${category.name}` })
    .click()
  await page.getByRole("menuitem", { name: "View obligations" }).click()
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === ledgerPath &&
      url.searchParams.get("category") === category.code &&
      url.searchParams.get("period") === "all" &&
      url.searchParams.get("lifecycle") === "" &&
      !url.searchParams.has("firstPayment"),
  )
}

async function openSavedPayment(page: Page) {
  const row = page
    .getByTestId(/obligation-(row|card)$/)
    .filter({ hasText: obligation.key })
  await row.getByText(category.name, { exact: true }).click()
  await expect(
    page.getByRole("dialog").getByRole("heading", { name: category.name }),
  ).toBeVisible()
}

test("creates the first recurring payment through the ordinary forms and reopens it", async ({
  page,
}) => {
  test.slow()
  await page.setViewportSize({ width: 390, height: 844 })
  const submissions = await mockWorkspace(page, { empty: true })
  await page.goto("/")
  const guide = page.getByRole("region", {
    name: "Add your first bill",
  })
  const dialog = page.getByRole("dialog")
  await expect(
    page.getByRole("heading", { name: "Create your first ledger" }),
  ).toBeVisible()
  await page.getByRole("button", { name: "Create ledger", exact: true }).click()
  await dialog.getByLabel("Name", { exact: true }).fill("Household ledger")
  await dialog
    .getByRole("button", { name: "Create ledger", exact: true })
    .click()
  await guide.getByRole("button", { name: "Add your first bill" }).click()
  await expect(
    dialog.getByRole("heading", { name: "Create category group" }),
  ).toBeVisible()
  await dialog.getByLabel("Name", { exact: true }).fill(group.name)
  await dialog
    .getByRole("button", { name: "Create group", exact: true })
    .click()

  await expect(
    dialog.getByRole("heading", { name: "Create category" }),
  ).toBeVisible()
  await expect(dialog.getByLabel("Group", { exact: true })).toContainText(
    group.name,
  )
  await dialog.getByLabel("Name", { exact: true }).fill(category.name)
  await dialog.getByLabel("Code", { exact: true }).fill(category.code)
  await dialog.getByLabel("First payment due").fill(category.first_due_date)
  await expect(
    dialog.getByRole("combobox", { name: "Category mode" }),
  ).toHaveAccessibleDescription(/Enter bill data without an integration\./)
  await dialog
    .getByRole("button", { name: "Create category", exact: true })
    .click()

  await expect(
    guide.getByRole("link", { name: `First payment for ${category.name}` }),
  ).toBeVisible()
  await page.reload()
  await guide
    .getByRole("link", { name: `First payment for ${category.name}` })
    .click()
  await expect(dialog.getByLabel("Category", { exact: true })).toHaveValue(
    category.code,
  )
  await expect(
    dialog.getByLabel("Billing period", { exact: true }),
  ).toHaveValue("2026-11")
  await expect(
    dialog.getByText(/Save the details you have and complete them later/),
  ).toBeVisible()
  await dialog
    .getByRole("button", { name: "Save for completion", exact: true })
    .click()
  await expect(
    dialog.getByRole("heading", { name: category.name }),
  ).toBeVisible()
  expect(submissions).toEqual([
    {
      category_code: category.code,
      period: obligation.period,
      data_ready: false,
    },
  ])

  await page.goto(`${ledgerPath}/categories`)
  await expect(
    page.getByRole("link", { name: /First payment for/ }),
  ).toHaveCount(0)
  await viewCategoryObligations(page)
  await expect(dialog).toHaveCount(0)
  await page.reload()
  await openSavedPayment(page)
  await expect(
    dialog.getByRole("heading", { name: category.name }),
  ).toBeVisible()
  expect(submissions).toHaveLength(1)

  const summary = dialog.getByRole("region", { name: "Payment summary" })
  const dueDate = summary.locator("dl > div").filter({
    has: page.getByText("Due date", { exact: true }),
  })
  await expect(dueDate.locator("dd")).toContainText("30 Oct 2026")

  await page.goto("/")
  await expect(guide).toHaveCount(0)

  await page.goto(`${ledgerPath}/categories`)
  await page.getByRole("button", { name: "New category", exact: true }).click()
  await dialog.getByLabel("Group", { exact: true }).click()
  await page.getByRole("option", { name: group.name }).click()
  await dialog.getByLabel("Name", { exact: true }).fill("Phone bill")
  await dialog.getByLabel("Code", { exact: true }).fill("PHON")
  await dialog.getByLabel("First payment due").fill(category.first_due_date)
  await dialog
    .getByRole("button", { name: "Create category", exact: true })
    .click()
  await expect(page.getByText("Phone bill", { exact: true })).toBeVisible()
  await page.getByRole("link", { name: "First payment for Phone bill" }).click()
  await expect(dialog.getByLabel("Category", { exact: true })).toHaveValue(
    "PHON",
  )
  await dialog
    .getByRole("button", { name: "Save for completion", exact: true })
    .click()
  await expect(
    dialog.getByRole("heading", { name: "Phone bill" }),
  ).toBeVisible()
  expect(submissions).toHaveLength(2)
})

test("preserves a dirty category form when another tab completes first-bill setup", async ({
  page,
}) => {
  await mockWorkspace(page, { emptyCategories: true })
  let otherTabSaved = false
  await page.route(/\/api\/v1\/onboarding\/dashboard\//, async (route) => {
    if (!otherTabSaved) return route.fallback()
    return route.fulfill({
      json: { completed: true, has_obligations: true, payment: null },
    })
  })
  await page.route(
    /\/api\/v1\/ledgers\/[^/?]+\/categories(?:\?|$)/,
    async (route) => {
      if (!otherTabSaved) return route.fallback()
      return route.fulfill({ json: { data: [category], count: 1 } })
    },
  )

  await page.goto("/")
  const guide = page.getByRole("region", { name: "Add your first bill" })
  await guide.getByRole("button", { name: "Add your first bill" }).click()
  const name = page.getByRole("dialog").getByLabel("Name", { exact: true })
  await name.fill("Unfinished household bill")

  otherTabSaved = true
  const refreshed = page.waitForResponse(
    (response) =>
      response.url().includes("/onboarding/dashboard/") && response.ok(),
  )
  const categoriesRefreshed = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/v1${ledgerPath}/categories` &&
      response.ok(),
  )
  await page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")))
  await Promise.all([refreshed, categoriesRefreshed])

  await expect(name).toHaveValue("Unfinished household bill")
  await page.keyboard.press("Escape")
  const confirmation = page.getByRole("dialog", {
    name: "Discard unsaved changes?",
  })
  await confirmation.getByRole("button", { name: "Keep editing" }).click()
  // Wait for the confirmation to close and restore focus to the form.
  await expect(confirmation).toBeHidden()
  await expect(name).toBeFocused()
  await expect(name).toHaveValue("Unfinished household bill")
  await page.keyboard.press("Escape")
  await expect(confirmation).toBeVisible()
  await confirmation.getByRole("button", { name: "Discard changes" }).click()
  await expect(guide).toHaveCount(0)
})

test("shows setup in the empty results area of obligations and categories", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockWorkspace(page, { emptyGroups: true, emptyCategories: true })
  await page.goto(ledgerPath)

  const empty = page.locator('[data-slot="empty"]')
  const categoryLink = empty.getByRole("link", { name: "Categories" })
  const expectSetupBelow = async (control: Locator) => {
    await expect
      .poll(async () => {
        const [controlBox, setupBox] = await Promise.all([
          control.boundingBox(),
          empty.boundingBox(),
        ])
        return (
          !!controlBox &&
          !!setupBox &&
          setupBox.y >= controlBox.y + controlBox.height
        )
      })
      .toBe(true)
  }
  await expect(empty.getByRole("heading")).toHaveText("Add your first category")
  await expectSetupBelow(page.getByRole("button", { name: "Clear all" }))
  await expect(
    page.getByRole("button", { name: "New obligation", exact: true }),
  ).toHaveCount(0)
  await expect(
    page.getByText("No obligations match these filters."),
  ).toHaveCount(0)
  await categoryLink.click()

  const search = page.getByRole("textbox", { name: "Search name or code" })
  await expect(empty.getByRole("heading")).toHaveText("Create your first group")
  await expect(page.getByText("No results found.")).toHaveCount(0)
  await search.fill("unknown")
  await expectSetupBelow(
    page.getByRole("combobox", { name: "Status", exact: true }),
  )
  const newGroup = page.getByRole("button", { name: "New group", exact: true })
  await expect(newGroup).toHaveCount(1)
  await expect(
    empty.getByRole("button", { name: "New group", exact: true }),
  ).toBeVisible()
  await expect(page.getByText("No results found.")).toHaveCount(0)

  await newGroup.click()
  const dialog = page.getByRole("dialog", { name: "Create category group" })
  await dialog.getByLabel("Name", { exact: true }).fill(group.name)
  await dialog
    .getByRole("button", { name: "Create group", exact: true })
    .click()
  await expect(empty.getByRole("heading")).toHaveText("Add your first category")
  await expect(
    empty.getByRole("button", { name: "New category" }),
  ).toBeVisible()
})

test("removes a newly created group from the first category form when it is archived", async ({
  page,
}) => {
  await mockWorkspace(page, { emptyGroups: true, emptyCategories: true })
  let archived = false
  await page.route(
    /\/api\/v1\/ledgers\/[^/?]+\/category-groups(?:\?|$)/,
    async (route) => {
      if (!archived || route.request().method() !== "GET")
        return route.fallback()
      return route.fulfill({ json: { data: [], count: 0 } })
    },
  )

  await page.goto("/")
  const guide = page.getByRole("region", { name: "Add your first bill" })
  await guide.getByRole("button", { name: "Add your first bill" }).click()
  const dialog = page.getByRole("dialog")
  await dialog.getByLabel("Name", { exact: true }).fill(group.name)
  const savedGroups = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname ===
        `/api/v1${ledgerPath}/category-groups` &&
      response.request().method() === "GET" &&
      response.ok(),
  )
  await dialog
    .getByRole("button", { name: "Create group", exact: true })
    .click()
  await savedGroups
  const groupField = dialog.getByRole("combobox", {
    name: "Group",
    exact: true,
  })
  await expect(groupField).toContainText(group.name)
  await dialog.getByLabel("Name", { exact: true }).fill("Unfinished bill")

  archived = true
  const groupsRefreshed = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname ===
        `/api/v1${ledgerPath}/category-groups` && response.ok(),
  )
  await page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")))
  await groupsRefreshed
  await expect(groupField).toContainText("Choose a group")
  await expect(dialog.getByLabel("Name", { exact: true })).toHaveValue(
    "Unfinished bill",
  )
  await page.keyboard.press("Escape")
  await page
    .getByRole("dialog", { name: "Discard unsaved changes?" })
    .getByRole("button", { name: "Discard changes" })
    .click()
  await guide.getByRole("button", { name: "Add your first bill" }).click()
  await expect(
    dialog.getByRole("heading", { name: "Create category group" }),
  ).toBeVisible()
})

test("keeps the empty ledger action when the guide is disabled and restores it from the profile", async ({
  page,
}) => {
  await mockWorkspace(page, { empty: true })
  await page.goto("/")
  await expect(
    page.getByRole("button", { name: "Create ledger", exact: true }),
  ).toHaveCount(1)
  await page.getByRole("button", { name: "Setup guide options" }).click()
  await page.getByRole("menuitem", { name: "Turn off setup guide" }).click()
  await expect(
    page.getByRole("heading", { name: "No ledgers yet" }),
  ).toBeVisible()
  await page.reload()
  await expect(
    page.getByRole("heading", { name: "No ledgers yet" }),
  ).toBeVisible()
  const create = page.getByRole("button", {
    name: "Create ledger",
    exact: true,
  })
  await expect(create).toHaveCount(1)
  await create.click()
  const dialog = page.getByRole("dialog")
  await dialog.getByLabel("Name", { exact: true }).fill("Household ledger")
  await dialog
    .getByRole("button", { name: "Create ledger", exact: true })
    .click()
  await expect(dialog).toHaveCount(0)
  const guide = page.getByRole("region", {
    name: "Add your first bill",
  })
  await expect(guide).toHaveCount(0)
  await expect(
    page.getByRole("button", { name: "Show setup guide" }),
  ).toHaveCount(0)

  await page.goto("/settings")
  const preference = page.getByRole("checkbox", { name: "Setup guide" })
  await expect(preference).not.toBeChecked()
  await preference.click()
  await expect(preference).toBeChecked()
  await page.goto("/")
  await expect(
    guide.getByRole("button", { name: "Add your first bill" }),
  ).toBeVisible()
})

for (const manual of [true, false]) {
  test(`omits first-bill help when a ${manual ? "manual" : "recurring"} bill already exists`, async ({
    page,
  }) => {
    await mockWorkspace(page, { firstExists: true, manual })
    const setup = page.waitForResponse(
      (response) =>
        response.url().includes("/onboarding/dashboard/") && response.ok(),
    )
    await page.goto("/")
    await setup
    await expect(
      page.getByRole("heading", { name: "Dashboard", exact: true }),
    ).toBeVisible()
    await expect(
      page.getByRole("region", { name: "Add your first bill" }),
    ).toHaveCount(0)
  })
}

test("shows the first automatic billing period without starting a creation form", async ({
  page,
}) => {
  const submissions = await mockWorkspace(page, { automatic: true })
  await page.goto("/")
  const guide = page.getByRole("region", { name: "Add your first bill" })
  await expect(
    guide.getByText(/The first scheduled billing month is November 2026/),
  ).toBeVisible()
  await guide
    .getByRole("link", { name: `First payment for ${category.name}` })
    .click()
  await expect(
    page.getByText(/The first scheduled billing month is November 2026/),
  ).toBeVisible()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  expect(submissions).toHaveLength(0)
})

for (const demoWrites of [true, false]) {
  test(`demo opens the sample payment directly with writes ${demoWrites ? "enabled" : "disabled"}`, async ({
    page,
  }) => {
    if (demoWrites) await page.setViewportSize({ width: 390, height: 844 })
    await mockWorkspace(page, {
      firstExists: true,
      demoWrites,
      initialObligation: {
        ...obligation,
        current_amount: "89.99",
        amount_state: "confirmed",
        amount_source: "manual",
      },
      otherPayments: [
        {
          ...obligation,
          id: "planned-payment",
          key: "INET-2026-12",
          period: { year: 2026, month: 12 },
          current_amount: "99.99",
          amount_state: "estimated",
        },
      ],
    })
    const writes: string[] = []
    page.on("request", (request) => {
      const path = new URL(request.url()).pathname
      if (
        path.includes("/api/v1/") &&
        !["GET", "OPTIONS"].includes(request.method())
      ) {
        writes.push(path)
      }
    })
    await page.goto("/")
    await page.getByRole("link", { name: "View a sample payment" }).click()
    await expect(page).toHaveURL(
      (url) =>
        url.pathname === ledgerPath &&
        url.searchParams.get("obligation") === obligation.key &&
        !url.searchParams.has("setupPreview") &&
        !url.searchParams.has("firstPayment"),
    )
    const dialog = page.getByRole("dialog")
    await expect(
      dialog.getByRole("heading", { name: category.name }),
    ).toBeVisible()
    await expect(
      dialog.getByRole("button", { name: "Edit", exact: true }),
    ).toHaveCount(demoWrites ? 1 : 0)

    for (const search of ["", "?setupPreview=true&q=INET"]) {
      await page.goto(`${ledgerPath}/categories${search}`)
      await expect(page).not.toHaveURL(/setupPreview/)
      if (search) await expect(page).toHaveURL(/q=INET/)
      const menu = page.getByRole("button", {
        name: `More actions for ${category.name}`,
      })
      await menu.scrollIntoViewIfNeeded()
      await expect(menu).toBeInViewport({ ratio: 1 })
      await menu.click()
      await expect(
        page.getByRole("menuitem", { name: "View amount history" }),
      ).toBeVisible()
      await expect(
        page.getByRole("menuitem", { name: "Edit category" }),
      ).toHaveCount(demoWrites ? 1 : 0)
    }
    await page.getByRole("menuitem", { name: "View obligations" }).click()
    await expect(page).toHaveURL(/category=INET/)
    await expect(page).not.toHaveURL(/setupPreview/)
    expect(writes).toEqual([])
  })
}

test("omits the demo sample link when no payment is saved", async ({
  page,
}) => {
  await mockWorkspace(page, { demoWrites: true })
  const sample = page.waitForResponse((response) => {
    const { pathname, searchParams } = new URL(response.url())
    return (
      pathname.replace(/\/$/, "").endsWith(`${ledgerPath}/obligations`) &&
      !searchParams.has("year") &&
      !searchParams.has("month") &&
      !searchParams.has("due_from")
    )
  })
  await page.goto("/")
  await sample
  await expect(
    page.getByRole("link", { name: "View a sample payment" }),
  ).toHaveCount(0)
})

test("legacy demo payment links open the normal list without starting payment creation", async ({
  page,
}) => {
  const submissions = await mockWorkspace(page, { demoWrites: true })
  const paymentSearch = "year=2026&month=11&category=INET&firstPayment=INET"
  await page.goto(`${ledgerPath}?${paymentSearch}&setupPreview=true`)
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === ledgerPath &&
      url.searchParams.get("category") === category.code &&
      url.searchParams.get("year") === "2026" &&
      url.searchParams.get("month") === "11" &&
      !url.searchParams.has("setupPreview") &&
      !url.searchParams.has("firstPayment"),
  )
  await expect(
    page.getByRole("button", { name: "New obligation" }),
  ).toBeVisible()
  await expect(page.getByRole("dialog")).toHaveCount(0)

  await page.goto(`${ledgerPath}?${paymentSearch}`)
  await expect(
    page
      .getByRole("dialog")
      .getByRole("button", { name: "Save for completion", exact: true }),
  ).toBeVisible()
  expect(submissions).toHaveLength(0)
})

test("opens the obligation if the scheduler creates it before form submission", async ({
  page,
}) => {
  const submissions = await mockWorkspace(page, { racesWithScheduler: true })
  await page.goto(
    `${ledgerPath}?year=2026&month=11&category=INET&firstPayment=INET`,
  )
  const dialog = page.getByRole("dialog")
  await dialog
    .getByRole("button", { name: "Save for completion", exact: true })
    .click()
  await expect(
    dialog.getByRole("heading", { name: category.name }),
  ).toBeVisible()
  expect(submissions).toHaveLength(1)
  await dialog.getByRole("button", { name: "Close", exact: true }).click()
  await expect(dialog).toHaveCount(0)
  const row = page
    .getByTestId(/obligation-(row|card)$/)
    .filter({ hasText: obligation.key })
  await expect(row).toBeVisible()
  await row.getByText(category.name, { exact: true }).click()

  await dialog.getByRole("button", { name: "Edit", exact: true }).click()
  const edit = page.getByRole("dialog", { name: "Edit obligation" })
  await expect(edit.getByLabel("Due date")).toHaveValue("2026-10-30")
  await edit.getByLabel("Current amount").fill("49.99")
  await edit.getByRole("button", { name: "Save changes" }).click()
  await expect(edit).toHaveCount(0)
  await expect(
    dialog
      .getByRole("region", { name: "Payment summary" })
      .getByText("49.99 PLN"),
  ).toBeVisible()
})

for (const [language, actions, label] of [
  ["pl", "Więcej akcji dla Home internet", "Zobacz zobowiązania"],
  [
    "de",
    "Weitere Aktionen für Home internet",
    "Zahlungsverpflichtungen anzeigen",
  ],
] as const) {
  test(`${language}: opens the filtered obligations list from a category`, async ({
    page,
  }) => {
    const submissions = await mockWorkspace(page, {
      firstExists: true,
      automatic: true,
      language,
      otherPayments: [
        {
          ...obligation,
          id: "another-category-obligation",
          key: "RENT-2026-11",
          category_code: "RENT",
        },
      ],
    })
    await page.goto(`${ledgerPath}/categories`)
    await page.getByRole("button", { name: actions }).click()
    await page.getByRole("menuitem", { name: label }).click()
    await expect(page).toHaveURL(/category=INET/)
    await expect(page.getByRole("dialog")).toHaveCount(0)
    await expect(
      page
        .getByTestId(/obligation-(row|card)$/)
        .filter({ hasText: obligation.key }),
    ).toBeVisible()
    await expect(
      page
        .getByTestId(/obligation-(row|card)$/)
        .filter({ hasText: "RENT-2026-11" }),
    ).toHaveCount(0)
    expect(submissions).toHaveLength(0)
  })
}

test("opens the earliest recorded automatic payment after an ungenerated anchor", async ({
  page,
}) => {
  const submissions = await mockWorkspace(page, {
    automatic: true,
    firstExists: true,
    firstDueDate: "2026-09-01",
    otherPayments: [
      {
        ...obligation,
        id: "earlier",
        key: "INET-2026-08",
        period: { year: 2026, month: 8 },
      },
      {
        ...obligation,
        id: "later",
        key: "INET-2026-12",
        period: { year: 2026, month: 12 },
      },
    ],
  })
  await page.goto(
    `${ledgerPath}?period=all&lifecycle=&category=INET&firstPayment=INET`,
  )
  const dialog = page.getByRole("dialog")
  await expect(
    dialog
      .getByRole("region", { name: "Payment summary" })
      .getByText(obligation.key),
  ).toBeVisible()
  await dialog.getByRole("button", { name: "Close", exact: true }).click()
  await expect(
    page
      .getByTestId(/obligation-(row|card)$/)
      .filter({ hasText: obligation.key }),
  ).toBeVisible()
  expect(submissions).toHaveLength(0)
})

test("keeps schedule setup off the category list for an unscheduled manual category", async ({
  page,
}) => {
  await mockWorkspace(page, { unscheduled: true, manual: true })
  await page.goto(`${ledgerPath}/categories`)
  await expect(
    page.getByRole("link", { name: /First payment for/ }),
  ).toHaveCount(0)
  await expect(
    page.getByRole("button", { name: /Set up schedule/ }),
  ).toHaveCount(0)
  await viewCategoryObligations(page)
  await expect(page.getByRole("dialog")).toHaveCount(0)
})

test("does not offer the creation form to a viewer", async ({ page }) => {
  const submissions = await mockWorkspace(page, { viewer: true })
  const setupRequests: string[] = []
  page.on("request", (request) => {
    if (request.url().includes("/onboarding/dashboard/"))
      setupRequests.push(request.url())
  })
  await page.goto("/")
  await expect(
    page.getByRole("heading", { name: "Dashboard", exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole("region", { name: "Add your first bill" }),
  ).toHaveCount(0)
  expect(setupRequests).toEqual([])
  await page.goto(`${ledgerPath}?firstPayment=INET`)
  await expect(
    page.getByText(/The first payment cannot be opened/),
  ).toBeVisible()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  expect(submissions).toHaveLength(0)
})
