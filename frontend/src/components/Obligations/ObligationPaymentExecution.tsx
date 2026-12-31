import { useId } from "react"
import { useTranslation } from "react-i18next"
import type { ObligationPublic, PaymentExecution } from "@/client"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { i18n } from "@/i18n"
import { cn } from "@/lib/utils"

export function ObligationPaymentExecution({
  obligation,
}: {
  obligation: ObligationPublic
}) {
  return (
    <PaymentExecutionField
      value={obligation.payment_execution ?? null}
      readOnly
      showHelp={
        obligation.lifecycle !== "paid" && obligation.lifecycle !== "canceled"
      }
      onChange={() => {}}
    />
  )
}

export function PaymentExecutionField({
  value,
  onChange,
  readOnly = false,
  showHelp = true,
  disabled = false,
  wrapLabel = false,
}: {
  value: PaymentExecution | null
  onChange: (value: PaymentExecution | null) => void
  readOnly?: boolean
  showHelp?: boolean
  disabled?: boolean
  wrapLabel?: boolean
}) {
  useTranslation()
  const selected = value ?? "manual"
  const helpId = useId()
  const help =
    !showHelp || selected === "manual"
      ? undefined
      : i18n.t(`app:obligations.payment_execution_${selected}_help`)
  return (
    <div className="space-y-2">
      <Label htmlFor={readOnly ? undefined : "obligation-payment-execution"}>
        {i18n.t("app:obligations.payment_execution")}
      </Label>
      {readOnly ? (
        <p>{i18n.t(`app:obligations.payment_execution_${selected}`)}</p>
      ) : (
        <Select
          value={selected}
          disabled={disabled}
          onValueChange={(next) => {
            if (next === selected) return
            if (next === "manual") onChange(null)
            else if (
              next === "scheduled_transfer" ||
              next === "automatic_collection"
            )
              onChange(next)
          }}
        >
          <SelectTrigger
            id="obligation-payment-execution"
            aria-describedby={help ? helpId : undefined}
            className={cn(
              "min-h-11 w-full",
              wrapLabel &&
                "h-auto whitespace-normal text-left data-[size=default]:h-auto *:data-[slot=select-value]:line-clamp-none",
            )}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(
              ["manual", "scheduled_transfer", "automatic_collection"] as const
            ).map((option) => (
              <SelectItem key={option} value={option}>
                {i18n.t(`app:obligations.payment_execution_${option}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {help && (
        <p id={helpId} className="text-xs text-muted-foreground">
          {help}
        </p>
      )}
    </div>
  )
}
