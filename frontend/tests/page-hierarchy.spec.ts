import { expect, type Page, test } from "@playwright/test"

const ledgerId = "11111111-1111-4111-8111-111111111111"
const userId = "22222222-2222-4222-8222-222222222222"
const electricityCategory = {
  id: "category",
  category_group_id: "group",
  name: "Electricity",
  code: "ELEC",
  is_active: true,
  currency: "EUR",
  data_source_policy: "manual",
}
test.use({ storageState: { cookies: [], origins: [] } })

async function workspace(
  page: Page,
  language: string,
  theme: string,
  owner = true,
) {
  await page.addInitScript(
    ({ language, theme }) => {
      localStorage.setItem("oblidog-language", language)
      localStorage.setItem("vite-ui-theme", theme)
    },
    { language, theme },
  )
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname.replace(/\/$/, "")
    const send = (json: unknown) => route.fulfill({ json })
    if (route.request().method() === "OPTIONS") return send({})
    if (path.endsWith("/utils/public-config"))
      return send({
        environment: "local",
        is_demo: false,
        demo_writes_enabled: false,
      })
    if (path.endsWith("/users/me"))
      return send({
        id: userId,
        email: "test@example.com",
        is_active: true,
        is_superuser: false,
        language,
      })
    const ledger = {
      id: ledgerId,
      name: "Unique workspace name",
      owner_user_id: owner ? userId : "other-owner",
      is_active: true,
      default_currency: "EUR",
    }
    if (path === "/api/v1/ledgers") return send({ data: [ledger], count: 1 })
    if (path === `/api/v1/ledgers/${ledgerId}`) return send(ledger)
    if (path.endsWith("/category-groups"))
      return send({
        data: [{ id: "group", name: "Household", is_active: true }],
        count: 1,
      })
    if (path.endsWith("/categories"))
      return send({
        data: [electricityCategory],
        count: 1,
      })
    if (path.includes("history-periods") || path.endsWith("/system-runs/tasks"))
      return send([])
    return send({ data: [], count: 0 })
  })
}

const titles = {
  en: ["Categories", "Obligations", "Integrations", "Analytics"],
  pl: ["Kategorie", "Zobowiązania", "Integracje", "Analizy"],
  de: [
    "Kategorien",
    "Zahlungsverpflichtungen",
    "Integrationen",
    "Auswertungen",
  ],
}
for (const language of ["en", "pl", "de"] as const) {
  for (const theme of ["light", "dark"]) {
    test(`${language} ${theme}: one page heading and no repeated workspace context`, async ({
      page,
    }) => {
      await workspace(page, language, theme)
      for (const [index, suffix] of [
        "/categories",
        "",
        "/integrations",
        "/analytics",
      ].entries()) {
        await page.goto(`/ledgers/${ledgerId}${suffix}`)
        const main = page.locator("main main")
        await expect(main.getByRole("heading", { level: 1 })).toHaveText(
          titles[language][index],
        )
        await expect(
          main.getByText("Unique workspace name", { exact: true }),
        ).toHaveCount(0)
        await expect(
          main.locator('a[href$="/system-run"], a[href="/"]'),
        ).toHaveCount(0)
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth,
          ),
        ).toBe(true)
      }
    })
  }
}

test("ledger tools remain keyboard accessible and owner-only", async ({
  page,
}, info) => {
  await workspace(page, "en", "light")
  await page.goto(`/ledgers/${ledgerId}`)
  if (info.project.name === "mobile")
    await page
      .getByRole("button", { name: "More", exact: true })
      .first()
      .click()
  const switcher = page.getByTestId("ledger-switcher")
  await expect(switcher).toBeEnabled()
  await switcher.press("Enter")
  await expect(page.getByRole("menu")).toContainText("Ledger tools")
  const run = page.getByRole("menuitem", { name: "System Run" })
  await expect(run).toBeVisible()
  await run.focus()
  await page.keyboard.press("Escape")
  await expect(switcher).toBeFocused()
  await page.keyboard.press("Enter")
  await run.focus()
  await page.keyboard.press("Enter")
  await expect(page).toHaveURL(`/ledgers/${ledgerId}/system-run`)
  if (info.project.name === "mobile")
    await expect(page.getByRole("dialog", { name: "Sidebar" })).toHaveCount(0)
})

test("viewers cannot access System run from ledger tools", async ({
  page,
}, info) => {
  await workspace(page, "en", "light", false)
  await page.goto(`/ledgers/${ledgerId}`)
  if (info.project.name === "mobile")
    await page
      .getByRole("button", { name: "More", exact: true })
      .first()
      .click()
  await page.getByTestId("ledger-switcher").click()
  await expect(page.getByRole("menuitem", { name: "System Run" })).toHaveCount(
    0,
  )
})

