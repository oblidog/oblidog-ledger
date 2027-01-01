import { expect, type Page, test } from "@playwright/test"
import type {
  CategoryDataSchemaProposalPublic,
  CategoryDataSchemaPublic,
  IntegrationCreate,
  IntegrationCredentialPublic,
  IntegrationPublic,
} from "../src/client"
import type { IntegrationRun } from "../src/components/Integrations/runHistoryApi"
import de from "../src/i18n/locales/de/app/integrations.json" with {
  type: "json",
}
import en from "../src/i18n/locales/en/app/integrations.json" with {
  type: "json",
}
import pl from "../src/i18n/locales/pl/app/integrations.json" with {
  type: "json",
}

// These UI scenarios intercept every API request and never use a live database.
test.use({ storageState: { cookies: [], origins: [] } })

const ledgerId = "11111111-1111-4111-8111-111111111111"
const integrationId = "22222222-2222-4222-8222-222222222222"
const categoryId = "33333333-3333-4333-8333-333333333333"
const credentialId = "44444444-4444-4444-8444-444444444444"
const root = `/ledgers/${ledgerId}/integrations`
const now = "2026-09-08T12:00:00Z"

const credential = (): IntegrationCredentialPublic => ({
  id: credentialId,
  key_prefix: "obd_live_old",
  created_at: now,
  last_used_at: null,
  expires_at: null,
  revoked_at: null,
})

const integration = (): IntegrationPublic => ({
  id: integrationId,
  ledger_id: ledgerId,
  name: "Phone bills",
  category_id: categoryId,
  credentials: [credential()],
  enabled: true,
  created_at: now,
  updated_at: now,
  enabled_at: now,
  stale_after_seconds: 93600,
  run_timeout_seconds: 1800,
  revision: 1,
  current_run_id: null,
  current_started_at: null,
  current_deadline_at: null,
  current_finished_at: null,
  last_finished_at: null,
  last_result: null,
  last_changes_detected: null,
  last_error_code: null,
  last_error_message: null,
  last_success_at: null,
  execution_state: "never_run",
  is_stale: false,
  health: "never_run",
})

async function mockApi(
  page: Page,
  items: IntegrationPublic[] = [],
  runs: IntegrationRun[] = [],
  language = "en",
) {
  const state = {
    items: structuredClone(items),
    create: null as IntegrationCreate | null,
    historyError: false,
    runOffsets: [] as number[],
    schema: null as CategoryDataSchemaPublic | null,
    proposal: null as CategoryDataSchemaProposalPublic | null,
  }
  const user = {
    id: "owner",
    email: "owner@example.com",
    full_name: "Owner",
    language,
    is_active: true,
    is_superuser: false,
  }
  const ledger = {
    id: ledgerId,
    owner_user_id: "owner",
    name: "Home",
    description: null,
    created_at: now,
    updated_at: now,
  }
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url())
    const path = url.pathname.replace(/\/$/, "")
    const method = route.request().method()
    const reply = (body: unknown, status = 200) =>
      route.fulfill({ status, json: body })
    if (path.endsWith("/utils/public-config"))
      return reply({
        environment: "local",
        is_demo: false,
        demo_credentials: null,
      })
    if (path.endsWith("/users/me")) return reply(user)
    if (path === "/api/v1/ledgers") return reply({ data: [ledger], count: 1 })
    if (path === `/api/v1/ledgers/${ledgerId}`) return reply(ledger)
    if (path.endsWith("/categories"))
      return reply({
        data: [
          {
            id: categoryId,
            ledger_id: ledgerId,
            name: "Phone",
            code: "PHONE",
            archived_at: null,
            active_data_schema_version: state.schema?.version ?? null,
          },
        ],
        count: 1,
      })
    if (path.endsWith("/data-schema-proposal")) return reply(state.proposal)
    if (path.endsWith("/data-schema"))
      return state.schema
        ? reply(state.schema)
        : reply({ detail: "No active schema" }, 404)
    if (path === `/api/v1${root}`) {
      if (method === "POST") {
        state.create = route.request().postDataJSON() as IntegrationCreate
        const item = {
          ...integration(),
          ...state.create,
          credentials: [credential()],
        }
        state.items.push(item)
        return reply(
          {
            integration: item,
            credential: item.credentials[0],
            connection_key: "obd_live_created_once",
          },
          201,
        )
      }
      return reply({ data: state.items, count: state.items.length })
    }
    if (path === `/api/v1${root}/${integrationId}/runs`) {
      if (state.historyError) return reply({ detail: "Unavailable" }, 500)
      const offset = Number(url.searchParams.get("offset") ?? 0)
      const limit = Number(url.searchParams.get("limit") ?? 20)
      state.runOffsets.push(offset)
      return reply({
        data: runs.slice(offset, offset + limit),
        count: runs.length,
      })
    }
    const match = path.match(
      new RegExp(`^/api/v1${root}/([^/]+)(?:/credentials(?:/([^/]+))?)?$`),
    )
    if (match) {
      const item = state.items.find((entry) => entry.id === match[1])
      if (!item) return reply({ detail: "Integration not found" }, 404)
      if (match[2] && method === "DELETE") {
        const found = item.credentials.find((entry) => entry.id === match[2])
        if (found) found.revoked_at = now
        return reply(null, 204)
      }
      if (path.endsWith("/credentials") && method === "POST") {
        const created = {
          ...credential(),
          id: "55555555-5555-4555-8555-555555555555",
          key_prefix: "obd_live_new",
        }
        item.credentials.push(created)
        return reply(
          { credential: created, connection_key: "obd_live_rotated_once" },
          201,
        )
      }
      return reply(item)
    }
    if (
      method === "GET" &&
      /\/(members|obligations|category-groups)$/.test(path)
    )
      return reply({ data: [], count: 0 })
    return reply({ detail: `Unexpected mock request: ${method} ${path}` }, 500)
  })
  return state
}

