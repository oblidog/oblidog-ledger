import { Link } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"

export function DemoPaymentPreviewBanner({
  ledgerId,
  step,
}: {
  ledgerId: string
  step: "categories" | "obligations"
}) {
  const { t } = useTranslation("app")
  const title = t("onboarding.demo_preview_title")

  return (
    <section
      aria-label={title}
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-3"
    >
      <div className="min-w-0">
        <h2 className="font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">
          {t("onboarding.demo_preview_read_only")}{" "}
          {t(
            step === "categories"
              ? "onboarding.demo_preview_choose_category"
              : "onboarding.demo_preview_open_payment",
          )}
        </p>
      </div>
      <Button asChild variant="outline" className="min-h-11">
        <Link
          to="/ledgers/$ledgerId/categories"
          params={{ ledgerId }}
          search={{}}
        >
          {t("onboarding.demo_preview_exit")}
        </Link>
      </Button>
    </section>
  )
}
