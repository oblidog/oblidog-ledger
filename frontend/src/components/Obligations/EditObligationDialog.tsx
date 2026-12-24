import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import {
  type ObligationPublic,
  ObligationsService,
  type PaymentExecution,
} from "@/client"
import { Dialog } from "@/components/ui/dialog"
import { FormDialog } from "@/components/ui/form-dialog"
import { LoadingButton } from "@/components/ui/loading-button"
import { useFormDialogDismissal } from "@/components/ui/use-form-dialog-dismissal"
import { i18n } from "@/i18n"
import { handleError } from "@/utils"
import { PaymentExecutionField } from "./ObligationPaymentExecution"
import {
  ObligationAmountField,
  ObligationDueDateField,
  ObligationDueDateRange,
  ObligationIssueDateField,
  ObligationNotesField,
} from "./ObligationValueFields"
import { dueDateRange } from "./obligationLogic"
import { obligationQueryKeys } from "./obligationQueries"
import { obligationValueErrors } from "./obligationValidation"

export function EditObligationDialog({
  ledgerId,
  obligation,
  open,
  onSuccess,
  onError,
  onOpenChange,
}: {
  ledgerId: string
  obligation: ObligationPublic
  open: boolean
  onSuccess: (message: string) => void
  onError: (message: string) => void
  onOpenChange: (open: boolean) => void
}) {
  useTranslation()

  const [currentAmount, setCurrentAmount] = useState("")
  const [amountBadInput, setAmountBadInput] = useState(false)
  const [issueDate, setIssueDate] = useState("")
  const [dueDate, setDueDate] = useState("")
  const [paymentExecution, setPaymentExecution] =
    useState<PaymentExecution | null>(obligation.payment_execution ?? null)
  const originalPaymentExecution = obligation.payment_execution ?? null
  const [notes, setNotes] = useState("")
  const submitLock = useRef(false)
  const queryClient = useQueryClient()
  const dueDateLimits = dueDateRange(
    obligation.period.year,
    obligation.period.month,
  )
  const originalCurrentAmount = obligation.current_amount?.toString() ?? ""
  const originalIssueDate = obligation.issue_date ?? ""
  const originalDueDate = obligation.due_date ?? ""
  const originalNotes = obligation.notes ?? ""

  useEffect(() => {
    if (!open) {
      return
    }
    setCurrentAmount(originalCurrentAmount)
    setAmountBadInput(false)
    setIssueDate(originalIssueDate)
    setDueDate(originalDueDate)
    setNotes(originalNotes)
    setPaymentExecution(originalPaymentExecution)
  }, [
    open,
    originalCurrentAmount,
    originalDueDate,
    originalIssueDate,
    originalNotes,
    originalPaymentExecution,
  ])

  const dueDateOutOfRange =
    dueDate !== originalDueDate &&
    dueDate !== "" &&
    (dueDate < dueDateLimits.min || dueDate > dueDateLimits.max)
  const valueErrors = obligationValueErrors({
    currentAmount,
    amountBadInput,
    issueDate,
    dueDate,
    dueDateOutOfRange,
  })
  const invalid = Object.values(valueErrors).some(Boolean)
  const hasChanges =
    currentAmount !== originalCurrentAmount ||
    issueDate !== originalIssueDate ||
    dueDate !== originalDueDate ||
    notes !== originalNotes ||
    paymentExecution !== originalPaymentExecution
  const mutation = useMutation({
    mutationFn: () => {
      const requestBody: {
        current_amount?: string | null
        issue_date?: string | null
        due_date?: string | null
        notes?: string | null
        payment_execution?: PaymentExecution | null
      } = {}
      if (currentAmount !== originalCurrentAmount) {
        requestBody.current_amount = currentAmount || null
      }
      if (issueDate !== originalIssueDate) {
        requestBody.issue_date = issueDate || null
      }
      if (dueDate !== originalDueDate) {
        requestBody.due_date = dueDate || null
      }
      if (notes !== originalNotes) {
        requestBody.notes = notes || null
      }
      if (paymentExecution !== originalPaymentExecution)
        requestBody.payment_execution = paymentExecution
      return ObligationsService.updateObligation({
        ledgerId,
        obligationKey: obligation.key,
        requestBody,
      })
    },
    onError: handleError.bind(onError),
    onSuccess: () => {
      onSuccess(i18n.t("app:obligations.obligation_updated"))
      onOpenChange(false)
      void queryClient.invalidateQueries({
        queryKey: ["analytics", "attention", ledgerId],
      })
      void queryClient.invalidateQueries({
        queryKey: obligationQueryKeys.actions(ledgerId, obligation.key),
      })
      void queryClient.invalidateQueries({
        queryKey: obligationQueryKeys.detail(ledgerId, obligation.key),
      })
      void queryClient.invalidateQueries({
        queryKey: obligationQueryKeys.list(ledgerId),
      })
    },
  })

  const { requestClose, confirmation } = useFormDialogDismissal({
    dirty: hasChanges || amountBadInput,
    saving: mutation.isPending,
    close: () => onOpenChange(false),
  })

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(true) : requestClose())}
    >
      <FormDialog
        width="medium"
        title={i18n.t("app:obligations.edit_obligation")}
        description={i18n.t(
          "app:obligations.update_manually_entered_values_and_notes",
        )}
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          // The existing value may be outside the current input range.
          // Validate the changes before sending only the edited fields.
          if (!hasChanges || invalid || submitLock.current) return
          submitLock.current = true
          void mutation
            .mutateAsync()
            .catch(() => {})
            .finally(() => {
              submitLock.current = false
            })
        }}
        action={
          <LoadingButton
            type="submit"
            loading={mutation.isPending}
            disabled={!hasChanges || invalid}
          >
            {i18n.t("app:obligations.save_changes")}
          </LoadingButton>
        }
      >
        <fieldset className="min-w-0 space-y-4" disabled={mutation.isPending}>
          <div className="grid gap-3 sm:grid-cols-2">
            <ObligationAmountField
              idPrefix="edit-obligation"
              currency={obligation.currency}
              currentAmount={currentAmount}
              amountError={valueErrors.amountError}
              onAmountChange={(value, badInput) => {
                setCurrentAmount(value)
                setAmountBadInput(badInput)
              }}
            />
            <PaymentExecutionField
              value={paymentExecution}
              onChange={setPaymentExecution}
              disabled={mutation.isPending}
              wrapLabel
            />
            <ObligationIssueDateField
              idPrefix="edit-obligation"
              issueDate={issueDate}
              setIssueDate={setIssueDate}
              dueDate={dueDate}
              issueDateError={valueErrors.issueDateError}
            />
            <ObligationDueDateField
              idPrefix="edit-obligation"
              issueDate={issueDate}
              dueDate={dueDate}
              setDueDate={setDueDate}
              dueDateLimits={dueDateLimits}
              dueDateError={valueErrors.dueDateError}
              showRange={false}
            />
            <div className="sm:col-span-2">
              <ObligationDueDateRange
                idPrefix="edit-obligation"
                dueDateLimits={dueDateLimits}
              />
            </div>
          </div>
          <ObligationNotesField
            idPrefix="edit-obligation"
            notes={notes}
            setNotes={setNotes}
          />
          {!hasChanges && (
            <p className="text-sm text-muted-foreground">
              {i18n.t("app:obligations.change_a_field_to_save")}
            </p>
          )}
        </fieldset>
      </FormDialog>
      {confirmation}
    </Dialog>
  )
}