test("owner creates an integration and is shown its connection key once", async ({
  page,
}) => {
  const state = await mockApi(page)
  await page.goto(root)
  await page.getByRole("button", { name: "Add integration" }).click()
  await page.getByLabel("Name", { exact: true }).fill("Phone bills")
  await page.getByLabel("Category", { exact: true }).selectOption(categoryId)
  await page.getByRole("button", { name: "Create integration" }).click()

  await expect(page.getByText("Connection key", { exact: true })).toBeVisible()
  await expect(
    page.getByText("obd_live_created_once", { exact: true }),
  ).toBeVisible()
  expect(state.create).toEqual({
    name: "Phone bills",
    category_id: categoryId,
  })
})

test("owner rotates and revokes individual connection keys", async ({
  page,
}) => {
  await mockApi(page, [integration()])
  await page.goto(`${root}/${integrationId}`)
  await page.getByRole("button", { name: "Generate new key" }).click()
  await expect(
    page.getByText("obd_live_rotated_once", { exact: true }),
  ).toBeVisible()

  await page.getByRole("button", { name: "Revoke key" }).first().click()
  await expect(page.getByText(/obd_live_old.*revoked/)).toBeVisible()
})

test("actions menu links to the integration and its category data", async ({
  page,
}) => {
  await mockApi(page, [integration()])
  await page.goto(root)

  await page.getByRole("button", { name: "Actions for Phone bills" }).click()
  await expect(
    page.getByRole("menuitem", { name: "View integration" }),
  ).toHaveAttribute("href", `${root}/${integrationId}`)
  await expect(
    page.getByRole("menuitem", { name: "View category data" }),
  ).toHaveAttribute(
    "href",
    `/ledgers/${ledgerId}/categories/${categoryId}/data?sort=desc`,
  )
})

test("integration data links open the proposal and point back to its author", async ({
  page,
}) => {
  const author = {
    ...integration(),
    id: "55555555-5555-4555-8555-555555555555",
    name: "Phone import backup",
  }
  const state = await mockApi(page, [integration(), author])
  const categoryPath = `/ledgers/${ledgerId}/categories/${categoryId}`
  await page.goto(`${root}/${integrationId}`)
  await expect(page.getByText(/No schema has been saved yet/)).toBeVisible()
  await expect(
    page.getByRole("link", { name: "Review schema proposal" }),
  ).toHaveCount(0)

  state.schema = {
    version: 1,
    schema: { type: "object" },
    is_active: true,
    created_at: now,
  }
  state.proposal = {
    id: "66666666-6666-4666-8666-666666666666",
    base_version: 1,
    proposed_schema: {
      type: "object",
      properties: { amount: { type: "number" } },
    },
    submitted_at: now,
    integration_id: author.id,
    integration_name: author.name,
  }
  await page.reload()
  await expect(page.getByText("Active schema version: 1")).toBeVisible()
  await expect(
    page.getByRole("link", { name: "View category data" }),
  ).toHaveAttribute("href", `${categoryPath}/data?sort=desc`)
  await page.getByRole("link", { name: "Review schema proposal" }).click()
  await expect(page).toHaveURL(
    `${categoryPath}/custom-fields?reviewProposal=true`,
  )
  await expect(
    page.getByText('properties["amount"]', { exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole("link", { name: "View integration" }),
  ).toHaveAttribute("href", `${root}/${author.id}`)
})

const historyRun = (
  index: number,
  overrides: Partial<IntegrationRun> = {},
): IntegrationRun => ({
  id: `run-${index}`,
  integration_id: integrationId,
  started_at: now,
  deadline_at: "2026-09-08T12:30:00Z",
  finished_at: "2026-09-08T12:00:02Z",
  result: "success",
  changes_detected: false,
  error_code: null,
  error_message: null,
  ...overrides,
})

test("run history shows outcomes on mobile and paginates older runs", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const runs = [
    historyRun(0, {
      result: null,
      finished_at: null,
      deadline_at: new Date(Date.now() + 3_600_000).toISOString(),
    }),
    historyRun(1, { result: null, finished_at: null }),
    historyRun(2, {
      result: "failure",
      changes_detected: null,
      error_code: "provider_error",
      error_message: `Provider unavailable ${"x".repeat(200)}`,
    }),
    historyRun(3, { changes_detected: true }),
    ...Array.from({ length: 17 }, (_, index) => historyRun(index + 4)),
  ]
  const state = await mockApi(page, [integration()], runs)
  await page.goto(`${root}/${integrationId}`)
  const history = page.getByRole("region", { name: "Run history" })
  await expect(history.getByRole("listitem")).toHaveCount(20)
  await expect(history.getByText("Running", { exact: true })).toBeVisible()
  await expect(history.getByText("Timed out", { exact: true })).toBeVisible()
  await expect(history.getByText("Failure", { exact: true })).toBeVisible()
  await expect(
    history.getByText("Changes detected", { exact: true }),
  ).toBeVisible()
  await expect(
    history.getByText("No changes", { exact: true }).first(),
  ).toBeVisible()
  await expect(
    history.getByText("provider_error", { exact: true }),
  ).toBeVisible()
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true)
  await history.getByRole("button", { name: "Older runs" }).click()
  await expect(history.getByRole("listitem")).toHaveCount(1)
  await expect(history.getByText("21–21 of 21 runs")).toBeVisible()
  expect(state.runOffsets).toContain(20)
  await history.getByRole("button", { name: "Newer runs" }).click()
  await expect(history.getByRole("listitem")).toHaveCount(20)
})

