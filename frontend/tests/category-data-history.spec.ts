import { expect, type Page, test } from "@playwright/test"

test.use({ timezoneId: "Europe/Warsaw" })

function uniqueName(prefix: string) {
  return `${prefix} ${Math.random().toString(36).slice(2, 8)}`
}

async function openCategories(page: Page) {
  await page
    .locator('[data-sidebar="sidebar"]')
    .getByRole("link", { name: "Categories" })
    .click()
}

async function openCategoryAction(
  page: Page,
  categoryName: string,
  action: string,
) {
  await page
    .getByRole("button", { name: `More actions for ${categoryName}` })
    .click()
  await page.getByRole("menuitem", { name: action }).click()
}

test("renders schema-driven category history with versioning and formatters", async ({
  page,
}) => {
  const ledgerName = uniqueName("Data history")
  const groupName = uniqueName("Utilities")
  const categoryName = uniqueName("Electricity")

  await page.goto("/ledgers")
  await page.getByRole("button", { name: "New ledger" }).click()
  await page
    .getByRole("dialog")
    .getByLabel("Name", { exact: true })
    .fill(ledgerName)
  await page.getByRole("button", { name: "Create ledger" }).click()
  await page.getByRole("link", { name: ledgerName }).click()
  await openCategories(page)

  await page.getByRole("button", { name: "New group" }).click()
  await page
    .getByRole("dialog")
    .getByLabel("Name", { exact: true })
    .fill(groupName)
  await page.getByRole("button", { name: "Create group" }).click()

  await page.getByRole("button", { name: "New category" }).click()
  await page.getByRole("dialog").getByLabel("Group", { exact: true }).click()
  await page.getByRole("option", { name: groupName }).click()
  await page
    .getByRole("dialog")
    .getByLabel("Name", { exact: true })
    .fill(categoryName)
  await page
    .getByRole("dialog")
    .getByLabel("Code", { exact: true })
    .fill("HIST")
  await page.getByRole("button", { name: "Create category" }).click()

  await openCategoryAction(page, categoryName, "Manage custom fields")
  await page.getByRole("button", { name: "Add field" }).click()
  await page.getByLabel("Field name").fill("reading")
  await page.getByLabel("Label").fill("Reading")
  await page.getByRole("button", { name: "Save custom fields" }).click()
  await expect(
    page.getByText("Custom fields saved as schema version 1"),
  ).toBeVisible()
  await page.getByRole("link", { name: "Back to categories" }).click()

  const schemas = {
    data: [
      {
        version: 3,
        is_active: true,
        created_at: "2026-09-06T12:00:00Z",
        schema: {
          type: "object",
          properties: {
            reading: { type: "number", title: "Meter reading" },
            precise: { type: "number", title: "Precise value" },
            visits: { type: "integer", title: "Visits" },
            active: { type: "boolean", title: "Active" },
            status: { type: "string", title: "Status", enum: ["ok", "warn"] },
            bill_date: { type: "string", format: "date", title: "Bill date" },
            captured_at: {
              anyOf: [
                { type: "string", format: "date-time" },
                { type: "null" },
              ],
              title: "Captured at",
            },
            offset_at: {
              type: "string",
              format: "date-time",
              title: "Offset at",
            },
            invalid_at: {
              type: "string",
              format: "date-time",
              title: "Invalid at",
            },
            untitled: { type: "string" },
            payload: { type: "object", title: "Payload" },
            samples: { type: "array", title: "Samples" },
            missing: { type: "string", title: "Missing" },
            nullable_text: {
              anyOf: [{ type: "string" }, { type: "null" }],
              title: "Nullable text",
            },
            optional_text: { type: "string", title: "Optional text" },
          },
        },
      },
      {
        version: 2,
        is_active: false,
        created_at: "2026-08-01T12:00:00Z",
        schema: {
          type: "object",
          properties: {
            legacy: { type: "number", title: "Legacy reading" },
          },
        },
      },
      {
        version: 1,
        is_active: false,
        created_at: "2026-07-01T12:00:00Z",
        schema: {
          type: "object",
          properties: { reading: { type: "number", title: "Old reading" } },
        },
      },
    ],
    count: 3,
  }

  await page.route("**/data-schemas", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(schemas),
    })
  })

  const version3Records = Array.from({ length: 21 }, (_, index) => {
    const number = 21 - index
    return {
      id: `record-${number}`,
      schema_version: 3,
      observed_at:
        number === 21
          ? "2026-09-07T15:28:04.518577Z"
          : new Date(Date.UTC(2026, 0, number)).toISOString(),
      source: "integration",
      data: {
        reading: number === 21 ? 12345.67 : number,
        precise: number === 21 ? 1.0002 : 1.0001,
        visits: number,
        active: number % 2 === 1,
        status: number === 21 ? "warn" : "ok",
        bill_date: "2026-02-03",
        captured_at: "2026-09-07T15:53:44.584000+02:00",
        offset_at: "2026-02-03T15:15:00+01:00",
        invalid_at: "not-a-date-time",
        untitled: "raw-name fallback",
        payload: { nested: "value" },
        samples: [1, 2, 3],
        nullable_text: number === 21 ? "current" : null,
        ...(number === 20 ? { optional_text: "present" } : {}),
      },
    }
  })

  await page.route("**/data-records*", async (route) => {
    const url = new URL(route.request().url())
    const version = Number(url.searchParams.get("schema_version"))
    const limit = Number(url.searchParams.get("limit") ?? "100")
    const offset = Number(url.searchParams.get("offset") ?? "0")

    let records: typeof version3Records = []
    if (version === 3) records = version3Records
    if (version === 2) {
      records = [
        {
          id: "legacy-record",
          schema_version: 2,
          observed_at: "2026-01-01T10:00:00Z",
          source: "manual",
          data: { legacy: 42 },
        } as (typeof version3Records)[number],
      ]
    }

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: records.slice(offset, offset + limit),
        count: records.length,
      }),
    })
  })

  await page.setViewportSize({ width: 320, height: 800 })
  await page
    .getByRole("link", { name: `View custom data for ${categoryName}` })
    .click()

  await expect(page).toHaveURL(/\/categories\/[^/]+\/data\?sort=desc$/)
  await expect(
    page.getByRole("heading", {
      name: `Custom data history for ${categoryName}`,
    }),
  ).toBeVisible()
  await expect(page.getByText("21 records for schema version 3.")).toBeVisible()

  const table = page.getByRole("table")
  await expect(
    table.getByRole("columnheader", { name: "Meter reading" }),
  ).toBeVisible()
  await expect(
    table.getByRole("columnheader", { name: "Visits" }),
  ).toBeVisible()
  await expect(
    table.getByRole("columnheader", { name: "Active" }),
  ).toBeVisible()
  await expect(
    table.getByRole("columnheader", { name: "Status" }),
  ).toBeVisible()
  await expect(
    table.getByRole("columnheader", { name: "Bill date" }),
  ).toBeVisible()
  await expect(
    table.getByRole("columnheader", { name: "Captured at" }),
  ).toBeVisible()
  await expect(
    table.getByRole("columnheader", { name: "Offset at" }),
  ).toBeVisible()
  await expect(
    table.getByRole("columnheader", { name: "Invalid at" }),
  ).toBeVisible()
  await expect(
    table.getByRole("columnheader", { name: "untitled" }),
  ).toBeVisible()
  await expect(
    table.getByRole("columnheader", { name: "Missing" }),
  ).toBeVisible()
  await expect(table.getByText("warn").first()).toBeVisible()
  await expect(table.getByText("Yes").first()).toBeVisible()
  await expect(table.getByText("—").first()).toBeVisible()
  await expect(table.getByText("raw-name fallback").first()).toBeVisible()
  await expect(table.getByText("View details").first()).toBeVisible()

  const formattedNumber = await page.evaluate(() =>
    new Intl.NumberFormat().format(12345.67),
  )
  await expect(table.getByText(formattedNumber).first()).toBeVisible()
  await expect(
    table.getByText("2026-09-07T15:53:44.584000+02:00", { exact: true }),
  ).toHaveCount(0)
  const browserTimeZone = await page.evaluate(
    () => new Intl.DateTimeFormat().resolvedOptions().timeZone,
  )
  expect(browserTimeZone).toBe("Europe/Warsaw")
  const formattedDateTime = await page.evaluate(() =>
    new Intl.DateTimeFormat(undefined, {
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      month: "short",
      year: "numeric",
    }).format(new Date("2026-02-03T14:15:00Z")),
  )
  const observedDateTime = table
    .locator('time[datetime="2026-09-07T15:28:04.518577Z"]')
    .first()
  const nullableDateTime = table
    .locator('time[datetime="2026-09-07T15:53:44.584000+02:00"]')
    .first()
  const offsetDateTime = table
    .locator('time[datetime="2026-02-03T15:15:00+01:00"]')
    .first()
  await expect(observedDateTime).toContainText(
    await page.evaluate(() =>
      new Intl.DateTimeFormat(undefined, {
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        month: "short",
        year: "numeric",
      }).format(new Date("2026-09-07T15:28:04.518577Z")),
    ),
  )
  await expect(nullableDateTime).toContainText(
    await page.evaluate(() =>
      new Intl.DateTimeFormat(undefined, {
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        month: "short",
        year: "numeric",
      }).format(new Date("2026-09-07T15:53:44.584000+02:00")),
    ),
  )
  await expect(offsetDateTime).toContainText(formattedDateTime)
  await expect(observedDateTime).toHaveAttribute(
    "title",
    "Exact value: 2026-09-07T15:28:04.518577Z",
  )
  await expect(nullableDateTime).toHaveAttribute(
    "title",
    "Exact value: 2026-09-07T15:53:44.584000+02:00",
  )
  await expect(table.getByText("not-a-date-time").first()).toBeVisible()
  await expect(
    table.locator('time[datetime="2026-02-03"]').first(),
  ).toBeVisible()

  await expect(page.getByText("Showing 1–20 of 21")).toBeVisible()
  await expect(table.locator("tbody tr")).toHaveCount(20)

  const newestRow = table.getByTestId("category-data-row-record-21")
  await expect(
    newestRow.getByRole("button", {
      name: "changed. Current: current. Previous: null",
    }),
  ).toBeVisible()
  const formattedPreciseDelta = await page.evaluate(() =>
    new Intl.NumberFormat(undefined, {
      maximumFractionDigits: 4,
      signDisplay: "always",
    }).format(1.0002 - 1.0001),
  )
  await expect(
    newestRow.getByRole("button", {
      name: "changed. Current: 1.0002. Previous: 1.0001",
    }),
  ).toContainText(formattedPreciseDelta)
  await expect(
    newestRow.getByRole("button", {
      name: "changed. Current: 2026-02-03. Previous: 2026-02-03",
    }),
  ).toHaveCount(0)
  await expect(
    newestRow.getByRole("button", {
      name: "removed. Current: not set. Previous: present",
    }),
  ).toBeVisible()

  const addedRow = table.getByTestId("category-data-row-record-20")
  await expect(
    addedRow.getByRole("button", {
      name: "added. Current: present. Previous: not set",
    }),
  ).toBeVisible()
  await expect(
    addedRow.getByRole("button", {
      name: "changed. Current: null. Previous: null",
    }),
  ).toHaveCount(0)

  const boundaryRow = table.getByTestId("category-data-row-record-2")
  const boundaryDelta = boundaryRow.getByRole("button", {
    name: "changed. Current: 2. Previous: 1",
  })
  await expect(boundaryDelta.first()).toContainText("+1")
  const deltaButton = boundaryDelta.first()
  await deltaButton.scrollIntoViewIfNeeded()
  // Use keyboard navigation rather than script focus after a pointer action.
  await deltaButton.press("Shift+Tab")
  await page.keyboard.press("Tab")
  await expect(deltaButton).toBeFocused()
  const differenceTooltip = page.getByRole("tooltip")
  await expect(differenceTooltip.getByText("Previous:")).toBeVisible()
  await expect(differenceTooltip.getByText("1", { exact: true })).toBeVisible()

  await page.getByRole("checkbox", { name: "Show differences" }).uncheck()
  await expect(
    newestRow.getByRole("button", { name: /^(changed|added|removed)\./ }),
  ).toHaveCount(0)
  await page.getByRole("checkbox", { name: "Show differences" }).check()

  const hasPageOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  )
  expect(hasPageOverflow).toBe(false)

  await page.getByRole("button", { name: "Next" }).click()
  await expect(page.getByText("Showing 21–21 of 21")).toBeVisible()
  await expect(page.getByRole("button", { name: "Next" })).toBeDisabled()

  await page.getByRole("button", { name: "Newest first" }).click()
  await expect(page.getByRole("button", { name: "Oldest first" })).toBeVisible()
  await expect(page.getByText("Showing 1–20 of 21")).toBeVisible()
  await expect(
    table
      .getByTestId("category-data-row-record-2")
      .getByRole("button", { name: "changed. Current: 2. Previous: 1" })
      .first(),
  ).toContainText("+1")

  await page.getByRole("button", { name: "Next" }).click()
  const ascendingBoundaryRow = table.getByTestId("category-data-row-record-21")
  await expect(
    ascendingBoundaryRow.getByRole("button", {
      name: "changed. Current: current. Previous: null",
    }),
  ).toBeVisible()
  await expect(table.locator("tbody tr")).toHaveCount(1)

  await page.getByRole("combobox", { name: "Schema version" }).click()
  await page.getByRole("option", { name: "Version 2" }).click()
  await expect(page).toHaveURL(/schema=2/)
  await expect(
    page.getByRole("columnheader", { name: "Legacy reading" }),
  ).toBeVisible()
  await expect(page.getByRole("cell", { name: "42" })).toBeVisible()

  await page.getByRole("combobox", { name: "Schema version" }).click()
  await page.getByRole("option", { name: "Version 1" }).click()
  await expect(page).toHaveURL(/schema=1/)
  await expect(
    page.getByText(
      "No records were saved with schema version 1 for the selected date range.",
    ),
  ).toBeVisible()

  await page.getByRole("link", { name: "Manage custom fields" }).click()
  await expect(page).toHaveURL(/\/custom-fields$/)
})
