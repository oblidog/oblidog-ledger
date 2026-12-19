import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Plus } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import {
  CategoriesService,
  ObligationsService,
  type PaymentExecution,
} from "@/client"
import { Button } from "@/components/ui/button"
import { Dialog, DialogTrigger } from "@/components/ui/dialog"
import { FormDialog } from "@/components/ui/form-dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { LoadingButton } from "@/components/ui/loading-button"
import { i18n } from "@/i18n"
import { apiErrorPayload } from "@/i18n/apiErrors"
import { formatDate } from "@/i18n/format"
import { handleError } from "@/utils"
import { categoryQueryKeys } from "../Categories/categoryQueryKeys"
import { PaymentExecutionField } from "./ObligationPaymentExecution"
import {
  ObligationAmountField,
  ObligationDueDateField,
  ObligationIssueDateField,
  ObligationNotesField,
} from "./ObligationValueFields"
import {
  dueDateRange,
  isValidPeriod,
  maxBillingPeriod,
  minBillingPeriod,
  monthInputValue,
} from "./obligationLogic"
import { obligationQueryKeys } from "./obligationQueries"

export function CreateObligationDialog({
  ledgerId,
  defaultPeriod,
  onSuccess,
  onError,
  firstPayment,
}: {
  ledgerId: string
  defaultPeriod: { year: number; month: number }
  onSuccess: (message: string) => void
  onError: (message: string) => void
  firstPayment?: {
    categoryCode: string
    obligationKey: string
    onClose: () => void
    onResolved: (key: string) => void
  }
}) {
  useTranslation()

  const [dialogOpen, setDialogOpen] = useState(false)
  const open = firstPayment !== undefined || dialogOpen
  const [categoryCode, setCategoryCode] = useState(
    firstPayment?.categoryCode ?? "",
  )
  const [periodInput, setPeriodInput] = useState(
    monthInputValue(String(defaultPeriod.year), String(defaultPeriod.month)),
  )
  const [paymentExecution, setPaymentExecution] = useState<
    PaymentExecution | null | undefined
  >(undefined)
  const [dataReady, setDataReady] = useState(false)
  const [currentAmount, setCurrentAmount] = useState("")
  const [issueDate, setIssueDate] = useState("")
  const [dueDate, setDueDate] = useState("")
  const [notes, setNotes] = useState("")
  useEffect(() => {
    if (!open) {
      return
    }
    setPeriodInput(
      monthInputValue(String(defaultPeriod.year), String(defaultPeriod.month)),
    )
  }, [defaultPeriod.month, defaultPeriod.year, open])
  const submitLock = useRef(false)
  const queryClient = useQueryClient()
  const categories = useQuery({
    queryFn: () => CategoriesService.readCategories({ ledgerId }),
    queryKey: categoryQueryKeys.categories(ledgerId),
  })
  const manualCategories = categories.data?.data.filter(
    (category) => category.data_source_policy !== "automatic",
  )
  const selectedCategory = categories.data?.data.find(
    (category) => category.code === categoryCode,
  )
  const [year, month] = periodInput.split("-")
  const periodYear = Number(year)
  const periodMonth = Number(month)
  const validPeriod = isValidPeriod(periodYear, periodMonth)
  const dueDateLimits = dueDateRange(
    validPeriod ? periodYear : defaultPeriod.year,
    Number.isInteger(periodMonth) && periodMonth >= 1 && periodMonth <= 12
      ? periodMonth
      : defaultPeriod.month,
  )
  const dueDateOutOfRange =
    dueDate !== "" &&
    (dueDate < dueDateLimits.min || dueDate > dueDateLimits.max)
  const issueDateAfterDueDate =
    issueDate !== "" && dueDate !== "" && issueDate > dueDate
  const mutation = useMutation({
    mutationFn: () =>
      ObligationsService.createObligation({
        ledgerId,
        requestBody: {
          category_code: categoryCode,
          period: { year: Number(year), month: Number(month) },
          data_ready: dataReady,
          payment_execution: paymentExecution,
          current_amount: currentAmount || undefined,
          issue_date: issueDate || undefined,
          due_date: dueDate || undefined,
          notes: notes || undefined,
        },
      }),
    onError: (error) => {
      if (
        firstPayment &&
        apiErrorPayload(error)?.code === "obligation_conflict"
      ) {
        void queryClient.invalidateQueries({
          queryKey: obligationQueryKeys.list(ledgerId),
        })
        firstPayment.onResolved(firstPayment.obligationKey)
        return
      }
      handleError.call(onError, error)
    },
    onSuccess: (obligation) => {
      setPaymentExecution(undefined)
      onSuccess(i18n.t("app:obligations.obligation_created"))
      if (firstPayment) {
        queryClient.setQueryData(
          obligationQueryKeys.detail(ledgerId, obligation.key),
          obligation,
        )
        firstPayment.onResolved(obligation.key)
      } else {
        setCategoryCode("")
        setDataReady(false)
        setCurrentAmount("")
        setIssueDate("")
        setDueDate("")
        setNotes("")
        setDialogOpen(false)
      }
      void queryClient.invalidateQueries({
        queryKey: obligationQueryKeys.list(ledgerId),
      })
    },
  })
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (firstPayment) {
          if (!next && !mutation.isPending) firstPayment.onClose()
        } else {
          setDialogOpen(next)
        }
      }}
    >
      {!firstPayment && (
        <DialogTrigger asChild>
          <Button>
            <Plus />
            {i18n.t("app:obligations.new_obligation")}
          </Button>
        </DialogTrigger>
      )}
      <FormDialog
        width="medium"
        title={i18n.t("app:obligations.create_manual_obligation")}
        description={i18n.t(
          "app:obligations.choose_a_category_and_billing_period",
        )}
        action={
          <LoadingButton
            type="button"
            loading={mutation.isPending}
            disabled={
              !selectedCategory ||
              !validPeriod ||
              dueDateOutOfRange ||
              issueDateAfterDueDate ||
              (dataReady && (!currentAmount || !dueDate))
            }
            onClick={() => {
              if (!validPeriod || submitLock.current) return
              submitLock.current = true
              void mutation
                .mutateAsync()
                .catch(() => {})
                .finally(() => {
                  submitLock.current = false
                })
            }}
          >
            {i18n.t(
              dataReady
                ? "app:obligations.create_ready_obligation"
                : "app:obligations.save_for_completion",
            )}
          </LoadingButton>
        }
      >
        <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="obligation-category">
              {i18n.t("app:obligations.category")}
            </Label>
            <select
              id="obligation-category"
              className="border-input bg-background text-foreground h-9 w-full rounded-md border px-3 text-sm"
              value={categoryCode}
              disabled={firstPayment !== undefined}
              onChange={(event) => {
                setCategoryCode(event.target.value)
                setPaymentExecution(undefined)
              }}
            >
              <option value="" className="bg-background text-foreground">
                {i18n.t("app:obligations.choose_a_category")}
              </option>
              {manualCategories?.map((category) => (
                <option
                  key={category.id}
                  value={category.code}
                  className="bg-background text-foreground"
                >
                  {category.name} ({category.code} · {category.currency})
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="obligation-period">
              {i18n.t("app:obligations.billing_period")}
            </Label>
            <Input
              id="obligation-period"
              type="month"
              min={minBillingPeriod}
              max={maxBillingPeriod}
              aria-invalid={periodInput !== "" && !validPeriod}
              aria-describedby="obligation-period-help"
              value={periodInput}
              readOnly={firstPayment !== undefined}
              onChange={(event) => {
                setPeriodInput(event.target.value)
              }}
            />
            <p
              id="obligation-period-help"
              className="text-sm text-muted-foreground"
            >
              {i18n.t("app:obligations.supported_billing_years")}
            </p>
          </div>
          <ObligationAmountField
            idPrefix="obligation"
            currency={selectedCategory?.currency}
            dataReady={dataReady}
            currentAmount={currentAmount}
            setCurrentAmount={setCurrentAmount}
          />
          <PaymentExecutionField
            value={
              paymentExecution === undefined
                ? selectedCategory?.automatic_collection
                  ? "automatic_collection"
                  : null
                : paymentExecution
            }
            onChange={setPaymentExecution}
            wrapLabel
            disabled={mutation.isPending}
          />
          <ObligationIssueDateField
            idPrefix="obligation"
            issueDate={issueDate}
            setIssueDate={setIssueDate}
            dueDate={dueDate}
          />
          <ObligationDueDateField
            idPrefix="obligation"
            dataReady={dataReady}
            issueDate={issueDate}
            dueDate={dueDate}
            setDueDate={setDueDate}
            dueDateLimits={dueDateLimits}
            describedBy="obligation-due-date-range"
          />
          <p
            id="obligation-due-date-range"
            className="text-xs text-muted-foreground sm:col-span-2 -mt-2"
          >
            {i18n.t("app:obligations.between")}{" "}
            <span className="whitespace-nowrap">
              {formatDate(dueDateLimits.min)}
            </span>{" "}
            {i18n.t("app:obligations.and")}{" "}
            <span className="whitespace-nowrap">
              {formatDate(dueDateLimits.max)}
            </span>
          </p>
          <details className="sm:col-span-2">
            <summary className="w-fit cursor-pointer rounded-sm py-1 text-sm font-medium">
              {i18n.t("app:obligations.optional_notes")}
            </summary>
            <div className="mt-2">
              <ObligationNotesField
                idPrefix="obligation"
                notes={notes}
                setNotes={setNotes}
                hideLabel
              />
            </div>
          </details>
          <fieldset
            className="min-w-0 space-y-2 rounded-md border p-3 sm:col-span-2"
            aria-describedby="obligation-status-help"
          >
            <legend className="px-1 text-sm font-medium">
              {i18n.t("app:obligations.creation_status")}
            </legend>
            <div className="grid gap-1 sm:grid-cols-2">
              <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="obligation-readiness"
                  checked={!dataReady}
                  onChange={() => setDataReady(false)}
                  className="size-4 shrink-0 accent-primary"
                />
                {i18n.t("app:obligations.complete_later")}
              </label>
              <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="obligation-readiness"
                  checked={dataReady}
                  onChange={() => setDataReady(true)}
                  className="size-4 shrink-0 accent-primary"
                />
                {i18n.t("domain:lifecycle.ready")}
              </label>
            </div>
            <p
              id="obligation-status-help"
              className="text-sm text-muted-foreground"
            >
              {i18n.t(
                dataReady
                  ? "app:obligations.ready_requires_amount_and_due_date"
                  : "app:obligations.complete_later_help",
              )}
            </p>
          </fieldset>
        </div>
      </FormDialog>
    </Dialog>
  )
}
