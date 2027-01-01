import { Link } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import type {
  CategoryDataSchemaProposalApprove,
  CategoryDataSchemaPublic,
} from "@/client"
import { LoadingButton } from "@/components/ui/loading-button"
import { useCategorySchemaProposal } from "@/hooks/useCategorySchemaProposal"

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function schemaEntries(schema: Record<string, unknown>) {
  const entries = new Map<string, unknown>()
  for (const [key, value] of Object.entries(schema)) {
    if (key === "properties" && isObject(value) && Object.keys(value).length) {
      for (const [property, definition] of Object.entries(value)) {
        entries.set(`properties[${JSON.stringify(property)}]`, definition)
      }
    } else {
      entries.set(JSON.stringify(key), value)
    }
  }
  return entries
}

function formatSchemaValue(value: unknown) {
  return JSON.stringify(
    value,
    (_key, item: unknown) =>
      isObject(item)
        ? Object.fromEntries(
            Object.keys(item)
              .sort()
              .map((key) => [key, item[key]]),
          )
        : item,
    2,
  )
}

export function CategorySchemaProposalReview({
  ledgerId,
  categoryId,
  activeSchema,
  canApprove,
  hasDraft,
  pending,
  initiallyOpen,
  onApprove,
}: {
  ledgerId: string
  categoryId: string
  activeSchema: CategoryDataSchemaPublic | null | undefined
  canApprove: boolean
  hasDraft: boolean
  pending: boolean
  initiallyOpen?: boolean
  onApprove: (approval: CategoryDataSchemaProposalApprove) => void
}) {
  const { t } = useTranslation("app")
  const { data: proposal, isError } = useCategorySchemaProposal(
    ledgerId,
    categoryId,
  )

  if (isError) {
    return (
      <p className="mb-4 text-sm text-destructive" role="status">
        {t("categories.schema_proposal_load_failed")}
      </p>
    )
  }
  // The generated client normalizes an empty response body to an object.
  if (
    !proposal ||
    !activeSchema ||
    !isObject(proposal.proposed_schema) ||
    !isObject(activeSchema.schema)
  ) {
    return null
  }

  const active = schemaEntries(activeSchema.schema)
  const proposed = schemaEntries(proposal.proposed_schema)
  const differences = Array.from(
    new Set([...active.keys(), ...proposed.keys()]),
  )
    .sort()
    .flatMap((key) => {
      const before = formatSchemaValue(active.get(key))
      const after = formatSchemaValue(proposed.get(key))
      return before === after ? [] : [{ key, before, after }]
    })
  const stale = proposal.base_version !== activeSchema.version

  return (
    <details
      key={proposal.id}
      open={initiallyOpen}
      className="mb-4 rounded-md border p-3 text-sm"
    >
      <summary className="cursor-pointer font-medium">
        {t("categories.schema_proposal_from", {
          integration: proposal.integration_name,
        })}
      </summary>
      <div className="mt-3 space-y-3">
        {proposal.integration_id && (
          <Link
            to="/ledgers/$ledgerId/integrations/$integrationId"
            params={{ ledgerId, integrationId: proposal.integration_id }}
            className="text-primary underline underline-offset-4"
          >
            {t("integrations.view_integration")}
          </Link>
        )}
        {stale && <p role="status">{t("categories.schema_proposal_stale")}</p>}
        {differences.map(({ key, before, after }) => (
          <div key={key} className="space-y-1">
            <code className="break-all font-semibold">{key}</code>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="min-w-0">
                <p className="text-muted-foreground">
                  {t("categories.active_schema_version", {
                    value1: activeSchema.version,
                  })}
                </p>
                <pre className="mt-1 overflow-x-auto rounded bg-muted p-2 text-xs">
                  {before ?? "—"}
                </pre>
              </div>
              <div className="min-w-0">
                <p className="text-muted-foreground">
                  {t("categories.proposed_schema")}
                </p>
                <pre className="mt-1 overflow-x-auto rounded bg-muted p-2 text-xs">
                  {after ?? "—"}
                </pre>
              </div>
            </div>
          </div>
        ))}
        {canApprove && !stale && (
          <p className="text-muted-foreground">
            {t("categories.schema_proposal_activation_notice")}
          </p>
        )}
        {canApprove && (
          <div className="flex flex-wrap items-center justify-end gap-2">
            {hasDraft && (
              <p className="text-muted-foreground">
                {t("categories.schema_proposal_resolve_draft")}
              </p>
            )}
            <LoadingButton
              type="button"
              disabled={stale || hasDraft}
              loading={pending}
              onClick={() =>
                onApprove({
                  proposal_id: proposal.id,
                  expected_active_version: activeSchema.version,
                })
              }
            >
              {t("categories.approve_schema_proposal")}
            </LoadingButton>
          </div>
        )}
      </div>
    </details>
  )
}
