from contextlib import contextmanager

from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from .settings import get_settings


pool = ConnectionPool(
    conninfo=get_settings().database_url,
    min_size=1,
    max_size=8,
    kwargs={"row_factory": dict_row},
    open=False,
)


@contextmanager
def get_conn():
    with pool.connection() as conn:
        yield conn


def init_pool() -> None:
    pool.open(wait=True)


def close_pool() -> None:
    pool.close()


SCHEMA_SQL = """
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS datasets (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL,
    title TEXT NOT NULL,
    notes TEXT,
    organization TEXT,
    topic TEXT NOT NULL,
    source_url TEXT,
    license_title TEXT,
    metadata_modified TIMESTAMPTZ,
    discovered_from TEXT[] NOT NULL DEFAULT '{}',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS resources (
    id TEXT PRIMARY KEY,
    dataset_id TEXT NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT,
    format TEXT,
    mimetype TEXT,
    url TEXT,
    size_bytes BIGINT,
    source_last_modified TIMESTAMPTZ,
    content_hash TEXT,
    downloaded_at TIMESTAMPTZ,
    row_count INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',
    error TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS records (
    id BIGSERIAL PRIMARY KEY,
    dataset_id TEXT NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
    resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
    row_hash TEXT NOT NULL,
    row_number INTEGER NOT NULL,
    raw JSONB NOT NULL,
    normalized JSONB NOT NULL,
    search_text TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(resource_id, row_hash)
);

CREATE INDEX IF NOT EXISTS idx_datasets_topic ON datasets(topic);
CREATE INDEX IF NOT EXISTS idx_resources_dataset ON resources(dataset_id);
CREATE INDEX IF NOT EXISTS idx_records_dataset ON records(dataset_id);
CREATE INDEX IF NOT EXISTS idx_records_resource ON records(resource_id);
CREATE INDEX IF NOT EXISTS idx_records_search_tsv
    ON records USING GIN (to_tsvector('spanish', search_text));
CREATE INDEX IF NOT EXISTS idx_records_search_trgm
    ON records USING GIN (search_text gin_trgm_ops);
"""


def init_db() -> None:
    with get_conn() as conn:
        conn.execute(SCHEMA_SQL)
        conn.commit()
