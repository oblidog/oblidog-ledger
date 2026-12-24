import {
  createFileRoute,
  Outlet,
  redirect,
  useLocation,
} from "@tanstack/react-router"
import { Suspense } from "react"
import { useTranslation } from "react-i18next"
import { ObligationWorkspace } from "@/components/Obligations/ObligationWorkspace"
import { Card, CardContent } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { fetchPublicAppConfig } from "@/config"
import { useLedgerCanEdit } from "@/hooks/useLedgerCanEdit"
import { i18n } from "@/i18n"

export const Route = createFileRoute("/_layout/ledgers/$ledgerId")({
  beforeLoad: async ({ location }) => {
    const appConfig = await fetchPublicAppConfig()
    const search = new URLSearchParams(location.searchStr)
    if (appConfig.is_demo && search.get("setupPreview") === "true") {
      // Old demo links must not turn a preview into the first-payment form.
      search.delete("setupPreview")
      search.delete("firstPayment")
      const query = search.toString()
      const hash = location.hash ? `#${location.hash}` : ""
      throw redirect({
        href: `${location.pathname}${query ? `?${query}` : ""}${hash}`,
        replace: true,
      })
    }
    return { appConfig }
  },
  component: LedgerDetails,
  head: () => ({ meta: [{ title: i18n.t("app:ledgers.ledger_oblidog") }] }),
})

function LedgerDetails() {
  useTranslation()

  const { ledgerId } = Route.useParams()
  const location = useLocation()
  const isWorkspace = location.pathname === `/ledgers/${ledgerId}`
  const { appConfig } = Route.useRouteContext()
  const canManageComponents = useLedgerCanEdit(ledgerId, isWorkspace)

  if (!isWorkspace) {
    return <Outlet />
  }

  return (
    <div className="flex flex-col gap-4 md:gap-6">
      <Suspense fallback={<ObligationWorkspaceSkeleton />}>
        <ObligationWorkspace
          key={ledgerId}
          ledgerId={ledgerId}
          canEdit={
            canManageComponents &&
            (!appConfig.is_demo || appConfig.demo_writes_enabled)
          }
          defaultLifecycle={appConfig.is_demo ? "" : "unpaid"}
        />
      </Suspense>
    </div>
  )
}

function ObligationWorkspaceSkeleton() {
  useTranslation()

  return (
    <Card>
      <CardContent className="space-y-4 pt-6">
        <Skeleton className="h-6 w-1/3" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </CardContent>
    </Card>
  )
}
