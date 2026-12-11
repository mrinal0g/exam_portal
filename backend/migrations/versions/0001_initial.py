"""Initial Stage 1 schema."""
from alembic import op
import sqlalchemy as sa

revision = "0001_initial"
down_revision = None
branch_labels = None
depends_on = None

def upgrade():
    op.create_table("users", sa.Column("id", sa.Integer(), primary_key=True), sa.Column("email", sa.String(320), nullable=False, unique=True), sa.Column("full_name", sa.String(160), nullable=False), sa.Column("password_hash", sa.String(255), nullable=False), sa.Column("role", sa.String(20), nullable=False), sa.Column("is_active", sa.Boolean(), nullable=False), sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False))
    op.create_index("ix_users_email", "users", ["email"], unique=True)
    op.create_table("examinations", sa.Column("id", sa.Integer(), primary_key=True), sa.Column("title", sa.String(200), nullable=False), sa.Column("description", sa.Text()), sa.Column("duration_minutes", sa.Integer(), nullable=False), sa.Column("is_published", sa.Boolean(), nullable=False), sa.Column("instructor_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False), sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False))
    op.create_table("questions", sa.Column("id", sa.Integer(), primary_key=True), sa.Column("examination_id", sa.Integer(), sa.ForeignKey("examinations.id", ondelete="CASCADE"), nullable=False), sa.Column("prompt", sa.Text(), nullable=False), sa.Column("position", sa.Integer(), nullable=False), sa.Column("points", sa.Integer(), nullable=False))
    op.create_index("ix_questions_examination_id", "questions", ["examination_id"])
    op.create_table("mcq_options", sa.Column("id", sa.Integer(), primary_key=True), sa.Column("question_id", sa.Integer(), sa.ForeignKey("questions.id", ondelete="CASCADE"), nullable=False), sa.Column("text", sa.Text(), nullable=False), sa.Column("is_correct", sa.Boolean(), nullable=False))
    op.create_index("ix_mcq_options_question_id", "mcq_options", ["question_id"])
    op.create_table("exam_sessions", sa.Column("id", sa.Integer(), primary_key=True), sa.Column("examination_id", sa.Integer(), sa.ForeignKey("examinations.id"), nullable=False), sa.Column("student_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False), sa.Column("started_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False), sa.Column("ends_at", sa.DateTime(timezone=True), nullable=False), sa.Column("submitted_at", sa.DateTime(timezone=True)), sa.Column("status", sa.String(20), nullable=False))
    op.create_index("ix_exam_sessions_examination_id", "exam_sessions", ["examination_id"])
    op.create_index("ix_exam_sessions_student_id", "exam_sessions", ["student_id"])
    op.create_table("student_answers", sa.Column("id", sa.Integer(), primary_key=True), sa.Column("session_id", sa.Integer(), sa.ForeignKey("exam_sessions.id", ondelete="CASCADE"), nullable=False), sa.Column("question_id", sa.Integer(), sa.ForeignKey("questions.id"), nullable=False), sa.Column("selected_option_id", sa.Integer(), sa.ForeignKey("mcq_options.id")), sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False))
    op.create_index("ix_student_answers_session_id", "student_answers", ["session_id"])
    op.create_table("proctoring_events", sa.Column("id", sa.Integer(), primary_key=True), sa.Column("session_id", sa.Integer(), sa.ForeignKey("exam_sessions.id", ondelete="CASCADE"), nullable=False), sa.Column("event_type", sa.String(40), nullable=False), sa.Column("occurred_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False), sa.Column("details", sa.Text()))
    op.create_index("ix_proctoring_events_session_id", "proctoring_events", ["session_id"])

def downgrade():
    op.drop_table("proctoring_events"); op.drop_table("student_answers"); op.drop_table("exam_sessions"); op.drop_table("mcq_options"); op.drop_table("questions"); op.drop_table("examinations"); op.drop_index("ix_users_email", "users"); op.drop_table("users")