test("category filters and primary action survive the simpler table", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1024, height: 768 })
  await workspace(page, "en", "dark")
  await page.goto(`/ledgers/${ledgerId}/categories`)
  await expect(
    page.getByRole("cell", { name: "ELEC", exact: true }),
  ).toBeVisible()
  await page.screenshot({
    path: info.outputPath("categories.png"),
    fullPage: true,
  })
  const search = page.getByRole("textbox", { name: "Search name or code" })
  await search.fill("no match")
  await expect(
    page.getByRole("cell", { name: "ELEC", exact: true }),
  ).toHaveCount(0)
  await expect(
    page.getByText("No results found.", { exact: true }),
  ).toBeVisible()
  await search.fill("ELEC")
  await expect(
    page.getByRole("cell", { name: "ELEC", exact: true }),
  ).toBeVisible()
  await page.getByRole("combobox", { name: "Group", exact: true }).click()
  await page.getByRole("option", { name: "Household", exact: true }).click()
  await expect(page).toHaveURL(/group=group/)
  await page.getByRole("combobox", { name: "Status", exact: true }).click()
  await page.getByRole("option", { name: "Archived", exact: true }).click()
  await expect(
    page.getByRole("cell", { name: "ELEC", exact: true }),
  ).toHaveCount(0)
  await expect(page).toHaveURL(/status=archived/)
  await page.getByRole("button", { name: "New group", exact: true }).click()
  const dialog = page.getByRole("dialog")
  await dialog.getByLabel("Name", { exact: true }).fill("Another group")
  await expect(dialog.getByLabel("Name", { exact: true })).toHaveValue(
    "Another group",
  )
  await dialog.getByRole("button", { name: "Close", exact: true }).click()
  await page.getByRole("button", { name: "New category", exact: true }).click()
  await expect(dialog).toBeVisible()
  await dialog.getByLabel("Name", { exact: true }).fill("Another category")
  await dialog.getByLabel("Code", { exact: true }).fill("OTHR")
  await dialog.getByLabel("Group", { exact: true }).click()
  await page.getByRole("option", { name: "Household", exact: true }).click()
  await expect(dialog.getByLabel("Name", { exact: true })).toHaveValue(
    "Another category",
  )
  await expect(dialog.getByLabel("Code", { exact: true })).toHaveValue("OTHR")
  await expect(dialog.getByLabel("Group", { exact: true })).toContainText(
    "Household",
  )
})

test("narrow categories expose actions and details without horizontal scrolling", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 })
  await workspace(page, "de", "dark")

  const longName = "Abwasserversorgungsbetriebskostenabrechnung"
  const longGroup = "Zahlungsverpflichtungsverwaltungskosten"
  const supplier = "Wasserversorgungsdienstleistungsgesellschaft"
  const categories = [
    {
      ...electricityCategory,
      name: longName,
      code: "AQUA",
      description: "Jährliche Abrechnung",
      counterparty: {
        id: "supplier",
        name: supplier,
        short_name: null,
        logo_url: null,
      },
    },
    {
      ...electricityCategory,
      id: "phone",
      name: "Telefon",
      code: "KOMM",
      category_group_id: "communications",
    },
  ]
  await page.route(
    /\/api\/v1\/ledgers\/[^/?]+\/category-groups\/?(?:\?|$)/,
    (route) =>
      route.fulfill({
        json: {
          data: [
            { id: "group", name: longGroup, is_active: true },
            { id: "communications", name: "Kommunikation", is_active: true },
          ],
          count: 2,
        },
      }),
  )
  await page.route(
    /\/api\/v1\/ledgers\/[^/?]+\/categories\/?(?:\?|$)/,
    (route) =>
      route.fulfill({ json: { data: categories, count: categories.length } }),
  )

  await page.goto(`/ledgers/${ledgerId}/categories`)
  const list = page.getByRole("list", { name: "Kategorien", exact: true })
  const rows = list.getByRole("listitem")
  const water = rows.filter({ hasText: longName })
  const menu = water.getByRole("button", {
    name: `Weitere Aktionen für ${longName}`,
  })
  await expect(page.getByRole("table")).toHaveCount(0)
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toContainText(longName)
  await expect(water.getByText(longGroup, { exact: true })).toBeVisible()
  await expect(water.getByText(supplier, { exact: true })).toBeVisible()
  await menu.scrollIntoViewIfNeeded()
  await expect(menu).toBeInViewport({ ratio: 1 })
  await menu.click()
  await expect(
    page.getByRole("menuitem", { name: "Zahlungsverpflichtungen anzeigen" }),
  ).toBeVisible()
  await page.keyboard.press("Escape")

  await water.getByText("Details", { exact: true }).click()
  await expect(water.getByText("AQUA", { exact: true })).toBeVisible()
  await expect(water.getByText("Jährliche Abrechnung")).toBeVisible()
  expect(
    await list.evaluate((element) => element.scrollWidth - element.clientWidth),
  ).toBe(0)
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320)

  await page.getByRole("combobox", { name: "Sortieren nach" }).click()
  await page.getByRole("option", { name: "Gruppe", exact: true }).click()
  await expect(rows.first()).toContainText("Telefon")
  await expect(page).toHaveURL(/sort=group/)

  const group = page.getByRole("combobox", { name: "Gruppe", exact: true })
  await group.click()
  await page.getByRole("option", { name: longGroup, exact: true }).click()
  await expect(rows).toHaveCount(1)
  await expect(water).toBeVisible()
  await expect(page).toHaveURL(/group=group/)

  const search = page.getByRole("textbox", {
    name: "Nach Name oder Code suchen",
  })
  await search.fill("KOMM")
  await expect(rows).toHaveCount(0)
  await search.fill("AQUA")
  await expect(water).toBeVisible()
  await search.fill(longName)
  await expect(water).toBeVisible()
  await page.getByRole("combobox", { name: "Status", exact: true }).click()
  await page.getByRole("option", { name: "Archiviert", exact: true }).click()
  await expect(rows).toHaveCount(0)
  await expect(page).toHaveURL(/status=archived/)
})

