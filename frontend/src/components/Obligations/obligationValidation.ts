import { i18n } from "@/i18n"

export function obligationValueErrors({
  currentAmount,
  amountBadInput,
  issueDate,
  dueDate,
  dueDateOutOfRange,
  dataReady = false,
}: {
  currentAmount: string
  amountBadInput: boolean
  issueDate: string
  dueDate: string
  dueDateOutOfRange: boolean
  dataReady?: boolean
}) {
  const amount = Number(currentAmount)
  const amountError = amountBadInput
    ? i18n.t("app:obligations.amount_must_be_a_number")
    : currentAmount && (!Number.isFinite(amount) || amount < 0)
      ? i18n.t("app:obligations.amount_must_be_nonnegative")
      : dataReady && !currentAmount
        ? i18n.t("app:obligations.amount_required")
        : undefined
  const dueDateError = dueDateOutOfRange
    ? i18n.t("app:obligations.due_date_outside_period")
    : dataReady && !dueDate
      ? i18n.t("app:obligations.due_date_required")
      : undefined
  const issueDateError =
    issueDate && dueDate && issueDate > dueDate
      ? i18n.t("app:obligations.issue_date_after_due_date")
      : undefined

  return { amountError, issueDateError, dueDateError }
}
