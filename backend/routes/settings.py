from . import router
from .. import db
from ..models import Settings


@router.get("/settings", response_model=Settings)
def read_settings():
    return Settings.model_validate(db.get("settings", "current", {}))


@router.put("/settings", response_model=Settings)
def save_settings(settings: Settings):
    return db.put("settings", "current", settings)