test("keeps the category actions menu open while categories refetch", async ({
  page,
}) => {
  await workspace(page, "en", "light")
  await page.goto(`/ledgers/${ledgerId}/categories`)
  const actions = page.getByRole("button", {
    name: "More actions for Electricity",
  })
  await actions.click()
  const customFields = page.getByRole("menuitem", {
    name: "Manage custom fields",
  })
  await expect(customFields).toBeVisible()

  const refreshedDescription = "Details from background refetch"
  await page.route(/\/api\/v1\/ledgers\/[^/?]+\/categories(?:\?|$)/, (route) =>
    route.fulfill({
      json: {
        data: [{ ...electricityCategory, description: refreshedDescription }],
        count: 1,
      },
    }),
  )
  // Suspense queries stay fresh for at least one second.
  await page.clock.setFixedTime(new Date(Date.now() + 2_000))
  await page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")))

  await expect(page.getByText(refreshedDescription)).toBeVisible()
  await expect(customFields).toBeVisible()
  await customFields.click()
  await expect(page).toHaveURL(/\/custom-fields$/)
})

test("can reopen category actions after saving a category edit", async ({
  page,
}) => {
  await workspace(page, "en", "light")
  const categoriesPath = `/api/v1/ledgers/${ledgerId}/categories`
  let category = electricityCategory
  await page.route(`**${categoriesPath}**`, async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (
      path === `${categoriesPath}/${category.id}` &&
      request.method() === "PATCH"
    ) {
      category = { ...category, ...request.postDataJSON() }
      return route.fulfill({ json: category })
    }
    if (path === categoriesPath && request.method() === "GET") {
      return route.fulfill({ json: { data: [category], count: 1 } })
    }
    return route.fallback()
  })
  await page.goto(`/ledgers/${ledgerId}/categories`)

  const actions = page.getByRole("button", {
    name: "More actions for Electricity",
  })
  await actions.press("Enter")
  await page.getByRole("menuitem", { name: "Edit category" }).press("Enter")
  const dialog = page.getByRole("dialog", { name: "Edit category" })
  await expect(dialog).toBeVisible()
  const description = "Updated electricity category"
  await dialog.getByLabel("Description").fill(description)
  await dialog.getByRole("button", { name: "Save changes" }).click()

  await expect(dialog).toBeHidden()
  await expect(page.getByText(description, { exact: true })).toBeVisible()
  await expect(actions).toBeFocused()
  await actions.click()
  await expect(
    page.getByRole("menuitem", { name: "Edit category" }),
  ).toBeVisible()
})

test("preserves category edits and skips writes when the saved category changed", async ({
  page,
}) => {
  await workspace(page, "en", "light")
  const categoriesPath = `/api/v1/ledgers/${ledgerId}/categories`
  let category = electricityCategory
  const writes: string[] = []
  await page.route(`**${categoriesPath}**`, async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path === categoriesPath && request.method() === "GET") {
      return route.fulfill({ json: { data: [category], count: 1 } })
    }
    if (path.startsWith(`${categoriesPath}/`) && request.method() === "PATCH") {
      writes.push(path)
      return route.fulfill({ json: category })
    }
    return route.fallback()
  })
  await page.goto(`/ledgers/${ledgerId}/categories`)
  await page
    .getByRole("button", { name: "More actions for Electricity" })
    .click()
  await page.getByRole("menuitem", { name: "Edit category" }).click()
  const dialog = page.getByRole("dialog", { name: "Edit category" })
  const description = dialog.getByLabel("Description")
  await description.fill("Keep this draft")
  category = { ...category, currency: "PLN" }

  const save = dialog.getByRole("button", { name: "Save changes" })
  await save.click()
  await expect(dialog.getByRole("alert")).toContainText(
    "This category changed while you were editing",
  )
  await expect(description).toHaveValue("Keep this draft")
  await expect(save).toBeDisabled()
  expect(writes).toEqual([])
})

