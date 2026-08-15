from pydantic import BaseModel, field_validator, ConfigDict
from datetime import datetime


class ProjectCreate(BaseModel):
    name: str
    description: str = ""

    @field_validator("name")
    @classmethod
    def validate_name(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("Le nom du projet est requis")
        if len(v) > 100:
            raise ValueError("Nom trop long (max 100 caractères)")
        return v


class ProjectOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id:          int
    name:        str
    description: str | None
    created_at:  datetime
    updated_at:  datetime
