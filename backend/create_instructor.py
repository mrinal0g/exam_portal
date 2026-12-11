"""Create an instructor account from a trusted local terminal."""
from getpass import getpass

from sqlalchemy import select

from app.auth import hash_password
from app.database import SessionLocal
from app.models import User

email = input("Instructor email: ").strip().lower()
name = input("Instructor name: ").strip()
password = getpass("Password (12+ characters): ")
if len(password) < 12:
    raise SystemExit("Password must be at least 12 characters")

with SessionLocal() as db:
    if db.scalar(select(User).where(User.email == email)):
        raise SystemExit("That email is already registered")
    user = User(email=email, full_name=name, password_hash=hash_password(password), role="instructor")
    db.add(user)
    db.commit()
print(f"Created instructor account for {email}")
