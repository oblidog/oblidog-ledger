import type { ComponentProps, ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Button } from "@/components/ui/button"
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { cn } from "@/lib/utils"

const widths = {
  compact: "sm:max-w-lg",
  medium: "sm:max-w-3xl",
  wide: "sm:max-w-4xl",
}

type FormDialogProps = Pick<
  ComponentProps<typeof DialogContent>,
  "onCloseAutoFocus"
> & {
  title: string
  description: string
  width?: keyof typeof widths
  onSubmit?: ComponentProps<"form">["onSubmit"]
  noValidate?: boolean
  feedback?: ReactNode
  action: ReactNode
  children: ReactNode
}

export function FormDialog({
  title,
  description,
  width = "compact",
  onCloseAutoFocus,
  onSubmit,
  noValidate,
  feedback,
  action,
  children,
}: FormDialogProps) {
  const { t } = useTranslation("common")
  const containerClassName = "flex min-h-0 flex-col"
  const fieldsAndActions = (
    <>
      <div
        data-slot="form-dialog-body"
        className="min-h-0 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 [&_[data-slot=counterparty-search-results]]:static"
      >
        {children}
      </div>
      <DialogFooter className="shrink-0 flex-col border-t px-4 py-3 sm:flex-wrap sm:px-6 [&>button]:min-h-11 [&>button]:min-w-0 [&>button]:whitespace-normal sm:[&>button]:min-h-9">
        {feedback}
        <DialogClose asChild>
          <Button type="button" variant="outline">
            {t("actions.cancel")}
          </Button>
        </DialogClose>
        {action}
      </DialogFooter>
    </>
  )

  return (
    <DialogContent
      className={cn(
        "flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 [&>[data-slot=dialog-close]]:top-2 [&>[data-slot=dialog-close]]:right-2 [&>[data-slot=dialog-close]]:grid [&>[data-slot=dialog-close]]:size-11 [&>[data-slot=dialog-close]]:place-items-center sm:[&>[data-slot=dialog-close]]:size-8",
        widths[width],
      )}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      <DialogHeader className="shrink-0 border-b px-4 py-4 pr-14 text-left sm:px-6 sm:pr-14">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      {onSubmit ? (
        <form
          className={containerClassName}
          onSubmit={onSubmit}
          noValidate={noValidate}
        >
          {fieldsAndActions}
        </form>
      ) : (
        <div className={containerClassName}>{fieldsAndActions}</div>
      )}
    </DialogContent>
  )
}
