import { zodResolver } from "@hookform/resolvers/zod"
import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query"
import { Plus } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import {
  CategoriesService,
  type CategoryCreate,
  type CategoryPublic,
  LedgersService,
} from "@/client"
import { Button } from "@/components/ui/button"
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
import { type CategoryFormData, categorySchema } from "./categoryForms"
import { categoryQueryKeys } from "./categoryQueryKeys"

export function CreateCategoryDialog({
  ledgerId,
  groups,
  onCreated,
  triggerLabel,
  initialGroupId = "",
  open: controlledOpen,
  onOpenChange,
}: {
  ledgerId: string
  groups: { id: string; name: string; is_active: boolean }[]
  onCreated?: (category: CategoryPublic) => void
  triggerLabel?: string
  initialGroupId?: string
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  useTranslation()

  const { data: ledger } = useSuspenseQuery({
    queryKey: ["ledger", ledgerId],
    queryFn: () => LedgersService.readLedger({ ledgerId }),
  })
  const [localOpen, setLocalOpen] = useState(false)
  const open = controlledOpen ?? localOpen
  const setOpen = onOpenChange ?? setLocalOpen
  const [counterparty, setCounterparty] = useState<CounterpartySummary | null>(
    null,
  )
  const queryClient = useQueryClient()
  const { showSuccessToast, showErrorToast } = useCustomToast()
  const activeGroups = groups.filter((group) => group.is_active)
  const form = useForm<CategoryFormData>({
    resolver: zodResolver(categorySchema),
    defaultValues: {
      category_group_id: initialGroupId,
      name: "",
      description: "",
      code: "",
      data_source_policy: "hybrid",
      recurrence_interval: 1,
      recurrence_unit: "month",
      first_due_date: "",
      currency: ledger.default_currency,
      automatic_collection: false,
    },
  })
  useEffect(() => {
    if (!open)
      form.resetField("currency", { defaultValue: ledger.default_currency })
  }, [open, ledger.default_currency, form])
  useEffect(() => {
    const groupId = form.getValues("category_group_id")
    if (
      groupId &&
      !groups.some((group) => group.is_active && group.id === groupId)
    ) {
      form.resetField("category_group_id", { defaultValue: "" })
    }
  }, [form, groups])
  const mutation = useMutation({
    mutationFn: async (data: CategoryCreate) => {
      const created = await CategoriesService.createCategory({
        ledgerId,
        requestBody: data,
      })
      if (counterparty) {
        try {
          await assignCategoryCounterparty(
            ledgerId,
            created.id,
            counterparty.id,
          )
        } catch (error) {
          handleError.call(showErrorToast, error)
        }
      }
      return created
    },
    onSuccess: async (category) => {
      showSuccessToast(i18n.t("app:categories.category_created"))
      form.reset()
      setCounterparty(null)
      setOpen(false)
      await queryClient.invalidateQueries({
        queryKey: categoryQueryKeys.categories(ledgerId),
      })
      onCreated?.(category)
    },
    onError: handleError.bind(showErrorToast),
  })

  const { requestClose, confirmation } = useFormDialogDismissal({
    dirty: form.formState.isDirty || counterparty !== null,
    saving: mutation.isPending,
    close: () => {
      form.reset()
      setCounterparty(null)
      setOpen(false)
    },
  })

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? setOpen(true) : requestClose())}
    >
      <DialogTrigger asChild>
        <Button disabled={activeGroups.length === 0}>
          <Plus />
          {triggerLabel ?? i18n.t("app:categories.new_category")}
        </Button>
      </DialogTrigger>
      <Form {...form}>
        <FormDialog
          width="wide"
          title={i18n.t("app:categories.create_category")}
          description={i18n.t(
            "app:categories.add_a_category_to_an_active_group",
          )}
          onSubmit={form.handleSubmit((data) =>
            mutation.mutate({
              ...data,
              description: data.description || null,
              first_due_date: data.first_due_date || null,
            }),
          )}
          action={
            <LoadingButton type="submit" loading={mutation.isPending}>
              {i18n.t("app:categories.create_category")}
            </LoadingButton>
          }
        >
          <CategoryFormLayout
            behaviorDescription={i18n.t(
              "app:categories.choose_how_obligations_are_created_and_managed",
            )}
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
                      {activeGroups.map((group) => (
                        <SelectItem key={group.id} value={group.id}>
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
                    <Input
                      aria-required="true"
                      placeholder={i18n.t("app:categories.electricity")}
                      {...field}
                    />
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
            <FormField
              control={form.control}
              name="code"
              render={({ field }) => (
                <FormItem>
                  <FormLabel required>
                    {i18n.t("app:categories.code")}
                  </FormLabel>
                  <FormControl>
                    <Input
                      aria-required="true"
                      placeholder="ELEC"
                      maxLength={4}
                      {...field}
                      onChange={(event) =>
                        field.onChange(event.target.value.toUpperCase())
                      }
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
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
