from . import router
from .. import db
from ..models import QueueItem


@router.get("/queue", response_model=list[QueueItem])
def queue():
    return db.get("queue", "current", [])


@router.put("/queue", response_model=list[QueueItem])
def save_queue(items: list[QueueItem]):
    return db.put("queue", "current", [item.model_dump() for item in items])

