import pytest

from backend import db


@pytest.fixture(autouse=True)
def isolated_db(tmp_path, monkeypatch):
    from backend.llm.ratelimiter import limiters

    monkeypatch.setattr(db, "DB_PATH", tmp_path / "skipcast.db")
    limiters.clear()
    db.initialize()
    yield
    limiters.clear()