test("run history can retry a failed load and displays its empty state", async ({
  page,
}) => {
  const state = await mockApi(page, [integration()])
  state.historyError = true
  await page.goto(`${root}/${integrationId}`)
  const history = page.getByRole("region", { name: "Run history" })
  await expect(history.getByText("Could not load run history")).toBeVisible({
    timeout: 15_000,
  })
  state.historyError = false
  await history.getByRole("button", { name: "Retry history" }).click()
  await expect(history.getByText("No runs recorded yet.")).toBeVisible()
  await expect(
    history.getByText("Could not load run history"),
  ).not.toBeVisible()
})

for (const [language, labels] of Object.entries({ en, pl, de })) {
  for (const theme of ["light", "dark"]) {
    test(`integration list preserves health and secondary outcomes: ${language}, ${theme}`, async ({
      page,
    }) => {
      await page.addInitScript(
        ({ language, theme }) => {
          localStorage.setItem("oblidog-language", language)
          localStorage.setItem("vite-ui-theme", theme)
        },
        { language, theme },
      )
      const states = [
        "error",
        "stale",
        "timed_out",
        "disabled",
        "never_run",
        "running",
        "healthy",
      ] as const
      await mockApi(
        page,
        states.map((health, index) => ({
          ...integration(),
          id: `${integrationId.slice(0, -1)}${index}`,
          name: `Provider ${health} ${"X".repeat(80)}`,
          health,
          enabled: health !== "disabled",
          // An older success must never override the health supplied by the API.
          last_result: "success",
          last_finished_at: now,
          last_changes_detected: true,
          current_started_at: "2026-09-09T12:00:00Z",
        })),
        [],
        language,
      )
      await page.goto(root)
      const list = page.getByRole("list", {
        name: labels.integrations,
        exact: true,
      })
      const rows = list.getByRole("listitem")
      await expect(rows).toHaveCount(states.length)
      const healthLabels = [
        labels.failed,
        labels.report_overdue,
        labels.timed_out,
        labels.disabled,
        labels.never_run,
        labels.running,
        labels.healthy,
      ]
      for (let index = 0; index < states.length; index++) {
        const row = rows.nth(index)
        await expect(row.locator('[data-slot="badge"]')).toHaveText(
          healthLabels[index],
        )
        await expect(
          row.getByText(labels.success, { exact: true }),
        ).not.toBeVisible()
        await expect(
          row.getByRole("link", { name: labels.review_run_history }),
        ).toHaveCount(index < 3 ? 1 : 0)
      }
      const details = rows.first().locator("summary")
      await details.focus()
      await page.keyboard.press("Enter")
      await expect(
        rows.first().getByText(labels.success, { exact: true }),
      ).toBeVisible()
      await expect(
        rows.first().getByText(labels.changes_detected, { exact: true }),
      ).toBeVisible()
      await expect(
        rows.first().getByText(labels.enabled, { exact: true }),
      ).toBeVisible()
      await expect(rows.first().locator("details")).toHaveAttribute("open", "")
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true)
      await page.screenshot({
        path: test.info().outputPath(`integrations-${language}-${theme}.png`),
        fullPage: true,
      })
      await rows
        .first()
        .getByRole("link", { name: labels.review_run_history })
        .click()
      await expect(page).toHaveURL(
        new RegExp(`/integrations/${integrationId.slice(0, -1)}0$`),
      )
    })
  }
}