test("category edit adapts its fields and save action to the viewport", async ({
  isMobile,
  page,
}) => {
  if (!isMobile) await page.setViewportSize({ width: 980, height: 640 })
  await workspace(page, "en", "dark")
  await page.route(/\/api\/v1\/ledgers\/[^/?]+\/categories(?:\?|$)/, (route) =>
    route.fulfill({
      json: {
        data: [
          {
            ...electricityCategory,
            data_source_policy: "automatic",
            first_due_date: "2026-07-09",
            recurrence_interval: 1,
            recurrence_unit: "month",
          },
        ],
        count: 1,
      },
    }),
  )
  await page.route(/\/categories\/schedule-preview(?:\?|$)/, (route) =>
    route.fulfill({ json: { due_date: "2026-12-09" } }),
  )
  await page.route(/\/api\/v1\/counterparties\/search(?:\?|$)/, (route) =>
    route.fulfill({
      json: { items: [{ id: "supplier", name: "Electric Company" }] },
    }),
  )
  await page.goto(`/ledgers/${ledgerId}/categories`)
  await page
    .getByRole("button", { name: "More actions for Electricity" })
    .click()
  await page.getByRole("menuitem", { name: "Edit category" }).click()

  const dialog = page.getByRole("dialog", { name: "Edit category" })
  const group = dialog.getByRole("combobox", { name: "Group", exact: true })
  const mode = dialog.getByRole("combobox", { name: "Category mode" })
  const save = dialog.getByRole("button", { name: "Save changes" })
  const nextPayment = dialog.getByText("9 Dec 2026", { exact: true })
  await expect(nextPayment).toBeVisible()

  const groupBox = await group.boundingBox()
  const modeBox = await mode.boundingBox()
  if (!groupBox || !modeBox) throw new Error("Missing category fields")
  if (!isMobile) {
    expect(modeBox.x).toBeGreaterThanOrEqual(groupBox.x + groupBox.width)
    expect(modeBox.y).toBeLessThan(groupBox.y + groupBox.height)
    expect(groupBox.y).toBeLessThan(modeBox.y + modeBox.height)
    await expect(save).toBeInViewport({ ratio: 1 })
    await nextPayment.scrollIntoViewIfNeeded()
    await expect(save).toBeInViewport({ ratio: 1 })
    await expect(
      dialog.getByRole("heading", { name: "Edit category" }),
    ).toBeInViewport({ ratio: 1 })
  } else {
    expect(Math.abs(modeBox.x - groupBox.x)).toBeLessThan(2)
    expect(modeBox.y).toBeGreaterThan(groupBox.y)
    await save.scrollIntoViewIfNeeded()
    await expect(save).toBeInViewport({ ratio: 1 })
  }
  const calendarHelp = dialog.getByText("How due dates are calculated", {
    exact: true,
  })
  const calendarNote = dialog.getByText(
    "The business calendar can move a due date to an earlier business day.",
    { exact: true },
  )
  await expect(calendarNote).toBeHidden()
  if (isMobile) await calendarHelp.click()
  else await calendarHelp.press("Enter")
  await expect(calendarNote).toBeVisible()

  await dialog
    .getByRole("textbox", { name: "Search counterparty" })
    .fill("elec")
  await dialog.getByRole("button", { name: "Electric Company" }).click()
  await expect(
    dialog.getByText("Electric Company", { exact: true }),
  ).toBeVisible()
})

