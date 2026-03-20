from pydantic import BaseModel, field_serializer
from typing import Optional
from uuid import UUID


class UpdateUserRequest(BaseModel):
    username: Optional[str] = None
    phone: Optional[str] = None
    password: Optional[str] = None


class UserOut(BaseModel):
    id: UUID
    username: str
    phone: Optional[str] = None

    @field_serializer('id')
    def serialize_id(self, value: UUID) -> str:
        return str(value)

    class Config:
        from_attributes = True
