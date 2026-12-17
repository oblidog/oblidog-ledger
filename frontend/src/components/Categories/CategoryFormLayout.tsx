import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

export function CategoryFormLayout({
  children,
  mode,
  currency,
  automaticCollection,
  schedule,
  behaviorDescription,
}: {
  children: ReactNode
  mode: ReactNode
  currency: ReactNode
  automaticCollection: ReactNode
  schedule: ReactNode
  behaviorDescription?: string
}) {
  const { t } = useTranslation("app")

  return (
    <div className="grid gap-6 min-[56rem]:grid-cols-2 min-[56rem]:items-start">
      <section className="min-w-0 space-y-4">
        <h3 className="text-sm font-semibold">
          {t("categories.basic_information")}
        </h3>
        {children}
      </section>
      <section className="min-w-0 space-y-4 border-t pt-4 min-[56rem]:border-t-0 min-[56rem]:border-l min-[56rem]:pt-0 min-[56rem]:pl-6">
        <div>
          <h3 className="text-sm font-semibold">{t("categories.behavior")}</h3>
          {behaviorDescription && (
            <p className="text-sm text-muted-foreground">
              {behaviorDescription}
            </p>
          )}
        </div>
        <div className="grid items-start gap-4 sm:grid-cols-2 min-[56rem]:grid-cols-[minmax(0,1fr)_8rem]">
          {mode}
          {currency}
        </div>
        {automaticCollection}
        {schedule}
      </section>
    </div>
  )
}
