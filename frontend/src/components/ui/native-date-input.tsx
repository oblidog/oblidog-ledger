import { type ComponentProps, useId, useState } from "react"
import { useTranslation } from "react-i18next"

import { formatDate } from "@/i18n/format"
import { cn } from "@/lib/utils"
import { Input } from "./input"

type Props = Omit<ComponentProps<typeof Input>, "type" | "value"> & {
  type: "date" | "month"
  value: string
}

export function NativeDateInput({
  type,
  value,
  className,
  "aria-describedby": describedBy,
  ...props
}: Props) {
  const { t } = useTranslation("app")
  const hintId = useId()
  const [hasNativePicker] = useState(() => {
    const input = document.createElement("input")
    input.type = type
    return input.type === type
  })

  let selection: string | undefined
  if (value) {
    try {
      selection =
        type === "month"
          ? formatDate(`${value}-01`, { month: "long", year: "numeric" })
          : formatDate(value, { dateStyle: "long" })
    } catch (error) {
      // Text fallback and partially edited native fields can contain invalid values.
      if (!(error instanceof RangeError)) throw error
    }
  }

  return (
    <>
      <Input
        {...props}
        type={type}
        value={value}
        className={cn(
          "[color-scheme:light] dark:[color-scheme:dark]",
          className,
        )}
        aria-describedby={describedBy ? `${describedBy} ${hintId}` : hintId}
      />
      <p className="text-xs text-muted-foreground" id={hintId}>
        {selection
          ? t("ui.date_input_selection", { selection })
          : hasNativePicker
            ? t("ui.date_input_native_hint")
            : t(type === "date" ? "ui.date_input_text_hint" : "ui.month_input_text_hint")}
      </p>
    </>
  )
}
