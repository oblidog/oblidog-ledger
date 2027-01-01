import { useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { Button } from "./button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./dialog"

export function useFormDialogDismissal({
  dirty,
  saving,
  close,
}: {
  dirty: boolean
  saving: boolean
  close: () => void
}) {
  const { t } = useTranslation("app")
  const [confirming, setConfirming] = useState(false)
  const previousFocus = useRef<HTMLElement | null>(null)
  const requestClose = () => {
    if (saving) return
    if (!dirty) {
      close()
      return
    }
    previousFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    setConfirming(true)
  }

  return {
    requestClose,
    // Unmount the nested dialog immediately when declined. Its exiting
    // dismissable layer can otherwise consume a subsequent touch on the form.
    confirmation: confirming ? (
      <Dialog open onOpenChange={setConfirming}>
        <DialogContent
          showCloseButton={false}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            previousFocus.current?.focus()
            previousFocus.current = null
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("categories.discard_unsaved_changes")}</DialogTitle>
            <DialogDescription>{t("ui.discard_form_description")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setConfirming(false)}>
              {t("categories.keep_editing")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                previousFocus.current = null
                setConfirming(false)
                close()
              }}
            >
              {t("categories.discard_changes")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    ) : null,
  }
}
