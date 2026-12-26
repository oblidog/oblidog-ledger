import { Ban, CircleCheck, CreditCard, Pencil, RotateCcw } from "lucide-react"
import { useTranslation } from "react-i18next"
import type { ObligationPublic } from "@/client"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { i18n } from "@/i18n"
import { domainLabel } from "@/i18n/domainLabels"
import { formatAmount, formatBillingPeriod, formatDate } from "@/i18n/format"
import { ObligationActionHistory } from "./ObligationActionHistory"
import { ObligationComponentsSection } from "./ObligationComponentsSection"
import { ObligationFieldDetails } from "./ObligationFieldDetails"
import { ObligationPaymentExecution } from "./ObligationPaymentExecution"
import { ObligationPaymentSummary } from "./ObligationPaymentSummary"
import {
  canCancelObligation,
  canEditObligation,
  canMarkObligationPaid,
  canMarkObligationReady,
  canReopenObligation,
  canScheduleTransfer,
} from "./obligationLogic"
import {
  sourceBadgeClasses,
  touchDialogClasses,
} from "./obligationPresentation"
import { useObligationDetail } from "./obligationQueries"
import type { useObligationActions } from "./useObligationActions"

export function ObligationDetailsDialog({
  ledgerId,
  selectedKey,
  onClose,
  canEdit,
  actions,
  setPaymentConfirmation,
  setEditingObligation,
}: {
  ledgerId: string
  selectedKey: string | null
  onClose: () => void
  canEdit: boolean
  actions: ReturnType<typeof useObligationActions>
  setPaymentConfirmation: (value: ObligationPublic | null) => void
  setEditingObligation: (value: ObligationPublic | null) => void
}) {
  useTranslation()
  const selected = useObligationDetail(ledgerId, selectedKey)
  const {
    actionPending,
    runAction,
    markReady,
    scheduleTransfer,
    cancel,
    reopen,
    showErrorToast,
    showSuccessToast,
  } = actions
  return (
    <Dialog
      open={selectedKey !== null}
      onOpenChange={(open) => !open && onClose()}
    >
      <DialogContent
        className={`flex max-h-[min(90dvh,calc(100vh-2rem))] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl ${touchDialogClasses}`}
      >
        <DialogHeader
          tabIndex={0}
          className="max-h-[25dvh] shrink-0 flex-col overflow-y-auto border-b px-4 py-4 pr-12 text-left focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2 sm:px-6 sm:pr-14"
        >
          <DialogTitle className="break-words [overflow-wrap:anywhere]">
            {selected.data?.name ||
              selected.data?.category_code ||
              i18n.t("app:obligations.obligation")}
          </DialogTitle>
          <DialogDescription>
            {selected.data
              ? formatBillingPeriod(selected.data.period)
              : i18n.t("app:obligations.obligation_details")}
          </DialogDescription>
        </DialogHeader>
        {selected.data ? (
          <Tabs
            key={selected.data.key}
            defaultValue="details"
            className="min-h-0 min-w-0 flex-1 gap-0"
          >
            <TabsList className="mx-4 my-3 h-14 w-fit max-w-[calc(100%-2rem)] shrink-0 sm:mx-6">
              <TabsTrigger value="details">
                {i18n.t("app:obligations.details")}
              </TabsTrigger>
              <TabsTrigger value="components">
                {i18n.t("app:obligations.components")}
              </TabsTrigger>
              <TabsTrigger value="activity">
                {i18n.t("app:obligations.activity")}
              </TabsTrigger>
            </TabsList>
            <TabsContent
              value="details"
              className="min-h-0 min-w-0 overflow-x-hidden overflow-y-auto px-4 pb-4 text-sm sm:px-6"
            >
              <div className="min-w-0 space-y-4">
                <ObligationPaymentSummary obligation={selected.data} />
                <ObligationPaymentExecution obligation={selected.data} />
                {selected.data.notes ? (
                  <div className="space-y-1">
                    <p className="text-muted-foreground font-medium">
                      {i18n.t("app:obligations.notes")}
                    </p>
                    <p className="whitespace-pre-wrap break-words">
                      {selected.data.notes}
                    </p>
                  </div>
                ) : null}
                <details className="min-w-0 rounded-lg border p-3">
                  <summary className="min-h-11 cursor-pointer content-center rounded-sm font-medium focus-visible:outline-2 focus-visible:outline-ring">
                    {i18n.t("app:obligations.data_origin")}
                  </summary>
                  <div className="my-3 flex flex-wrap items-center gap-2">
                    <span className="text-muted-foreground">
                      {i18n.t("app:obligations.effective_value_source")}
                    </span>
                    <Badge
                      variant="outline"
                      className={
                        sourceBadgeClasses[
                          selected.data.effective_value_source
                        ] ?? sourceBadgeClasses.unknown
                      }
                    >
                      {domainLabel(
                        "source",
                        selected.data.effective_value_source,
                      )}
                    </Badge>
                  </div>
                  <p className="mb-3 text-muted-foreground">
                    {i18n.t("app:obligations.data_origin_help")}
                  </p>
                  <div className="overflow-x-auto">
                    <table className="block w-full text-left text-sm md:table">
                      <thead className="hidden text-muted-foreground border-b text-xs uppercase md:table-header-group">
                        <tr>
                          <th className="pb-2 pr-4 font-medium">
                            {i18n.t("app:obligations.field")}
                          </th>
                          <th className="pb-2 pr-4 font-medium">
                            {i18n.t("app:obligations.value")}
                          </th>
                          <th className="pb-2 pr-4 font-medium">
                            {i18n.t("app:obligations.status")}
                          </th>
                          <th className="pb-2 font-medium">
                            {i18n.t("app:obligations.source_6da13a")}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="block space-y-3 md:table-row-group md:space-y-0">
                        <ObligationFieldDetails
                          label={i18n.t("app:obligations.current_amount")}
                          value={
                            selected.data.current_amount === null
                              ? i18n.t("app:obligations.unknown")
                              : formatAmount(
                                  String(selected.data.current_amount),
                                  selected.data.currency,
                                )
                          }
                          state={selected.data.amount_state}
                          source={selected.data.amount_source}
                        />
                        <ObligationFieldDetails
                          label={i18n.t("app:obligations.issue_date")}
                          value={
                            selected.data.issue_date
                              ? formatDate(selected.data.issue_date)
                              : i18n.t("app:obligations.unknown")
                          }
                          state={selected.data.issue_date_state}
                          source={selected.data.issue_date_source}
                        />
                        <ObligationFieldDetails
                          label={i18n.t("app:obligations.due_date")}
                          value={
                            selected.data.due_date
                              ? formatDate(selected.data.due_date)
                              : i18n.t("app:obligations.unknown")
                          }
                          state={selected.data.due_date_state}
                          source={selected.data.due_date_source}
                        />
                      </tbody>
                    </table>
                  </div>
                </details>
              </div>
            </TabsContent>
            <TabsContent
              value="components"
              className="min-h-0 min-w-0 overflow-x-hidden overflow-y-auto px-4 pb-4 text-sm sm:px-6"
            >
              <ObligationComponentsSection
                ledgerId={ledgerId}
                obligationKey={selected.data.key}
                currency={selected.data.currency}
                canManage={canEdit}
                onError={showErrorToast}
                onSuccess={showSuccessToast}
              />
            </TabsContent>
            <TabsContent
              value="activity"
              className="min-h-0 min-w-0 overflow-x-hidden overflow-y-auto px-4 pb-4 text-sm sm:px-6"
            >
              <ObligationActionHistory
                ledgerId={ledgerId}
                obligationKey={selected.data.key}
              />
            </TabsContent>
          </Tabs>
        ) : (
          <div className="px-4 py-4 text-sm sm:px-6">
            {selected.isError ? (
              <>
                <p role="alert">
                  {i18n.t("app:obligations.unable_to_load_obligation_details")}
                </p>
                <Button
                  className="mt-2 min-h-11"
                  variant="outline"
                  onClick={() => void selected.refetch()}
                >
                  {i18n.t("app:obligations.try_again")}
                </Button>
              </>
            ) : (
              <p>{i18n.t("app:obligations.loading_details")}</p>
            )}
          </div>
        )}
        {selected.data && canEdit ? (
          <DialogFooter
            tabIndex={0}
            className="max-h-[25dvh] shrink-0 flex-col overflow-y-auto border-t px-4 py-3 focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2 sm:px-6"
          >
            <div className="flex flex-wrap gap-2">
              {canMarkObligationReady(selected.data) ? (
                <Button
                  size="sm"
                  className="min-h-11"
                  disabled={actionPending}
                  onClick={() => void runAction(markReady, selected.data)}
                >
                  <CircleCheck />
                  {i18n.t("app:obligations.mark_as_ready")}
                </Button>
              ) : null}
              {canCancelObligation(selected.data) ? (
                <Button
                  variant="destructive"
                  size="sm"
                  className="min-h-11"
                  disabled={actionPending}
                  onClick={() => void runAction(cancel, selected.data)}
                >
                  <Ban />
                  {i18n.t("app:obligations.mark_as_cancelled")}
                </Button>
              ) : null}
              {canMarkObligationPaid(selected.data) ? (
                <Button
                  size="sm"
                  className="min-h-11"
                  disabled={actionPending}
                  onClick={() => setPaymentConfirmation(selected.data)}
                >
                  <CreditCard />
                  {i18n.t("app:obligations.mark_as_paid")}
                </Button>
              ) : null}
              {canScheduleTransfer(selected.data) ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="min-h-11"
                  disabled={actionPending}
                  onClick={() =>
                    void runAction(scheduleTransfer, selected.data)
                  }
                >
                  <CreditCard />
                  {i18n.t(
                    selected.data.payment_execution === "scheduled_transfer"
                      ? "app:obligations.undo_scheduled_transfer"
                      : "app:obligations.schedule_transfer",
                  )}
                </Button>
              ) : null}
              {canReopenObligation(selected.data) ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="min-h-11"
                  disabled={actionPending}
                  onClick={() => void runAction(reopen, selected.data)}
                >
                  <RotateCcw />
                  {i18n.t("app:obligations.reopen")}
                </Button>
              ) : null}
              {canEditObligation(selected.data) ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="min-h-11"
                  disabled={actionPending}
                  onClick={() => setEditingObligation(selected.data)}
                >
                  <Pencil />
                  {i18n.t("app:obligations.edit_530164")}
                </Button>
              ) : null}
            </div>
          </DialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
