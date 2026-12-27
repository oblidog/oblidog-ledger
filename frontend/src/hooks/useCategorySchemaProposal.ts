import { useQuery } from "@tanstack/react-query"
import { CategoriesService } from "@/client"

export function useCategorySchemaProposal(
  ledgerId: string,
  categoryId: string,
) {
  return useQuery({
    queryKey: ["category-data-schema-proposal", ledgerId, categoryId],
    queryFn: async () => {
      const proposal = await CategoriesService.readCategoryDataSchemaProposal({
        ledgerId,
        categoryId,
      })
      // The generated client normalizes a null response to an empty object.
      return proposal?.id ? proposal : null
    },
    retry: false,
  })
}
