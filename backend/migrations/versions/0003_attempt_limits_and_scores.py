"""Add per-exam attempt limits and stored submission scores."""
from alembic import op
import sqlalchemy as sa

revision = "0003_attempt_limits_and_scores"
down_revision = "0002_batches_and_multi_answer"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("examinations", sa.Column("max_attempts_per_student", sa.Integer(), nullable=False, server_default="1"))
    op.add_column("exam_sessions", sa.Column("score", sa.Integer(), nullable=True))
    op.add_column("exam_sessions", sa.Column("total_points", sa.Integer(), nullable=True))

    connection = op.get_bind()
    sessions = sa.table("exam_sessions", sa.column("id", sa.Integer()), sa.column("examination_id", sa.Integer()), sa.column("status", sa.String()), sa.column("score", sa.Integer()), sa.column("total_points", sa.Integer()))
    questions = sa.table("questions", sa.column("id", sa.Integer()), sa.column("examination_id", sa.Integer()), sa.column("points", sa.Integer()))
    options = sa.table("mcq_options", sa.column("id", sa.Integer()), sa.column("question_id", sa.Integer()), sa.column("is_correct", sa.Boolean()))
    answers = sa.table("student_answers", sa.column("session_id", sa.Integer()), sa.column("question_id", sa.Integer()), sa.column("selected_option_id", sa.Integer()))
    completed = connection.execute(sa.select(sessions.c.id, sessions.c.examination_id).where(sessions.c.status == "submitted")).all()
    for session_id, exam_id in completed:
        exam_questions = connection.execute(sa.select(questions.c.id, questions.c.points).where(questions.c.examination_id == exam_id)).all()
        total = 0
        score = 0
        for question_id, points in exam_questions:
            total += points
            correct = set(connection.execute(sa.select(options.c.id).where(options.c.question_id == question_id, options.c.is_correct.is_(True))).scalars())
            selected = set(connection.execute(sa.select(answers.c.selected_option_id).where(answers.c.session_id == session_id, answers.c.question_id == question_id, answers.c.selected_option_id.is_not(None))).scalars())
            if correct and selected == correct:
                score += points
        connection.execute(sa.update(sessions).where(sessions.c.id == session_id).values(score=score, total_points=total))


def downgrade():
    op.drop_column("exam_sessions", "total_points")
    op.drop_column("exam_sessions", "score")
    op.drop_column("examinations", "max_attempts_per_student")
