"""Email verification, one-use links and durable throttling.

Revision ID: 0002_auth_safety
Revises: 0001_base
"""
from alembic import op
import sqlalchemy as sa

revision = "0002_auth_safety"
down_revision = "0001_base"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("accounts", sa.Column("email_verified_at", sa.BigInteger(), nullable=True))
    op.create_table(
        "account_action_tokens",
        sa.Column("token_hash", sa.String(64), primary_key=True),
        sa.Column("account_id", sa.String(36),
                  sa.ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False),
        sa.Column("purpose", sa.String(32), nullable=False),
        sa.Column("expires_at", sa.BigInteger(), nullable=False),
    )
    op.create_index("ix_account_action_tokens_account_id",
                    "account_action_tokens", ["account_id"])
    op.create_table(
        "auth_throttles",
        sa.Column("key_hash", sa.String(64), primary_key=True),
        sa.Column("attempts", sa.Integer(), nullable=False),
        sa.Column("expires_at", sa.BigInteger(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("auth_throttles")
    op.drop_index("ix_account_action_tokens_account_id", table_name="account_action_tokens")
    op.drop_table("account_action_tokens")
    op.drop_column("accounts", "email_verified_at")
