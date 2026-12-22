import { ChevronDown } from "lucide-react"
import { type ReactNode, useState } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { CounterpartyLogo } from "@/features/counterparties/CounterpartyLogo"
import { domainLabel } from "@/i18n/domainLabels"
import { cn } from "@/lib/utils"

import {
  type CategoryRow,
  categoryCounterparty,
  categoryRecurrenceLabel,
} from "./categoryPresentation"

const PAGE_SIZE = 10

export function CategoryMobileList({
  rows,
  renderActions,
}: {
  rows: CategoryRow[]
  renderActions: (category: CategoryRow) => ReactNode
}) {
  const { t } = useTranslation(["common", "app"])
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)

  if (!rows.length) {
    return (
      <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">
        {t("app:common.no_results_found")}
      </p>
    )
  }

  return (
    <>
      <ul
        aria-label={t("app:categories.categories")}
        className="space-y-2"
        // biome-ignore lint/a11y/noRedundantRoles: Tailwind removes the list markers Safari uses for list semantics.
        role="list"
      >
        {rows.slice(0, visibleCount).map((category) => {
          const counterparty = categoryCounterparty(category)
          const details = [
            [t("app:categories.code"), category.code],
            [
              t("app:categories.mode"),
              domainLabel("categoryMode", category.data_source_policy),
            ],
            [
              t("app:categories.recurrence"),
              categoryRecurrenceLabel(category, t),
            ],
            [t("app:categories.currency"), category.currency],
            [
              t("app:categories.status"),
              t(
                category.is_active
                  ? "app:categories.active_a733b8"
                  : "app:categories.archived",
              ),
            ],
          ]
          return (
            <li
              key={category.id}
              className="rounded-lg border bg-card px-3 pt-2 [overflow-wrap:anywhere]"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 space-y-1 pt-1.5">
                  <p
                    className={cn(
                      "font-semibold",
                      !category.is_active &&
                        "text-muted-foreground line-through",
                    )}
                  >
                    {category.name}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {category.groupName}
                  </p>
                  {counterparty && (
                    <div className="flex items-start gap-2 text-sm text-muted-foreground">
                      <CounterpartyLogo
                        counterparty={counterparty}
                        className="size-5"
                      />
                      <span className="min-w-0">{counterparty.name}</span>
                    </div>
                  )}
                </div>
                <div className="shrink-0">{renderActions(category)}</div>
              </div>
              <details className="group mt-1">
                <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-1 rounded-sm text-sm text-muted-foreground focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                  <ChevronDown
                    aria-hidden="true"
                    className="size-4 group-open:rotate-180"
                  />
                  {t("app:categories.details")}
                </summary>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-2 border-t py-3 text-sm">
                  {details.map(([label, value]) => (
                    <div key={label}>
                      <dt className="text-muted-foreground">{label}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                  {category.description && (
                    <div className="col-span-2">
                      <dt className="text-muted-foreground">
                        {t("app:categories.description")}
                      </dt>
                      <dd>{category.description}</dd>
                    </div>
                  )}
                </dl>
              </details>
            </li>
          )
        })}
      </ul>
      {visibleCount < rows.length && (
        <Button
          className="min-h-11 w-full"
          variant="outline"
          onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}
        >
          {t("app:categories.show_more")}
        </Button>
      )}
    </>
  )
}
