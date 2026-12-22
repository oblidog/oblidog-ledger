import type { ObligationLifecycle, ObligationPublic } from "@/client"
import { domainLabel } from "@/i18n/domainLabels"

export type LifecycleFilter = ObligationLifecycle | "" | "unpaid"

export const lifecycleOptions: LifecycleFilter[] = [
  "",
  "unpaid",
  "draft",
  "collecting_data",
  "ready",
  "paid",
  "canceled",
  "error",
]

export const minBillingYear = 1970
export const maxBillingYear = 2199
export const minBillingPeriod = `${minBillingYear}-01`
export const maxBillingPeriod = `${maxBillingYear}-12`

export const maxSelectedPeriods = 24

export type ObligationFilters = {
  periods: string[]
  categoryCode: string
  lifecycle: LifecycleFilter
}

export function isValidPeriod(year: number, month: number) {
  return (
    Number.isInteger(year) &&
    year >= minBillingYear &&
    year <= maxBillingYear &&
    Number.isInteger(month) &&
    month >= 1 &&
    month <= 12
  )
}

export function monthInputValue(year: string, month: string) {
  const parsedYear = Number(year)
  const parsedMonth = Number(month)
  if (!isValidPeriod(parsedYear, parsedMonth)) {
    return ""
  }
  return `${String(parsedYear).padStart(4, "0")}-${String(parsedMonth).padStart(2, "0")}`
}

export function parseMonthInput(value: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return null
  const [year, month] = value.split("-").map(Number)
  if (!isValidPeriod(year, month)) {
    return null
  }
  return { year: String(year), month: String(month) }
}

export function dueDateRange(year: number, month: number) {
  // setUTCFullYear preserves legacy years 1–99, which Date.UTC treats as 1901–1999.
  const minimum = new Date(0)
  minimum.setUTCFullYear(year, month - 1, 1)
  const maximum = new Date(minimum)
  maximum.setUTCMonth(month, 0)
  const lastApiDate = Date.UTC(9999, 11, 31)
  let businessDays = 0

  while (businessDays < 7 && maximum.getTime() < lastApiDate) {
    maximum.setUTCDate(maximum.getUTCDate() + 1)
    const day = maximum.getUTCDay()
    if (day !== 0 && day !== 6) {
      businessDays += 1
    }
  }

  return {
    min: minimum.toISOString().slice(0, 10),
    max: maximum.toISOString().slice(0, 10),
  }
}

export function parseObligationFilters(
  search: string,
  defaultLifecycle: LifecycleFilter,
  fallbackPeriod: { year: number; month: number },
): ObligationFilters {
  const params = new URLSearchParams(search)
  const year = Number(params.get("year"))
  const month = Number(params.get("month"))
  const period = isValidPeriod(year, month) ? { year, month } : fallbackPeriod
  const lifecycleParam = params.get("lifecycle") as LifecycleFilter | null
  const selected = [
    ...new Set(
      params.getAll("periods").filter((item) => parseMonthInput(item)),
    ),
  ]
    .slice(0, maxSelectedPeriods)
    .sort()
  const legacy = monthInputValue(String(period.year), String(period.month))

  return {
    periods:
      params.get("period") === "all"
        ? []
        : selected.length > 0
          ? selected
          : [legacy],
    categoryCode: (params.get("category") ?? "").toUpperCase().slice(0, 4),
    lifecycle:
      lifecycleParam !== null && lifecycleOptions.includes(lifecycleParam)
        ? lifecycleParam
        : defaultLifecycle,
  }
}

export function serializeObligationFilters(
  search: string,
  filters: ObligationFilters,
) {
  const params = new URLSearchParams(search)
  params.delete("year")
  params.delete("month")
  params.delete("period")
  params.delete("periods")
  params.delete("category")
  params.delete("lifecycle")

  const { periods } = filters
  if (periods.length > 1) {
    for (const period of periods) params.append("periods", period)
  } else {
    const selected = periods[0] && parseMonthInput(periods[0])
    if (selected) {
      params.set("year", selected.year)
      params.set("month", selected.month)
    } else {
      params.set("period", "all")
    }
  }
  if (filters.categoryCode) params.set("category", filters.categoryCode)
  params.set("lifecycle", filters.lifecycle)

  return params.toString()
}

export function lifecycleFilterLabel(lifecycle: LifecycleFilter) {
  return domainLabel("lifecycle", lifecycle)
}

export function canMarkObligationReady(obligation: ObligationPublic) {
  return (
    (obligation.lifecycle === "draft" ||
      obligation.lifecycle === "collecting_data") &&
    obligation.current_amount !== null &&
    obligation.due_date !== null &&
    obligation.amount_state !== "unknown" &&
    obligation.due_date_state !== "unknown"
  )
}

export function canEditObligation(obligation: ObligationPublic) {
  return (
    obligation.lifecycle === "draft" ||
    obligation.lifecycle === "collecting_data"
  )
}

export function canCancelObligation(obligation: ObligationPublic) {
  return obligation.lifecycle === "collecting_data"
}

export function canMarkObligationPaid(obligation: ObligationPublic) {
  return obligation.lifecycle === "ready"
}

export function canReopenObligation(obligation: ObligationPublic) {
  return ["ready", "paid", "canceled", "error"].includes(obligation.lifecycle)
}

export type FilterCategory = { code: string; name: string }
export function matchingCategories(
  categories: FilterCategory[],
  query: string,
) {
  const normalize = (value: string) =>
    value
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLocaleLowerCase()
      .replace(/ł/g, "l")
  const text = normalize(query.trim())
  return categories.filter((category) =>
    normalize(`${category.name} ${category.code}`).includes(text),
  )
}

export function canScheduleTransfer(obligation: ObligationPublic) {
  return (
    ["draft", "collecting_data", "ready"].includes(obligation.lifecycle) &&
    obligation.payment_execution !== "automatic_collection"
  )
}
