"""Persist session warning counts for automatic submission."""
from alembic import op
import sqlalchemy as sa

revision = "0004_session_warning_counts"
down_revision = "0003_attempt_limits_and_scores"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("exam_sessions", sa.Column("warning_count", sa.Integer(), nullable=False, server_default="0"))


def downgrade():
    op.drop_column("exam_sessions", "warning_count")
