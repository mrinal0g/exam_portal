from datetime import datetime
from pydantic import BaseModel, ConfigDict, EmailStr, Field


class RegisterIn(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=1, max_length=160)
    password: str = Field(min_length=12, max_length=128)
    phone: str = Field(min_length=7, max_length=30, pattern=r"^[+()0-9 .-]+$")
    institute_name: str = Field(min_length=2, max_length=200)
    batch_id: int = Field(gt=0)
    role: str = "student"


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class UserOut(BaseModel):
    id: int
    email: str
    full_name: str
    role: str
    model_config = ConfigDict(from_attributes=True)


class TokenOut(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    user: UserOut


class RefreshIn(BaseModel):
    refresh_token: str


class OptionIn(BaseModel):
    text: str
    is_correct: bool = False


class QuestionIn(BaseModel):
    prompt: str
    position: int = 0
    points: int = 1
    allow_multiple: bool = False
    options: list[OptionIn] = Field(min_length=2)


class ExamIn(BaseModel):
    title: str
    description: str | None = None
    duration_minutes: int = Field(gt=0, le=600)
    max_attempts_per_student: int = Field(default=1, ge=1, le=20)
    is_published: bool = False


class BatchOut(BaseModel):
    id: int
    name: str
    model_config = ConfigDict(from_attributes=True)


class ExamOut(BaseModel):
    id: int
    title: str
    description: str | None
    duration_minutes: int
    max_attempts_per_student: int
    is_published: bool
    instructor_id: int
    created_at: datetime
    target_batches: list["BatchOut"] = []
    model_config = ConfigDict(from_attributes=True)


class AnswerIn(BaseModel):
    question_id: int
    selected_option_ids: list[int] = Field(default_factory=list, max_length=6)


class BatchIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)


class PublishIn(BaseModel):
    batch_ids: list[int] = Field(min_length=1)


class AttemptLimitIn(BaseModel):
    max_attempts_per_student: int = Field(ge=1, le=20)


class EventIn(BaseModel):
    event_type: str = Field(pattern="^(fullscreen_exit|visibility_hidden|page_exit|tab_close|logout|copy|paste|cut|context_menu|shortcut_copy|shortcut_paste|shortcut_cut)$")
    details: str | None = Field(default=None, max_length=500)


class SessionOut(BaseModel):
    id: int
    examination_id: int
    started_at: datetime
    ends_at: datetime
    submitted_at: datetime | None
    status: str
    score: int | None = None
    total_points: int | None = None
    warning_count: int = 0
    model_config = ConfigDict(from_attributes=True)
