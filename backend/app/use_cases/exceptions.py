class ApplicationError(Exception):
    """Base class for application-layer errors."""


class LedgerNotFoundError(ApplicationError):
    pass


class UserNotFoundError(ApplicationError):
    pass


class LedgerAccessConflictError(ApplicationError):
    pass


class LedgerMembershipNotFoundError(ApplicationError):
    pass


class LedgerCategoriesInUseError(ApplicationError):
    pass


class CategoryGroupNotFoundError(ApplicationError):
    pass


class CategoryNotFoundError(ApplicationError):
    pass


class CategoryDataSchemaNotFoundError(ApplicationError):
    pass


class CategoryDataSchemaConflictError(ApplicationError):
    def __init__(self, active_schema_version: int) -> None:
        self.active_schema_version = active_schema_version
        super().__init__(
            f"Category already has a different schema (version {active_schema_version})"
        )


class CategoryDataSchemaAlreadyActiveError(ApplicationError):
    pass


class CategoryDataSchemaProposalStaleError(ApplicationError):
    pass


class CategoryDataValidationError(ApplicationError):
    pass


class InvalidCategoryDataSchemaError(ApplicationError):
    pass


class IncompatibleCategoryDataSchemaError(ApplicationError):
    pass


class CategoryArchivedError(ApplicationError):
    pass


class ManualObligationNotAllowedError(ApplicationError):
    pass


class DuplicateCategoryGroupError(ApplicationError):
    pass


class DuplicateCategoryError(ApplicationError):
    pass


class DuplicateCategoryCodeError(ApplicationError):
    pass


class InvalidCategoryCodeError(ApplicationError):
    pass


class CategoryGroupArchivedError(ApplicationError):
    pass


class CategoryGroupHasActiveChildrenError(ApplicationError):
    pass


class CrossLedgerReferenceError(ApplicationError):
    pass


class DuplicateObligationError(ApplicationError):
    pass


class ObligationNotFoundError(ApplicationError):
    pass


class ObligationComponentNotFoundError(ApplicationError):
    pass


class DuplicateObligationComponentError(ApplicationError):
    pass


class ObligationInvalidLifecycleError(ApplicationError):
    pass


class ObligationReadOnlyError(ApplicationError):
    pass
