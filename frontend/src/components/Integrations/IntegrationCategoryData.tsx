import { Link } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import type { CategoryPublic } from "@/client"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { useCategorySchemaProposal } from "@/hooks/useCategorySchemaProposal"

export function IntegrationCategoryData({
  ledgerId,
  category,
}: {
  ledgerId: string
  category: CategoryPublic
}) {
  const { t } = useTranslation("app")
  const { data: proposal, isError } = useCategorySchemaProposal(
    ledgerId,
    category.id,
  )
  const params = { ledgerId, categoryId: category.id }
  const activeVersion = category.active_data_schema_version

  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>{t("integrations.category_data")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          {activeVersion != null
            ? t("categories.active_schema_version", { value1: activeVersion })
            : t("categories.no_schema_has_been_saved_yet")}
        </p>
        {isError && (
          <p role="status" className="text-sm text-destructive">
            {t("categories.schema_proposal_load_failed")}
          </p>
        )}
        {proposal && (
          <p className="break-words text-sm">
            {t("categories.schema_proposal_from", {
              integration: proposal.integration_name,
            })}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {proposal && (
            <Button asChild size="sm">
              <Link
                to="/ledgers/$ledgerId/categories/$categoryId/custom-fields"
                params={params}
                search={{ reviewProposal: true }}
              >
                {t("integrations.review_schema_proposal")}
              </Link>
            </Button>
          )}
          <Button asChild size="sm" variant="outline">
            <Link
              to="/ledgers/$ledgerId/categories/$categoryId/data"
              params={params}
              search={{
                schema: undefined,
                from: undefined,
                to: undefined,
                sort: "desc",
              }}
            >
              {t("integrations.view_category_data")}
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link
              to="/ledgers/$ledgerId/categories/$categoryId/custom-fields"
              params={params}
            >
              {t("categories.manage_custom_fields")}
            </Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