for (const viewport of [
  { width: 1366, height: 768 },
  { width: 390, height: 844 },
]) {
  test(`form dialog controls stay visible at ${viewport.width} × ${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport)
    await workspace(page, "en", "light")
    await page.goto(`/ledgers/${ledgerId}/categories`)

    const groupTrigger = page.getByRole("button", {
      name: "New group",
      exact: true,
    })
    await groupTrigger.click()
    const group = page.getByRole("dialog", { name: "Create category group" })
    const groupBody = group.locator('[data-slot="form-dialog-body"]')
    await expect(
      group.getByRole("button", { name: "Create group", exact: true }),
    ).toBeInViewport({ ratio: 1 })
    expect(
      await groupBody.evaluate((body) => body.scrollHeight - body.clientHeight),
    ).toBeLessThanOrEqual(1)
    const cancelGroup = group.getByRole("button", {
      name: "Cancel",
      exact: true,
    })
    if (viewport.width < 640) {
      await group
        .getByRole("textbox", { name: "Description", exact: true })
        .focus()
      await page.keyboard.press("Tab")
      await expect(cancelGroup).toBeFocused()
      await page.keyboard.press("Tab")
      await expect(
        group.getByRole("button", { name: "Create group", exact: true }),
      ).toBeFocused()
    }
    await cancelGroup.click()
    await expect(groupTrigger).toBeFocused()

    const categoryTrigger = page.getByRole("button", {
      name: "New category",
      exact: true,
    })
    await categoryTrigger.click()
    const category = page.getByRole("dialog", {
      name: "Create category",
      exact: true,
    })
    const body = category.locator('[data-slot="form-dialog-body"]')
    const submit = category.getByRole("button", {
      name: "Create category",
      exact: true,
    })
    const cancel = category.getByRole("button", { name: "Cancel", exact: true })
    await expect
      .poll(async () => {
        const box = await cancel.boundingBox()
        return box ? box.width - box.height : 0
      })
      .toBeGreaterThan(0)
    await expect
      .poll(() =>
        cancel.evaluate((button) => button.scrollWidth <= button.clientWidth),
      )
      .toBe(true)
    const heading = category.getByRole("heading", { name: "Create category" })
    const close = category.getByRole("button", { name: "Close", exact: true })

    await submit.click()
    const groupControl = category.getByRole("combobox", {
      name: "Group",
      exact: true,
    })
    const name = category.getByRole("textbox", { name: "Name", exact: true })
    await expect(name).toHaveAttribute("aria-invalid", "true")
    await expect(groupControl).toHaveAttribute("aria-invalid", "true")
    await expect(groupControl).toBeFocused()
    await expect(groupControl).toBeInViewport({ ratio: 1 })

    // Scroll inside the long form and verify that the dialog controls stay put.
    await body.evaluate((element) => {
      element.scrollTop = element.scrollHeight
    })
    await expect
      .poll(() => body.evaluate((element) => element.scrollTop))
      .toBeGreaterThan(0)
    await expect(heading).toBeInViewport({ ratio: 1 })
    await expect(close).toBeInViewport({ ratio: 1 })
    await expect(cancel).toBeInViewport({ ratio: 1 })
    await expect(submit).toBeInViewport({ ratio: 1 })
    expect(
      await category.evaluate(
        (element) => element.scrollWidth - element.clientWidth,
      ),
    ).toBeLessThanOrEqual(1)
    expect(
      await body.evaluate(
        (element) => element.scrollWidth - element.clientWidth,
      ),
    ).toBeLessThanOrEqual(1)
    const cancelBox = (await cancel.boundingBox())!
    const submitBox = (await submit.boundingBox())!
    if (viewport.width >= 640) {
      expect(cancelBox.x + cancelBox.width).toBeLessThan(submitBox.x)
    } else {
      expect(cancelBox.y + cancelBox.height).toBeLessThan(submitBox.y)
      expect(cancelBox.width).toBeCloseTo(submitBox.width)
    }

    // The earliest error is brought back into view after scrolling.
    await submit.click()
    await expect(groupControl).toBeFocused()
    const groupBox = (await groupControl.boundingBox())!
    const bodyBox = (await body.boundingBox())!
    expect(groupBox.y).toBeGreaterThanOrEqual(bodyBox.y)
    expect(groupBox.y + groupBox.height).toBeLessThanOrEqual(
      bodyBox.y + bodyBox.height,
    )
    await page.keyboard.press("Enter")
    await page.getByRole("option", { name: "Household", exact: true }).click()
    await expect(groupControl).toHaveAttribute("aria-invalid", "false")
    await submit.click()
    await expect(name).toBeFocused()
    await page.keyboard.press("Escape")
    await page
      .getByRole("dialog", { name: "Discard unsaved changes?" })
      .getByRole("button", { name: "Discard changes", exact: true })
      .click()
    await expect(category).toBeHidden()
    await expect(categoryTrigger).toBeFocused()
  })
}

test("medium and wide form dialogs keep side margins on tablets", async ({
  page,
}) => {
  const width = 720
  await page.setViewportSize({ width, height: 900 })
  await workspace(page, "en", "light")

  const expectSideMargins = async (name: string) => {
    const dialog = page.getByRole("dialog", { name, exact: true })
    await expect(dialog).toBeVisible()
    await expect
      .poll(async () => {
        const box = await dialog.boundingBox()
        if (!box) return 0
        return Math.round(Math.min(box.x, width - box.x - box.width))
      })
      .toBeGreaterThanOrEqual(16)
  }

  await page.goto(`/ledgers/${ledgerId}`)
  await page
    .getByRole("button", { name: "New obligation", exact: true })
    .click()
  await expectSideMargins("Create manual obligation")

  await page.goto(`/ledgers/${ledgerId}/categories`)
  await page
    .getByRole("button", { name: "More actions for Electricity" })
    .click()
  await page.getByRole("menuitem", { name: "Edit category" }).click()
  await expectSideMargins("Edit category")
})

test("category creation shares the responsive layout and keeps all modes usable in German", async ({
  isMobile,
  page,
}) => {
  await page.setViewportSize(
    isMobile ? { width: 390, height: 844 } : { width: 1366, height: 768 },
  )
  await workspace(page, "de", "light")
  await page.goto(`/ledgers/${ledgerId}/categories`)
  await page
    .getByRole("button", { name: "Neue Kategorie", exact: true })
    .click()

  const dialog = page.getByRole("dialog", { name: "Kategorie erstellen" })
  const save = dialog.getByRole("button", { name: "Kategorie erstellen" })
  const name = dialog.getByRole("textbox", { name: "Name", exact: true })
  const code = dialog.getByRole("textbox", { name: "Code", exact: true })
  const mode = dialog.getByRole("combobox", { name: "Kategoriemodus" })
  const currency = dialog.getByRole("combobox", { name: "Währung" })
  const due = dialog.getByLabel("Erste Fälligkeit")
  const automaticCollection = dialog.getByRole("checkbox", {
    name: "Zahlungen werden automatisch eingezogen",
  })

  await save.click()
  await expect(name).toHaveAttribute("aria-invalid", "true")
  await code.fill("gass")
  await expect(code).toHaveValue("GASS")

  for (const [label, scheduled] of [
    ["Hybrid", true],
    ["Manuell", false],
    ["Automatisch", true],
  ] as const) {
    await mode.click()
    await page.getByRole("option", { name: label, exact: true }).click()
    await expect(mode).toHaveText(label)
    if (scheduled) {
      await expect(due).toBeVisible()
    } else {
      await expect(due).toHaveCount(0)
    }
    await expect(automaticCollection).toBeVisible()
    await expect(save).toBeInViewport({ ratio: 1 })

    const nameBox = (await name.boundingBox())!
    const modeBox = (await mode.boundingBox())!
    const currencyBox = (await currency.boundingBox())!
    if (isMobile) {
      expect(modeBox.x).toBeCloseTo(nameBox.x)
      expect(currencyBox.x).toBeCloseTo(modeBox.x)
      expect(currencyBox.y).toBeGreaterThan(modeBox.y)
    } else {
      expect(modeBox.x).toBeGreaterThan(nameBox.x + nameBox.width)
      expect(currencyBox.x).toBeGreaterThan(modeBox.x + modeBox.width)
      expect(currencyBox.y).toBeCloseTo(modeBox.y)
    }

    expect(
      await dialog
        .locator('[data-slot="form-dialog-body"]')
        .evaluate((element) => element.scrollWidth - element.clientWidth),
    ).toBeLessThanOrEqual(1)
  }
})

for (const [language, isMobile] of [
  ["en", false],
  ["en", true],
  ["pl", false],
  ["pl", true],
  ["de", false],
  ["de", true],
] as const) {
  test(`${language}: manual obligation form preserves field order and payment defaults on ${isMobile ? "mobile" : "desktop"}`, async ({
    page,
  }) => {
    const labels = {
      en: {
        trigger: "New obligation",
        negative: "Enter an amount of zero or more.",
        invalidPeriod: "Choose a valid month from 1970 to 2199.",
        dialog: "Create manual obligation",
        save: "Save for completion",
        automatic: "Automatic collection",
        manual: "Manual payment",
        scheduled: "Transfer scheduled in the bank",
        automaticHelp:
          "Check after the due date that the payment was collected.",
        scheduledHelp:
          "Check after the due date that the transfer went through.",
      },
      pl: {
        trigger: "Nowe zobowiązanie",
        negative: "Wpisz kwotę równą zero lub większą.",
        invalidPeriod: "Wybierz prawidłowy miesiąc z lat 1970–2199.",
        dialog: "Utwórz ręczne zobowiązanie",
        save: "Zapisz do uzupełnienia",
        automatic: "Automatyczne pobranie",
        manual: "Płatność ręczna",
        scheduled: "Przelew zaplanowany w banku",
        automaticHelp: "Po terminie sprawdź, czy płatność została pobrana.",
        scheduledHelp: "Po terminie sprawdź, czy przelew został wykonany.",
      },
      de: {
        trigger: "Neue Zahlungsverpflichtung",
        negative: "Gib einen Betrag von null oder mehr ein.",
        invalidPeriod: "Wähle einen gültigen Monat zwischen 1970 und 2199.",
        dialog: "Manuelle Zahlungsverpflichtung erstellen",
        save: "Zur späteren Ergänzung speichern",
        automatic: "Automatischer Einzug",
        manual: "Manuelle Zahlung",
        scheduled: "Bei der Bank geplanter Überweisungsauftrag",
        automaticHelp:
          "Prüfe nach der Fälligkeit, ob die Zahlung eingezogen wurde.",
        scheduledHelp:
          "Prüfe nach der Fälligkeit, ob die Überweisung ausgeführt wurde.",
      },
    }[language]
    await page.setViewportSize(
      isMobile ? { width: 390, height: 844 } : { width: 1366, height: 768 },
    )
    await workspace(page, language, "light")
    await page.route(/\/categories\/?(?:\?|$)/, (route) =>
      route.fulfill({
        json: {
          data: [{ ...electricityCategory, automatic_collection: true }],
          count: 1,
        },
      }),
    )
    const submissions: unknown[] = []
    await page.route(/\/obligations\/?(?:\?|$)/, async (route) => {
      if (route.request().method() !== "POST") return route.fallback()
      submissions.push(route.request().postDataJSON())
      await route.fulfill({ json: { key: "ELEC-2026-10" } })
    })
    await page.goto(`/ledgers/${ledgerId}?year=2026&month=10`)

    const dialog = page.getByRole("dialog", { name: labels.dialog })
    const trigger = page.getByRole("button", {
      name: labels.trigger,
      exact: true,
    })
    const save = dialog.getByRole("button", { name: labels.save, exact: true })
    const payment = dialog.locator("#obligation-payment-execution")
    const choosePayment = async (label: string) => {
      await payment.click()
      await page.getByRole("option", { name: label, exact: true }).click()
    }

    for (const [month, paymentExecution] of [
      [10, undefined],
      [11, null],
      [12, "scheduled_transfer"],
    ] as const) {
      await trigger.click()
      const category = dialog.locator("#obligation-category")
      const period = dialog.locator("#obligation-period")
      await category.selectOption("ELEC")
      if (month === 10) {
        await period.fill("2200-01")
        await expect(period).toHaveAccessibleDescription(
          new RegExp(labels.invalidPeriod, "u"),
        )
        await expect(save).toBeDisabled()
      }
      await period.fill(`2026-${month}`)
      await expect(period).toHaveAttribute("aria-invalid", "false")
      await expect(payment).toHaveText(labels.automatic)
      if (paymentExecution === null) {
        await choosePayment(labels.manual)
        await expect(payment).not.toHaveAttribute("aria-describedby")
      } else if (paymentExecution === "scheduled_transfer") {
        await choosePayment(labels.scheduled)
        await expect(payment).toHaveAccessibleDescription(labels.scheduledHelp)
      } else {
        await expect(payment).toHaveAccessibleDescription(labels.automaticHelp)
      }

      const controls = await Promise.all(
        [
          category,
          period,
          dialog.locator("#obligation-current-amount"),
          payment,
          dialog.locator("#obligation-issue-date"),
          dialog.locator("#obligation-due-date"),
        ].map((field) => field.boundingBox()),
      )
      for (let index = 0; index < controls.length - 1; index++) {
        const first = controls[index]!
        const next = controls[index + 1]!
        if (isMobile || index % 2 === 1) {
          expect(next.y).toBeGreaterThan(first.y)
        } else {
          expect(next.x).toBeGreaterThan(first.x + first.width)
          expect(next.y).toBeCloseTo(first.y, 0)
        }
      }
      const amount = dialog.locator("#obligation-current-amount")
      await amount.fill("-1")
      await expect(amount).toHaveAccessibleDescription(labels.negative)
      await expect(save).toBeDisabled()
      await amount.fill("")
      await expect(amount).toHaveAttribute("aria-invalid", "false")
      await expect(save).toBeEnabled()
      await expect(save).toBeInViewport({ ratio: 1 })
      expect(
        await dialog
          .locator('[data-slot="form-dialog-body"]')
          .evaluate((body) => body.scrollWidth - body.clientWidth),
      ).toBeLessThanOrEqual(1)
      await save.click()
      await expect(dialog).toBeHidden()
      expect(submissions.at(-1)).toEqual({
        category_code: "ELEC",
        period: { year: 2026, month },
        data_ready: false,
        ...(paymentExecution !== undefined && {
          payment_execution: paymentExecution,
        }),
      })
    }
  })
}

test("starts a fresh manual obligation after a successful save", async ({
  page,
}) => {
  await workspace(page, "en", "light")
  const submissions: unknown[] = []
  await page.route(/\/obligations\/?(?:\?|$)/, async (route) => {
    if (route.request().method() !== "POST") return route.fallback()
    submissions.push(route.request().postDataJSON())
    await route.fulfill({ json: { key: "ELEC-2026-10" } })
  })
  await page.goto(`/ledgers/${ledgerId}?year=2026&month=10`)

  const trigger = page.getByRole("button", {
    name: "New obligation",
    exact: true,
  })
  const dialog = page.getByRole("dialog", { name: "Create manual obligation" })
  const category = dialog.getByLabel("Category", { exact: true })
  const period = dialog.getByLabel("Billing period")
  const amount = dialog.getByLabel("Current amount")
  const issueDate = dialog.getByLabel("Issue date")
  const dueDate = dialog.getByLabel("Due date")
  const notesToggle = dialog.getByText("Notes (optional)", { exact: true })
  const notes = dialog.getByLabel("Notes", { exact: true })

  await trigger.click()
  await category.selectOption("ELEC")
  await amount.fill("120")
  await issueDate.fill("2026-10-25")
  await dueDate.fill("2026-11-03")
  await notesToggle.click()
  await notes.fill("October invoice")
  const readiness = dialog.getByRole("switch", { name: "Ready to pay" })
  await expect(readiness).not.toBeChecked()
  await readiness.click()
  await expect(readiness).toBeChecked()
  await readiness.press("Space")
  await expect(readiness).not.toBeChecked()
  await expect(amount).toHaveValue("120")
  await expect(issueDate).toHaveValue("2026-10-25")
  await expect(dueDate).toHaveValue("2026-11-03")
  await expect(notes).toHaveValue("October invoice")
  await readiness.press("Space")
  await dialog.getByRole("button", { name: "Save as ready" }).click()
  await expect(dialog).toHaveCount(0)

  await trigger.click()
  await expect(category).toHaveValue("")
  await expect(period).toHaveValue("2026-10")
  await expect(amount).toHaveValue("")
  await expect(issueDate).toHaveValue("")
  await expect(dueDate).toHaveValue("")
  await expect(notes).toBeHidden()
  await notesToggle.click()
  await expect(notes).toHaveValue("")
  await expect(readiness).not.toBeChecked()
  const save = dialog.getByRole("button", { name: "Save for completion" })
  await expect(save).toBeDisabled()
  await category.selectOption("ELEC")
  await period.fill("2026-11")
  await save.click()
  await expect(dialog).toHaveCount(0)

  expect(submissions).toEqual([
    {
      category_code: "ELEC",
      period: { year: 2026, month: 10 },
      data_ready: true,
      current_amount: "120",
      issue_date: "2026-10-25",
      due_date: "2026-11-03",
      notes: "October invoice",
    },
    {
      category_code: "ELEC",
      period: { year: 2026, month: 11 },
      data_ready: false,
    },
  ])
})

test("protects a manual obligation draft and restores focus after Escape", async ({
  page,
}) => {
  await workspace(page, "en", "light")
  await page.goto(`/ledgers/${ledgerId}?year=2026&month=10`)
  const trigger = page.getByRole("button", {
    name: "New obligation",
    exact: true,
  })
  const form = page.getByRole("dialog", { name: "Create manual obligation" })
  const confirmation = page.getByRole("dialog", {
    name: "Discard unsaved changes?",
  })
  await trigger.click()
  await form.getByLabel("Category", { exact: true }).selectOption("ELEC")
  const amount = form.getByLabel("Current amount")
  await amount.fill("120")
  await amount.press("Escape")
  await expect(
    confirmation.getByRole("button", { name: "Keep editing", exact: true }),
  ).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(confirmation).toBeHidden()
  await expect(amount).toBeFocused()
  await expect(amount).toHaveValue("120")

  await amount.fill("")
  await form.getByLabel("Category", { exact: true }).selectOption("")
  await page.keyboard.press("Escape")
  await expect(form).toBeHidden()
  await expect(confirmation).toBeHidden()
  await expect(trigger).toBeFocused()
})

test.describe("touch dismissal", () => {
  test.use({ hasTouch: true })

  test("keeps a category draft when a nested picker closes or discard is declined", async ({
    page,
  }) => {
    await workspace(page, "en", "light")
    await page.goto(`/ledgers/${ledgerId}/categories`)
    const trigger = page.getByRole("button", {
      name: "New category",
      exact: true,
    })
    const form = page.getByRole("dialog", {
      name: "Create category",
      exact: true,
    })
    const confirmation = page.getByRole("dialog", {
      name: "Discard unsaved changes?",
    })
    // Make the content outlast the overlay to reproduce the touch race
    // when the user requests dismissal again before exit animations finish.
    await page.addStyleTag({
      content: `[data-slot="dialog-content"][data-state="closed"] { animation-duration: 2s !important; }`,
    })
    await trigger.tap()
    const name = form.getByLabel("Name", { exact: true })
    await name.fill("Heating")
    const group = form.getByRole("combobox", { name: "Group", exact: true })
    await group.tap()
    await expect(
      page.getByRole("option", { name: "Household", exact: true }),
    ).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(form).toBeVisible()
    await expect(confirmation).toBeHidden()

    await form.getByRole("button", { name: "Cancel", exact: true }).tap()
    await confirmation
      .getByRole("button", { name: "Keep editing", exact: true })
      .tap()
    await expect(name).toHaveValue("Heating")
    await form.getByRole("button", { name: "Close", exact: true }).tap()
    await confirmation
      .getByRole("button", { name: "Discard changes", exact: true })
      .tap()
    await expect(form).toBeHidden()

    await trigger.tap()
    await expect(name).toHaveValue("")
  })
})

test.describe("native date inputs with a different browser locale", () => {
  test.use({ locale: "en-US", timezoneId: "America/Los_Angeles" })

  test("explains December and May dates in Polish and sends unchanged ISO values", async ({
    page,
  }) => {
    await workspace(page, "pl", "dark")
    const submissions: unknown[] = []
    await page.route(/\/obligations\/?(?:\?|$)/, async (route) => {
      if (route.request().method() !== "POST") return route.fallback()
      submissions.push(route.request().postDataJSON())
      return route.fulfill({ json: { key: "ELEC-2026-12" } })
    })
    await page.goto(`/ledgers/${ledgerId}?year=2026&month=12`)
    await page.getByRole("button", { name: "Nowe zobowiązanie" }).click()
    const dialog = page.getByRole("dialog", {
      name: "Utwórz ręczne zobowiązanie",
    })
    const period = dialog.getByLabel("Okres rozliczeniowy", { exact: true })
    const issue = dialog.getByLabel("Data wystawienia", { exact: true })
    const due = dialog.getByLabel("Termin płatności", { exact: true })

    await expect(period).toHaveAttribute("type", "month")
    await expect(period).toHaveAccessibleDescription(/Wybrano: grudzień 2026/)
    await expect(issue).toHaveAttribute("type", "date")
    await expect(issue).toHaveAccessibleDescription(
      /kolejności widocznej w polu/,
    )
    await expect(issue).toHaveCSS("color-scheme", "dark")
    await expect(period).toHaveCSS("color-scheme", "dark")
    await dialog.getByLabel("Kategoria", { exact: true }).selectOption("ELEC")
    const save = dialog.getByRole("button", { name: "Zapisz do uzupełnienia" })
    // Simulate a browser that exposes the month control as a text field.
    await period.evaluate((element) => {
      if (element instanceof HTMLInputElement) element.type = "text"
    })
    for (const invalidMonth of ["2026-05-12", "2026-5"]) {
      await period.fill(invalidMonth)
      await expect(period).toHaveAttribute("aria-invalid", "true")
      await expect(save).toBeDisabled()
    }
    await period.evaluate((element) => {
      if (element instanceof HTMLInputElement) element.type = "month"
    })
    await period.fill("2026-12")
    await expect(period).toHaveAttribute("aria-invalid", "false")
    await issue.fill("2026-05-12")
    await due.fill("2026-12-05")
    await expect(issue).toHaveAccessibleDescription("Wybrano: 12 maja 2026")
    await expect(due).toHaveAccessibleDescription(
      /od 1 grudnia 2026.*Wybrano: 5 grudnia 2026/,
    )
    await expect(due).toHaveAttribute("min", "2026-12-01")
    await save.click()
    await expect(dialog).toBeHidden()
    expect(submissions).toEqual([
      {
        category_code: "ELEC",
        period: { year: 2026, month: 12 },
        issue_date: "2026-05-12",
        due_date: "2026-12-05",
        data_ready: false,
      },
    ])
  })

  test("keeps the light category calendar native and previews the selected ISO date", async ({
    page,
  }) => {
    await workspace(page, "pl", "light")
    const previews: unknown[] = []
    await page.route(/\/categories\/schedule-preview(?:\?|$)/, (route) => {
      previews.push(route.request().postDataJSON())
      return route.fulfill({
        json: { due_date: "2026-12-05", scheduled_date: "2026-12-05" },
      })
    })
    await page.goto(`/ledgers/${ledgerId}/categories`)
    await page.getByRole("button", { name: "Nowa kategoria" }).click()
    const dialog = page.getByRole("dialog", { name: "Utwórz kategorię" })
    const due = dialog.getByLabel("Termin pierwszej płatności")
    await expect(due).toHaveAttribute("type", "date")
    await expect(due).toHaveCSS("color-scheme", "light")
    await due.fill("2026-12-05")
    await expect(due).toHaveAccessibleDescription("Wybrano: 5 grudnia 2026")
    await expect
      .poll(() => previews.at(-1))
      .toMatchObject({
        first_due_date: "2026-12-05",
      })
  })
})
