import { zodResolver } from "@hookform/resolvers/zod"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { z } from "zod"
import {
  CategoriesService,
  type CategoryPublic,
  type CategoryUpdate,
} from "@/client"
import { Badge } from "@/components/ui/badge"
import { Dialog, DialogTrigger } from "@/components/ui/dialog"
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import { FormDialog } from "@/components/ui/form-dialog"
import { Input } from "@/components/ui/input"
import { LoadingButton } from "@/components/ui/loading-button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useFormDialogDismissal } from "@/components/ui/use-form-dialog-dismissal"
import {
  assignCategoryCounterparty,
  type CounterpartySummary,
} from "@/features/counterparties/api"
import { CategoryCounterpartyField } from "@/features/counterparties/CategoryCounterpartyField"
import useCustomToast from "@/hooks/useCustomToast"
import { i18n } from "@/i18n"
import { useLocalizedForm as useForm } from "@/i18n/useLocalizedForm"
import { handleError } from "@/utils"
import {
  AutomaticCollectionField,
  CurrencyField,
  obligationModeDescription,
  PaymentScheduleFields,
} from "./CategoryFormFields"
import { CategoryFormLayout } from "./CategoryFormLayout"
import {
  type CategoryUpdateFormData,
  categoryConfigurationSchema,
} from "./categoryForms"
import { categoryCounterparty } from "./categoryPresentation"
import { categoryQueryKeys } from "./categoryQueryKeys"

function categoryFormValues(category: CategoryPublic) {
  return {
    category_group_id: category.category_group_id,
    name: category.name,
    description: category.description ?? "",
    data_source_policy: category.data_source_policy,
    recurrence_interval: category.recurrence_interval ?? undefined,
    recurrence_unit: category.recurrence_unit ?? undefined,
    first_due_date: category.first_due_date ?? "",
    currency: category.currency,
    automatic_collection: category.automatic_collection,
  }
}

function categoryEditSnapshot(category: CategoryPublic) {
  return {
    fields: categoryFormValues(category),
    active: category.is_active,
    counterpartyId: categoryCounterparty(category)?.id ?? null,
  }
}

