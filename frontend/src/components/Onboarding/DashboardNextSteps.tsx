import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { Ellipsis, Wallet } from "lucide-react"
import { type ReactNode, Suspense, useState } from "react"
import { useTranslation } from "react-i18next"
import {
  CategoriesService,
  type CategoryPublic,
  type LedgerPublic,
  OnboardingService,
} from "@/client"
import { CreateGroupDialog } from "@/components/Categories/CategoryGroupDialogs"
import { CategoryPaymentAction } from "@/components/Categories/CategoryPaymentAction"
import { CreateCategoryDialog } from "@/components/Categories/CreateCategoryDialog"
import { firstScheduledPeriod } from "@/components/Categories/categoryPresentation"
import { categoryQueryKeys } from "@/components/Categories/categoryQueryKeys"
import AddLedger from "@/components/Ledgers/AddLedger"
import { useObligationList } from "@/components/Obligations/obligationQueries"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Skeleton } from "@/components/ui/skeleton"
import useAuth from "@/hooks/useAuth"
import { useLedgerEditorAccess } from "@/hooks/useLedgerCanEdit"
import { usePublicAppConfig } from "@/hooks/usePublicAppConfig"
import { useUpdateOnboardingGuide } from "@/hooks/useUpdateOnboardingGuide"
import { formatBillingPeriod } from "@/i18n/format"

