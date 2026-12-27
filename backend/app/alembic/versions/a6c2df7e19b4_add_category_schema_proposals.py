"""Store a pending schema proposal for each category.

Revision ID: a6c2df7e19b4
Revises: f3c2a8e7d451
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "a6c2df7e19b4"
down_revision = "f3c2a8e7d451"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "category_data_schema_proposal",
        sa.Column("category_id", sa.Uuid(), nullable=False),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("integration_id", sa.Uuid(), nullable=False),
        sa.Column("base_version", sa.Integer(), nullable=False),
        sa.Column("proposed_schema", postgresql.JSONB(), nullable=False),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["category_id"], ["category.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["integration_id"], ["integration.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("category_id"),
    )
    op.create_index(
        "ix_category_data_schema_proposal_integration_id",
        "category_data_schema_proposal",
        ["integration_id"],
    )


def downgrade() -> None:
    op.drop_table("category_data_schema_proposal")
