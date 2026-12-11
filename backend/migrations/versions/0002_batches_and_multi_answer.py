"""Add batch targeting, student details, and multi-answer questions."""
from alembic import op
import sqlalchemy as sa

revision = "0002_batches_and_multi_answer"
down_revision = "0001_initial"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "batches",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(120), nullable=False, unique=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_by_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
    )
    op.add_column("users", sa.Column("phone", sa.String(30), nullable=True))
    op.add_column("users", sa.Column("institute_name", sa.String(200), nullable=True))
    op.add_column("users", sa.Column("batch_id", sa.Integer(), sa.ForeignKey("batches.id"), nullable=True))
    op.create_index("ix_users_batch_id", "users", ["batch_id"])
    op.add_column("questions", sa.Column("allow_multiple", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.create_table(
        "exam_batch_targets",
        sa.Column("examination_id", sa.Integer(), sa.ForeignKey("examinations.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("batch_id", sa.Integer(), sa.ForeignKey("batches.id", ondelete="CASCADE"), primary_key=True),
    )
    op.create_unique_constraint("uq_student_answer_option", "student_answers", ["session_id", "question_id", "selected_option_id"])

    # Keep access to previously published exams for existing students after batch scoping is enabled.
    connection = op.get_bind()
    users = sa.table("users", sa.column("id", sa.Integer()), sa.column("role", sa.String()), sa.column("batch_id", sa.Integer()))
    exams = sa.table("examinations", sa.column("id", sa.Integer()), sa.column("is_published", sa.Boolean()))
    batches = sa.table("batches", sa.column("id", sa.Integer()), sa.column("name", sa.String()), sa.column("is_active", sa.Boolean()), sa.column("created_by_id", sa.Integer()))
    targets = sa.table("exam_batch_targets", sa.column("examination_id", sa.Integer()), sa.column("batch_id", sa.Integer()))
    student_ids = [row[0] for row in connection.execute(sa.select(users.c.id).where(users.c.role == "student"))]
    published_ids = [row[0] for row in connection.execute(sa.select(exams.c.id).where(exams.c.is_published.is_(True)))]
    creator_id = connection.execute(sa.select(users.c.id).order_by(users.c.id).limit(1)).scalar_one_or_none()
    if creator_id is not None and (student_ids or published_ids):
        batch_id = connection.execute(sa.insert(batches).values(name="Legacy default batch", is_active=False, created_by_id=creator_id).returning(batches.c.id)).scalar_one()
        if student_ids:
            connection.execute(sa.update(users).where(users.c.id.in_(student_ids)).values(batch_id=batch_id))
        if published_ids:
            connection.execute(sa.insert(targets), [{"examination_id": exam_id, "batch_id": batch_id} for exam_id in published_ids])


def downgrade():
    op.drop_constraint("uq_student_answer_option", "student_answers", type_="unique")
    op.drop_table("exam_batch_targets")
    op.drop_column("questions", "allow_multiple")
    op.drop_index("ix_users_batch_id", table_name="users")
    op.drop_column("users", "batch_id")
    op.drop_column("users", "institute_name")
    op.drop_column("users", "phone")
    op.drop_table("batches")