function GuideMenu() {
  const { t } = useTranslation("app")
  const updateGuide = useUpdateOnboardingGuide()

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-11"
          aria-label={t("onboarding.options")}
          disabled={updateGuide.isPending}
        >
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => updateGuide.mutate(false)}>
          {t("onboarding.disable")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function DashboardEmptyLedger() {
  const { t } = useTranslation("app")
  const { user } = useAuth()
  const { data: config, isPending } = usePublicAppConfig()
  const showGuide =
    user && config && !config.is_demo && user.onboarding_guide_enabled !== false

  return (
    <section
      aria-labelledby="dashboard-empty-ledger"
      className="relative flex min-h-64 flex-col items-center justify-center gap-5 rounded-lg border border-dashed px-8 py-12 text-center"
    >
      {showGuide && (
        <div className="absolute right-2 top-2">
          <GuideMenu />
        </div>
      )}
      <div className="space-y-2">
        <span className="mx-auto mb-4 grid size-10 place-items-center rounded-lg bg-muted">
          <Wallet className="size-5" aria-hidden="true" />
        </span>
        <h2 id="dashboard-empty-ledger" className="text-lg font-semibold">
          {t(showGuide ? "onboarding.first_ledger" : "ledgers.no_ledgers_yet")}
        </h2>
        {showGuide && (
          <p className="max-w-sm text-sm text-muted-foreground">
            {t("onboarding.ledger_help")}
          </p>
        )}
      </div>
      {isPending ? (
        <Skeleton className="h-9 w-36" />
      ) : config && (!config.is_demo || config.demo_writes_enabled) ? (
        <Suspense fallback={<Skeleton className="h-9 w-36" />}>
          <AddLedger triggerLabel={t("ledgers.create_ledger")} />
        </Suspense>
      ) : (
        <Button asChild variant="outline">
          <Link to="/ledgers">{t("analytics.manage_ledgers")}</Link>
        </Button>
      )}
    </section>
  )
}

export function DashboardNextSteps({ ledger }: { ledger: LedgerPublic }) {
  const { user } = useAuth()
  const { data: config } = usePublicAppConfig()
  if (!user || !config) return null

  if (config.is_demo) return <DemoPaymentExample ledgerId={ledger.id} />

  if (user.onboarding_guide_enabled === false) return null

  return <WorkspaceNextStep key={ledger.id} ledger={ledger} />
}

function GuideCard({
  title,
  description,
  action,
  controls,
}: {
  title: string
  description: string
  action: ReactNode
  controls: ReactNode
}) {
  return (
    <section
      aria-label={title}
      className="space-y-3 rounded-lg border bg-card p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="font-semibold">{title}</h2>
        {controls}
      </div>
      <p className="text-sm text-muted-foreground">{description}</p>
      {action}
    </section>
  )
}

function DemoPaymentExample({ ledgerId }: { ledgerId: string }) {
  const { t } = useTranslation("app")
  const obligations = useObligationList(ledgerId, {
    periods: [],
    categoryCode: "",
    lifecycle: "",
  })
  const available = obligations.data?.data.filter(
    (obligation) => obligation.lifecycle !== "canceled",
  )
  const payment =
    available?.find(
      (obligation) =>
        obligation.current_amount !== null &&
        (obligation.amount_state === "confirmed" ||
          obligation.amount_state === "overridden"),
    ) ?? available?.[0]

  if (obligations.isError || !payment) return null

  return (
    <Button asChild variant="outline">
      <Link
        to="/ledgers/$ledgerId"
        params={{ ledgerId }}
        search={{
          year: payment.period.year,
          month: payment.period.month,
          lifecycle: "",
          obligation: payment.key,
        }}
      >
        {t("onboarding.demo_open_example")}
      </Link>
    </Button>
  )
}

type FirstBillForm =
  | { kind: "group" }
  | { kind: "category"; groupId: string }
  | { kind: "schedule"; category: CategoryPublic }

function WorkspaceNextStep({ ledger }: { ledger: LedgerPublic }) {
  const { t } = useTranslation("app")
  const ledgerId = ledger.id
  const canEdit = useLedgerEditorAccess(ledger)
  const [form, setForm] = useState<FirstBillForm | null>(null)
  const setup = useQuery({
    queryKey: ["dashboard-setup", ledgerId],
    queryFn: canEdit
      ? () => OnboardingService.readDashboardSetup({ ledgerId })
      : skipToken,
    retry: false,
  })

  if (!canEdit || !setup.isFetchedAfterMount) return null

  if (!form && !setup.data && setup.isError) {
    return (
      <GuideCard
        title={t("onboarding.title")}
        description={t("onboarding.load_error")}
        controls={<GuideMenu />}
        action={
          <Button variant="outline" onClick={() => void setup.refetch()}>
            {t("obligations.try_again")}
          </Button>
        }
      />
    )
  }
  if (
    !form &&
    (!setup.data || setup.data.has_obligations || setup.data.completed)
  ) {
    return null
  }

  return <FirstBillStep ledgerId={ledgerId} form={form} setForm={setForm} />
}

function FirstBillStep({
  ledgerId,
  form,
  setForm,
}: {
  ledgerId: string
  form: FirstBillForm | null
  setForm: (form: FirstBillForm | null) => void
}) {
  const { t } = useTranslation("app")
  const queryClient = useQueryClient()
  const groupListKey = categoryQueryKeys.groupList(ledgerId, false)
  const categories = useQuery({
    queryKey: categoryQueryKeys.categories(ledgerId),
    queryFn: () => CategoriesService.readCategories({ ledgerId }),
  })
  const groups = useQuery({
    queryKey: groupListKey,
    queryFn: () => CategoriesService.readCategoryGroups({ ledgerId }),
  })

  if (!categories.data || !groups.data) return null

  const active = categories.data.data.filter((category) => category.is_active)
  const scheduled = active.filter((category) => firstScheduledPeriod(category))
  // An open form owns the step until the user actually saves or dismisses it.
  const next =
    form?.kind === "schedule"
      ? form.category
      : !form
        ? (scheduled.find(
            (category) => category.data_source_policy === "hybrid",
          ) ??
          scheduled[0] ??
          active.find((category) => category.data_source_policy !== "manual"))
        : undefined

  if (next) {
    const period = firstScheduledPeriod(next)
    const description = !period
      ? t("onboarding.schedule_help", { name: next.name })
      : next.data_source_policy === "automatic"
        ? t("onboarding.automatic_help", {
            period: formatBillingPeriod(period),
          })
        : t("onboarding.payment_help")
    return (
      <GuideCard
        title={t("onboarding.title")}
        description={description}
        controls={<GuideMenu />}
        action={
          <Suspense fallback={<Skeleton className="h-9 w-36" />}>
            <CategoryPaymentAction
              ledgerId={ledgerId}
              groups={groups.data.data}
              category={next}
              canEdit
              open={form?.kind === "schedule"}
              onOpenChange={(open) =>
                setForm(open ? { kind: "schedule", category: next } : null)
              }
            />
          </Suspense>
        }
      />
    )
  }

  if (!form && active.length > 0) {
    return (
      <GuideCard
        title={t("onboarding.title")}
        description={t("onboarding.manual_payment_help")}
        controls={<GuideMenu />}
        action={
          <Button asChild>
            <Link to="/ledgers/$ledgerId" params={{ ledgerId }}>
              {t("obligations.obligations")}
            </Link>
          </Button>
        }
      />
    )
  }

  const availableGroups = groups.data.data.filter((group) => group.is_active)
  const showCategory = form
    ? form.kind === "category"
    : availableGroups.length > 0
  const initialGroupId =
    form?.kind === "category"
      ? form.groupId
      : availableGroups.length === 1
        ? availableGroups[0].id
        : ""
  const label = t("onboarding.title")

  return (
    <GuideCard
      title={label}
      description={t(
        showCategory ? "onboarding.category_help" : "onboarding.group_help",
      )}
      controls={<GuideMenu />}
      action={
        showCategory ? (
          <Suspense fallback={<Skeleton className="h-9 w-36" />}>
            <CreateCategoryDialog
              ledgerId={ledgerId}
              groups={availableGroups}
              triggerLabel={label}
              initialGroupId={initialGroupId}
              open={form?.kind === "category"}
              onOpenChange={(open) =>
                setForm(
                  open ? { kind: "category", groupId: initialGroupId } : null,
                )
              }
            />
          </Suspense>
        ) : (
          <CreateGroupDialog
            ledgerId={ledgerId}
            triggerLabel={label}
            open={form?.kind === "group"}
            onOpenChange={(open) => setForm(open ? { kind: "group" } : null)}
            onCreated={(group) => {
              queryClient.setQueryData<typeof groups.data>(
                groupListKey,
                (previous) => {
                  const data = [
                    ...(previous?.data ?? []).filter(
                      ({ id }) => id !== group.id,
                    ),
                    group,
                  ]
                  return { data, count: data.length }
                },
              )
              setForm({ kind: "category", groupId: group.id })
            }}
          />
        )
      }
    />
  )
}
