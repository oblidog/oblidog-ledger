import { useTranslation } from "react-i18next"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeDateInput } from "@/components/ui/native-date-input"
import { i18n } from "@/i18n"
import { formatDate } from "@/i18n/format"
import { ObligationFieldError } from "./ObligationFieldError"

type ValueFieldsProps = {
  idPrefix: string
  currency?: string | null
  dataReady?: boolean
  currentAmount: string
  onAmountChange: (value: string, badInput: boolean) => void
  issueDate: string
  setIssueDate: (value: string) => void
  dueDate: string
  setDueDate: (value: string) => void
  dueDateLimits: { min: string; max: string }
  amountError?: string
  issueDateError?: string
  dueDateError?: string
  notes: string
  setNotes: (value: string) => void
}

export function ObligationAmountField({
  idPrefix,
  currency,
  dataReady = false,
  currentAmount,
  onAmountChange,
  amountError,
}: Pick<
  ValueFieldsProps,
  | "idPrefix"
  | "currency"
  | "dataReady"
  | "currentAmount"
  | "onAmountChange"
  | "amountError"
>) {
  useTranslation()
  return (
    <div className="space-y-2">
      <Label htmlFor={`${idPrefix}-current-amount`} required={dataReady}>
        {i18n.t("app:obligations.current_amount")}
      </Label>
      <div className="relative">
        <Input
          id={`${idPrefix}-current-amount`}
          type="number"
          aria-invalid={!!amountError}
          aria-describedby={
            amountError ? `${idPrefix}-current-amount-error` : undefined
          }
          aria-required={dataReady || undefined}
          min="0"
          step="0.01"
          inputMode="decimal"
          className="pr-14 text-right tabular-nums"
          value={currentAmount}
          onInput={({ currentTarget }) =>
            onAmountChange(currentTarget.value, currentTarget.validity.badInput)
          }
        />
        <span className="text-muted-foreground pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm font-medium">
          {currency ?? "—"}
        </span>
      </div>
      <ObligationFieldError
        id={`${idPrefix}-current-amount-error`}
        message={amountError}
      />
    </div>
  )
}

export function ObligationIssueDateField({
  idPrefix,
  issueDate,
  setIssueDate,
  dueDate,
  issueDateError,
}: Pick<
  ValueFieldsProps,
  "idPrefix" | "issueDate" | "setIssueDate" | "dueDate" | "issueDateError"
>) {
  useTranslation()
  return (
    <div className="space-y-2">
      <Label htmlFor={`${idPrefix}-issue-date`}>
        {i18n.t("app:obligations.issue_date")}
      </Label>
      <NativeDateInput
        id={`${idPrefix}-issue-date`}
        type="date"
        aria-invalid={!!issueDateError}
        aria-describedby={
          issueDateError ? `${idPrefix}-issue-date-error` : undefined
        }
        max={dueDate || undefined}
        value={issueDate}
        onChange={(event) => setIssueDate(event.target.value)}
      />
      <ObligationFieldError
        id={`${idPrefix}-issue-date-error`}
        message={issueDateError}
      />
    </div>
  )
}

export function ObligationDueDateField({
  idPrefix,
  dataReady = false,
  issueDate,
  dueDate,
  setDueDate,
  dueDateLimits,
  dueDateError,
}: Pick<
  ValueFieldsProps,
  | "idPrefix"
  | "dataReady"
  | "issueDate"
  | "dueDate"
  | "setDueDate"
  | "dueDateLimits"
  | "dueDateError"
>) {
  useTranslation()
  return (
    <div className="space-y-2">
      <Label htmlFor={`${idPrefix}-due-date`} required={dataReady}>
        {i18n.t("app:obligations.due_date")}
      </Label>
      <NativeDateInput
        id={`${idPrefix}-due-date`}
        type="date"
        aria-invalid={!!dueDateError}
        aria-describedby={
          [
            `${idPrefix}-due-date-range`,
            dueDateError ? `${idPrefix}-due-date-error` : undefined,
          ]
            .filter(Boolean)
            .join(" ") || undefined
        }
        aria-required={dataReady || undefined}
        min={
          issueDate && issueDate > dueDateLimits.min
            ? issueDate
            : dueDateLimits.min
        }
        max={dueDateLimits.max}
        value={dueDate}
        onChange={(event) => setDueDate(event.target.value)}
      />
      <p
        id={`${idPrefix}-due-date-range`}
        className="text-xs text-muted-foreground"
      >
        {i18n.t("app:obligations.due_date_range", {
          min: formatDate(dueDateLimits.min, { dateStyle: "long" }),
          max: formatDate(dueDateLimits.max, { dateStyle: "long" }),
        })}
      </p>
      <ObligationFieldError
        id={`${idPrefix}-due-date-error`}
        message={dueDateError}
      />
    </div>
  )
}

export function ObligationNotesField({
  idPrefix,
  notes,
  setNotes,
  hideLabel,
}: Pick<ValueFieldsProps, "idPrefix" | "notes" | "setNotes"> & {
  hideLabel?: boolean
}) {
  useTranslation()
  return (
    <div className="space-y-2">
      <Label
        className={hideLabel ? "sr-only" : undefined}
        htmlFor={`${idPrefix}-notes`}
      >
        {i18n.t("app:obligations.notes")}
      </Label>
      <textarea
        id={`${idPrefix}-notes`}
        className="border-input placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:ring-destructive/20 dark:bg-input/30 flex min-h-24 w-full rounded-md border bg-transparent px-3 py-2 text-sm shadow-xs outline-none focus-visible:ring-[3px]"
        value={notes}
        onChange={(event) => setNotes(event.target.value)}
      />
    </div>
  )
}

export function ObligationValueFields(props: ValueFieldsProps) {
  useTranslation()
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3">
        <ObligationAmountField {...props} />
        <ObligationIssueDateField {...props} />
        <ObligationDueDateField {...props} />
      </div>
      <ObligationNotesField {...props} />
    </>
  )
}
