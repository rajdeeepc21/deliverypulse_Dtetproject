from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parent.parent
ENV_FILE = PROJECT_ROOT / ".env"

# Load .env once on import; never crash if missing
if ENV_FILE.exists():
    load_dotenv(ENV_FILE, override=False)


def _split_origins(raw: str) -> list[str]:
    return [item.strip() for item in raw.split(",") if item.strip()]


@dataclass(frozen=True)
class Settings:
    project_root: Path
    env_file: Path
    database_path: Path
    google_server_api_key: str
    google_browser_api_key: str
    cors_origins: list[str]
    api_timeout_seconds: int
    route_cache_ttl_seconds: int
    weather_cache_ttl_seconds: int

    @property
    def google_server_key_configured(self) -> bool:
        return bool(self.google_server_api_key.strip())

    @property
    def google_browser_key_configured(self) -> bool:
        return bool(self.google_browser_api_key.strip())


def get_settings() -> Settings:
    # Reload .env dynamically so users can update keys without hunting for cached state
    if ENV_FILE.exists():
        load_dotenv(ENV_FILE, override=True)

    raw_db = os.getenv("DATABASE_PATH", "data/deliverypulse.db").strip()
    db_path = Path(raw_db)
    if not db_path.is_absolute():
        db_path = PROJECT_ROOT / db_path

    return Settings(
        project_root=PROJECT_ROOT,
        env_file=ENV_FILE,
        database_path=db_path,
        google_server_api_key=os.getenv("GOOGLE_MAPS_SERVER_API_KEY", "").strip(),
        google_browser_api_key=os.getenv("GOOGLE_MAPS_BROWSER_API_KEY", "").strip(),
        cors_origins=_split_origins(
            os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
        ),
        api_timeout_seconds=max(3, min(60, int(os.getenv("API_TIMEOUT_SECONDS", "15")))),
        route_cache_ttl_seconds=max(0, int(os.getenv("ROUTE_CACHE_TTL_SECONDS", "1800"))),
        weather_cache_ttl_seconds=max(0, int(os.getenv("WEATHER_CACHE_TTL_SECONDS", "1800"))),
    )
