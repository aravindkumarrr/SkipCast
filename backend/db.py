from contextlib import contextmanager
import json
from pathlib import Path
import sqlite3

ROOT = Path(__file__).resolve().parents[1]
DB_PATH = ROOT / "data" / "skipcast.db"


@contextmanager
def connect():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(DB_PATH, timeout=10)
    connection.row_factory = sqlite3.Row
    try:
        with connection:
            yield connection
    finally:
        connection.close()


def initialize():
    with connect() as connection:
        connection.executescript(Path(__file__).with_name("schema.sql").read_text())


def get(namespace, key, default=None):
    with connect() as connection:
        row = connection.execute("SELECT payload FROM cache WHERE namespace=? AND key=?", (namespace, key)).fetchone()
    return json.loads(row["payload"]) if row else default


def put(namespace, key, value):
    payload = value.model_dump(mode="json") if hasattr(value, "model_dump") else value
    with connect() as connection:
        connection.execute("INSERT INTO cache VALUES (?,?,?) ON CONFLICT(namespace,key) DO UPDATE SET payload=excluded.payload", (namespace, key, json.dumps(payload)))
    return value


def delete(namespace, keys):
    with connect() as connection:
        connection.executemany("DELETE FROM cache WHERE namespace=? AND key=?", [(namespace, key) for key in keys])


def entries(namespace):
    with connect() as connection:
        rows = connection.execute("SELECT payload FROM cache WHERE namespace=?", (namespace,)).fetchall()
    return [json.loads(row["payload"]) for row in rows]



def delete_namespace(namespace):
    with connect() as connection:
        connection.execute("DELETE FROM cache WHERE namespace=?", (namespace,))
