"""Add token version for refresh and sign-out invalidation."""
from alembic import op
import sqlalchemy as sa

revision = "0005_auth_version"
down_revision = "0004_session_warning_counts"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("users", sa.Column("auth_version", sa.Integer(), nullable=False, server_default="0"))


def downgrade():
    op.drop_column("users", "auth_version")
