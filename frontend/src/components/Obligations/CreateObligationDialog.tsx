import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Plus } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import {
  CategoriesService,
  type ObligationCreate,
  ObligationsService,
  type PaymentExecution,
} from "@/client"
import { Button } from "@/components/ui/button"
import { Dialog, DialogTrigger } from "@/components/ui/dialog"
import { FormDialog } from "@/components/ui/form-dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { LoadingButton } from "@/components/ui/loading-button"
import { useFormDialogDismissal } from "@/components/ui/use-form-dialog-dismissal"
import { i18n } from "@/i18n"
import { apiErrorPayload } from "@/i18n/apiErrors"
import { formatDate } from "@/i18n/format"
import { handleError } from "@/utils"
import { categoryQueryKeys } from "../Categories/categoryQueryKeys"
import { ObligationFieldError } from "./ObligationFieldError"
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
import { obligationValueErrors } from "./obligationValidation"

export function CreateObligationDialog({
  ledgerId,
  defaultPeriod,
  onSuccess,
  onError,
  onOpenExisting,
  firstPayment,
}: {
  ledgerId: string
  defaultPeriod: { year: number; month: number }
  onSuccess: (message: string) => void
  onError: (message: string) => void
  onOpenExisting: (key: string) => void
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
  const initialPeriod = monthInputValue(
    String(defaultPeriod.year),
    String(defaultPeriod.month),
  )
  const [periodInput, setPeriodInput] = useState(initialPeriod)
  const [paymentExecution, setPaymentExecution] = useState<
    PaymentExecution | null | undefined
  >(undefined)
  const [dataReady, setDataReady] = useState(false)
  const [currentAmount, setCurrentAmount] = useState("")
  const [amountBadInput, setAmountBadInput] = useState(false)
  const [issueDate, setIssueDate] = useState("")
  const [dueDate, setDueDate] = useState("")
  const [notes, setNotes] = useState("")
  const [conflictKey, setConflictKey] = useState<string | null>(null)
  useEffect(() => {
    if (!open) {
      return
    }
    setPeriodInput(initialPeriod)
  }, [initialPeriod, open])
  const submitLock = useRef(false)
  const queryClient = useQueryClient()
  const categories = useQuery({
    queryFn: () => CategoriesService.readCategories({ ledgerId }),
    queryKey: categoryQueryKeys.categories(ledgerId),
  })
  const manualCategories = categories.data?.data.filter(
    (category) => category.data_source_policy !== "automatic",
  )
  const selectedCategory = manualCategories?.find(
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
  const valueErrors = obligationValueErrors({
    currentAmount,
    amountBadInput,
    issueDate,
    dueDate,
    dueDateOutOfRange,
    dataReady,
  })
  const periodError = validPeriod
    ? undefined
    : i18n.t(
        periodInput
          ? "app:obligations.supported_billing_years"
          : "app:obligations.billing_period_required",
      )
  const categoryHelp = selectedCategory
    ? undefined
    : i18n.t(
        categories.isPending
          ? "app:obligations.loading_categories"
          : categories.isError
            ? "app:obligations.could_not_load_categories"
            : !manualCategories?.length
              ? "app:obligations.no_manual_categories"
              : "app:obligations.category_required_to_save",
      )
  const activeConflict =
    open && conflictKey === `${categoryCode}-${periodInput}`
      ? conflictKey
      : null
  const existing = useQuery({
    queryKey: obligationQueryKeys.detail(ledgerId, activeConflict),
    queryFn: () =>
      ObligationsService.readObligation({
        ledgerId,
        obligationKey: activeConflict!,
      }),
    enabled: activeConflict !== null,
    retry: false,
  })
  const invalid =
    !selectedCategory ||
    !validPeriod ||
    Object.values(valueErrors).some(Boolean)
  const defaultExecution = selectedCategory?.automatic_collection
    ? "automatic_collection"
    : null
  const effectiveExecution =
    paymentExecution === undefined ? defaultExecution : paymentExecution
  function resetDraft() {
    setCategoryCode(firstPayment?.categoryCode ?? "")
    setPeriodInput(initialPeriod)
    setPaymentExecution(undefined)
    setDataReady(false)
    setCurrentAmount("")
    setAmountBadInput(false)
    setIssueDate("")
    setDueDate("")
    setNotes("")
    setConflictKey(null)
  }

  const mutation = useMutation({
    mutationFn: (requestBody: ObligationCreate) =>
      ObligationsService.createObligation({ ledgerId, requestBody }),
    onError: (error, requestBody) => {
      if (apiErrorPayload(error)?.code === "obligation_conflict") {
        if (firstPayment) {
          void queryClient.invalidateQueries({
            queryKey: obligationQueryKeys.list(ledgerId),
          })
          firstPayment.onResolved(firstPayment.obligationKey)
        } else {
          const { year, month } = requestBody.period
          setConflictKey(
            `${requestBody.category_code}-${monthInputValue(String(year), String(month))}`,
          )
        }
        return
      }
      handleError.call(onError, error)
    },
    onSuccess: (obligation) => {
      setPaymentExecution(undefined)
      setConflictKey(null)
      onSuccess(i18n.t("app:obligations.obligation_created"))
      if (firstPayment) {
        queryClient.setQueryData(
          obligationQueryKeys.detail(ledgerId, obligation.key),
          obligation,
        )
        firstPayment.onResolved(obligation.key)
      } else {
        resetDraft()
        setDialogOpen(false)
      }
      void queryClient.invalidateQueries({
        queryKey: obligationQueryKeys.list(ledgerId),
      })
    },
  })
  const { requestClose, confirmation } = useFormDialogDismissal({
    dirty:
      categoryCode !== (firstPayment?.categoryCode ?? "") ||
      periodInput !== initialPeriod ||
      effectiveExecution !== defaultExecution ||
      dataReady ||
      currentAmount !== "" ||
      amountBadInput ||
      issueDate !== "" ||
      dueDate !== "" ||
      notes !== "",
    saving: mutation.isPending,
    close: () => {
      resetDraft()
      if (firstPayment) firstPayment.onClose()
      else setDialogOpen(false)
    },
  })

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? setDialogOpen(true) : requestClose())}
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
        feedback={
          activeConflict && (
            <div className="space-y-2 sm:basis-full">
              <p role="alert" className="text-sm text-destructive">
                {i18n.t("app:obligations.duplicate_category_period")}
              </p>
              {existing.isSuccess && existing.data.key === activeConflict && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setDialogOpen(false)
                    onOpenExisting(activeConflict)
                  }}
                >
                  {i18n.t("app:obligations.open_existing_obligation")}
                </Button>
              )}
            </div>
          )
        }
        action={
          <LoadingButton
            type="button"
            loading={mutation.isPending}
            disabled={invalid}
            onClick={() => {
              if (invalid || submitLock.current) return
              submitLock.current = true
              void mutation
                .mutateAsync({
                  category_code: categoryCode,
                  period: { year: periodYear, month: periodMonth },
                  data_ready: dataReady,
                  payment_execution: paymentExecution,
                  current_amount: currentAmount || undefined,
                  issue_date: issueDate || undefined,
                  due_date: dueDate || undefined,
                  notes: notes || undefined,
                })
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
            <Label htmlFor="obligation-category" required>
              {i18n.t("app:obligations.category")}
            </Label>
            <select
              id="obligation-category"
              aria-required="true"
              aria-describedby={
                categoryHelp ? "obligation-category-help" : undefined
              }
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
            {categoryHelp && (
              <p
                id="obligation-category-help"
                className="text-sm text-muted-foreground"
              >
                {categoryHelp}
              </p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="obligation-period" required>
              {i18n.t("app:obligations.billing_period")}
            </Label>
            <Input
              id="obligation-period"
              type="month"
              min={minBillingPeriod}
              max={maxBillingPeriod}
              aria-required="true"
              aria-invalid={!!periodError}
              aria-describedby={
                periodError
                  ? "obligation-period-error"
                  : "obligation-period-help"
              }
              value={periodInput}
              readOnly={firstPayment !== undefined}
              onChange={(event) => {
                setPeriodInput(event.target.value)
              }}
            />
            {periodError ? (
              <ObligationFieldError
                id="obligation-period-error"
                message={periodError}
              />
            ) : (
              <p
                id="obligation-period-help"
                className="text-sm text-muted-foreground"
              >
                {i18n.t("app:obligations.supported_billing_years")}
              </p>
            )}
          </div>
          <ObligationAmountField
            idPrefix="obligation"
            currency={selectedCategory?.currency}
            dataReady={dataReady}
            amountError={valueErrors.amountError}
            currentAmount={currentAmount}
            onAmountChange={(value, badInput) => {
              setCurrentAmount(value)
              setAmountBadInput(badInput)
            }}
          />
          <PaymentExecutionField
            value={effectiveExecution}
            onChange={setPaymentExecution}
            wrapLabel
            disabled={mutation.isPending}
          />
          <ObligationIssueDateField
            idPrefix="obligation"
            issueDate={issueDate}
            issueDateError={valueErrors.issueDateError}
            setIssueDate={setIssueDate}
            dueDate={dueDate}
          />
          <ObligationDueDateField
            idPrefix="obligation"
            dataReady={dataReady}
            issueDate={issueDate}
            dueDate={dueDate}
            dueDateError={valueErrors.dueDateError}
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
      {confirmation}
    </Dialog>
  )
}