export function EditCategoryDialog({
  ledgerId,
  category,
  groups,
  trigger,
  open: controlledOpen,
  onOpenChange,
  onCloseAutoFocus,
}: {
  ledgerId: string
  category: CategoryPublic
  groups: { id: string; name: string; is_active: boolean }[]
  trigger?: ReactNode
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onCloseAutoFocus?: (event: Event) => void
}) {
  useTranslation()

  const [localOpen, setLocalOpen] = useState(false)
  const open = controlledOpen ?? localOpen
  const setOpen = onOpenChange ?? setLocalOpen
  const currentCounterparty = categoryCounterparty(category)
  const [counterparty, setCounterparty] = useState<CounterpartySummary | null>(
    currentCounterparty,
  )
  const queryClient = useQueryClient()
  const { showSuccessToast, showErrorToast } = useCustomToast()
  const form = useForm<CategoryUpdateFormData & { category_group_id: string }>({
    resolver: zodResolver(
      categoryConfigurationSchema.extend({
        category_group_id: z
          .string()
          .min(1, { error: () => i18n.t("app:categories.choose_a_group") }),
      }),
    ),
    defaultValues: categoryFormValues(category),
  })
  const baseline = useRef(categoryEditSnapshot(category))
  const [conflict, setConflict] = useState(false)
  const wasOpen = useRef(false)
  useEffect(() => {
    if (open && !wasOpen.current) {
      baseline.current = categoryEditSnapshot(category)
      form.reset(baseline.current.fields)
      setCounterparty(currentCounterparty)
      setConflict(false)
    }
    wasOpen.current = open
  }, [category, currentCounterparty, form, open])

  const mutation = useMutation({
    mutationFn: async (data: CategoryUpdate) => {
      const counterpartyId = counterparty?.id ?? null
      const counterpartyChanged =
        counterpartyId !== baseline.current.counterpartyId
      const { data: categories } = await CategoriesService.readCategories({
        ledgerId,
        includeArchived: true,
      })
      const latest = categories.find((item) => item.id === category.id)
      if (
        !latest ||
        JSON.stringify(categoryEditSnapshot(latest)) !==
          JSON.stringify(baseline.current)
      ) {
        setConflict(true)
        return
      }

      const updated = await CategoriesService.updateCategory({
        ledgerId,
        categoryId: category.id,
        requestBody: data,
      })
      // Keep retries valid if the category write succeeds but assignment fails.
      baseline.current = categoryEditSnapshot(updated)
      if (counterpartyChanged) {
        await assignCategoryCounterparty(ledgerId, category.id, counterpartyId)
      }
      return updated
    },
    onSuccess: (updated) => {
      if (!updated) return
      showSuccessToast(i18n.t("app:categories.category_updated"))
      setOpen(false)
    },
    onError: handleError.bind(showErrorToast),
    onSettled: () =>
      queryClient.invalidateQueries({
        queryKey: categoryQueryKeys.categories(ledgerId),
      }),
  })

  const { requestClose, confirmation } = useFormDialogDismissal({
    dirty:
      form.formState.isDirty ||
      (counterparty?.id ?? null) !== baseline.current.counterpartyId,
    saving: mutation.isPending,
    close: () => {
      setOpen(false)
    },
  })

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? setOpen(true) : requestClose())}
    >
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <Form {...form}>
        <FormDialog
          width="wide"
          onCloseAutoFocus={onCloseAutoFocus}
          title={i18n.t("app:categories.edit_category")}
          description={i18n.t(
            "app:categories.update_the_category_and_its_obligation_configuration",
          )}
          feedback={
            conflict && (
              <p
                role="alert"
                className="text-sm text-destructive sm:basis-full"
              >
                {i18n.t("app:categories.edit_conflict")}
              </p>
            )
          }
          onSubmit={form.handleSubmit((data) => {
            if (conflict || mutation.isPending) return
            mutation.mutate({
              category_group_id: data.category_group_id,
              name: data.name,
              description: data.description || null,
              data_source_policy: data.data_source_policy,
              recurrence_interval: data.recurrence_interval,
              recurrence_unit: data.recurrence_unit ?? null,
              first_due_date: data.first_due_date || null,
              currency: data.currency,
              automatic_collection: data.automatic_collection,
            })
          })}
          action={
            <LoadingButton
              type="submit"
              loading={mutation.isPending}
              disabled={conflict}
            >
              {i18n.t("app:categories.save_changes")}
            </LoadingButton>
          }
        >
          <CategoryFormLayout
            mode={
              <FormField
                control={form.control}
                name="data_source_policy"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel required>
                      {i18n.t("app:categories.category_mode")}
                    </FormLabel>
                    <Select
                      onValueChange={(value) => {
                        field.onChange(value)
                        if (
                          value !== "manual" &&
                          (!form.getValues("recurrence_interval") ||
                            !form.getValues("recurrence_unit"))
                        ) {
                          form.setValue("recurrence_interval", 1, {
                            shouldDirty: true,
                          })
                          form.setValue("recurrence_unit", "month", {
                            shouldDirty: true,
                          })
                        }
                      }}
                      value={field.value}
                    >
                      <FormControl>
                        <SelectTrigger aria-required="true" className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="manual">
                          {i18n.t("app:categories.manual")}
                        </SelectItem>
                        <SelectItem value="automatic">
                          {i18n.t("app:categories.automatic")}
                        </SelectItem>
                        <SelectItem value="hybrid">
                          {i18n.t("app:categories.hybrid")}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    <FormDescription>
                      {obligationModeDescription(field.value)}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            }
            currency={<CurrencyField control={form.control} />}
            automaticCollection={
              <AutomaticCollectionField control={form.control} />
            }
            schedule={
              form.watch("data_source_policy") !== "manual" && (
                <PaymentScheduleFields
                  ledgerId={ledgerId}
                  control={form.control}
                  onPresetChange={(preset) => {
                    if (preset === "monthly") {
                      form.setValue("recurrence_interval", 1, {
                        shouldDirty: true,
                      })
                      form.setValue("recurrence_unit", "month", {
                        shouldDirty: true,
                      })
                    } else if (preset === "every-two-months") {
                      form.setValue("recurrence_interval", 2, {
                        shouldDirty: true,
                      })
                      form.setValue("recurrence_unit", "month", {
                        shouldDirty: true,
                      })
                    } else if (preset === "yearly") {
                      form.setValue("recurrence_interval", 1, {
                        shouldDirty: true,
                      })
                      form.setValue("recurrence_unit", "year", {
                        shouldDirty: true,
                      })
                    } else {
                      form.setValue("recurrence_interval", 3, {
                        shouldDirty: true,
                      })
                      form.setValue("recurrence_unit", "month", {
                        shouldDirty: true,
                      })
                    }
                  }}
                />
              )
            }
          >
            <FormField
              control={form.control}
              name="category_group_id"
              render={({ field }) => (
                <FormItem>
                  <FormLabel required>
                    {i18n.t("app:categories.group")}
                  </FormLabel>
                  <Select onValueChange={field.onChange} value={field.value}>
                    <FormControl>
                      <SelectTrigger
                        ref={field.ref}
                        aria-required="true"
                        className="w-full"
                      >
                        <SelectValue
                          placeholder={i18n.t("app:categories.choose_a_group")}
                        />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {groups
                        .filter(
                          (group) =>
                            group.is_active ||
                            group.id === category.category_group_id,
                        )
                        .map((group) => (
                          <SelectItem
                            key={group.id}
                            value={group.id}
                            disabled={!group.is_active}
                          >
                            {group.name}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel required>
                    {i18n.t("app:categories.name")}
                  </FormLabel>
                  <FormControl>
                    <Input aria-required="true" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{i18n.t("app:categories.description")}</FormLabel>
                  <FormControl>
                    <Input
                      placeholder={i18n.t(
                        "app:categories.optional_description",
                      )}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="space-y-2">
              <p className="text-sm font-medium">
                {i18n.t("app:categories.code")}
              </p>
              <Badge variant="secondary">{category.code}</Badge>
            </div>
            <CategoryCounterpartyField
              value={counterparty}
              disabled={mutation.isPending}
              onChange={setCounterparty}
            />
          </CategoryFormLayout>
        </FormDialog>
      </Form>
      {confirmation}
    </Dialog>
  )
}
