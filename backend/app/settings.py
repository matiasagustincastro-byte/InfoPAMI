from functools import lru_cache
from os import getenv


class Settings:
    database_url: str = getenv("DATABASE_URL", "postgresql://pami:pami@localhost:55433/pami_local")
    catalog_pages: list[str] = [
        page.strip()
        for page in getenv(
            "CATALOG_PAGES",
            "https://datos.pami.org.ar/dataset?page=1,https://datos.pami.org.ar/dataset?page=2",
        ).split(",")
        if page.strip()
    ]
    ckan_api_url: str = getenv("CKAN_API_URL", "https://datos.pami.org.ar/api/3/action")
    ingest_on_startup: bool = getenv("INGEST_ON_STARTUP", "false").lower() == "true"
    scheduler_hour: int = int(getenv("SCHEDULER_HOUR", "3"))
    scheduler_minute: int = int(getenv("SCHEDULER_MINUTE", "15"))


@lru_cache
def get_settings() -> Settings:
    return Settings()
