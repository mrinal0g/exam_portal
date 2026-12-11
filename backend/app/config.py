from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    database_url: str
    jwt_secret_key: str = Field(min_length=32)
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 30
    refresh_token_expire_days: int = 30
    frontend_origin: str = "http://localhost:5173"
    app_env: str = "development"

    @field_validator("jwt_secret_key")
    @classmethod
    def reject_example_secret(cls, value: str) -> str:
        if value.lower().startswith("replace-with"):
            raise ValueError("Set JWT_SECRET_KEY to a unique random value")
        return value

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()
