from functools import lru_cache
from typing import Any

from dotenv import load_dotenv
from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from finance.services.symbols import resolve_stock_symbol


load_dotenv()


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    LINE_CHANNEL_SECRET: str = ""
    LINE_CHANNEL_ACCESS_TOKEN: str = ""
    LINE_USER_ID: str = ""

    # LLM — "openai" (Responses API) or "gemini" (Generative Language API)
    LLM_PROVIDER: str = "openai"
    OPENAI_API_KEY: str = ""
    OPENAI_MODEL: str = "gpt-6-luna"
    # gpt-6-luna accepts none..max; gpt-6.1-sol starts at low, so low works for both.
    OPENAI_REASONING_EFFORT: str = "low"
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-3.5-flash"
    GOOGLE_API_KEY: str = ""

    NEWSAPI_KEY: str = ""

    # Shared secret for POST /trigger (header x-trigger-token). Empty = endpoint disabled.
    TRIGGER_TOKEN: str = ""

    # Dashboard login ("Continue with Discord"). Only ALLOWED_DISCORD_IDS may sign in;
    # empty means nobody can. SESSION_SECRET signs the login cookie.
    DISCORD_CLIENT_ID: str = ""
    DISCORD_CLIENT_SECRET: str = ""
    SESSION_SECRET: str = ""
    ALLOWED_DISCORD_IDS: str = ""

    # Price fallback. Yahoo's chart endpoint blocks Render's shared egress IPs
    # with HTTP 429, so a keyed provider is required in production.
    TWELVEDATA_API_KEY: str = ""

    SCHEDULE_DAY_OF_WEEK: str = "mon"
    SCHEDULE_HOUR: int = Field(default=10, ge=0, le=23)
    SCHEDULE_MINUTE: int = Field(default=0, ge=0, le=59)
    TIMEZONE: str = "Asia/Bangkok"

    STOCK_SYMBOLS: str = "tsmc,nvidia"
    NEWS_QUERY: str = "technology OR finance OR stocks OR AI"

    # Public base URL for the "ดูกราฟ" buttons on the LINE cards. Render sets
    # RENDER_EXTERNAL_URL itself, so DASHBOARD_URL is only needed elsewhere.
    DASHBOARD_URL: str = ""
    RENDER_EXTERNAL_URL: str = ""

    @field_validator(
        "LINE_CHANNEL_SECRET",
        "LINE_CHANNEL_ACCESS_TOKEN",
        "LINE_USER_ID",
        "OPENAI_API_KEY",
        "GEMINI_API_KEY",
        "GOOGLE_API_KEY",
        "NEWSAPI_KEY",
        "TWELVEDATA_API_KEY",
        "TRIGGER_TOKEN",
        "DISCORD_CLIENT_SECRET",
        "SESSION_SECRET",
        mode="before",
    )
    @classmethod
    def clean_credential(cls, value: Any) -> Any:
        """Strip stray quotes and whitespace from secrets.

        `python-dotenv` unquotes values from a .env file, but a hosting
        dashboard passes whatever was typed verbatim — so pasting `"abc"` into
        Render sends the quotes too. That cost an afternoon once: NewsAPI
        answered 401 in production while the identical key worked locally.
        """
        if isinstance(value, str):
            return value.strip().strip("\"'").strip()
        return value

    @field_validator("STOCK_SYMBOLS")
    @classmethod
    def validate_csv(cls, value: str) -> str:
        values = [item.strip() for item in value.split(",") if item.strip()]
        if not values:
            raise ValueError("must contain at least one value")
        return ",".join(values)

    @property
    def stock_symbols(self) -> list[str]:
        symbols = []
        for item in self.STOCK_SYMBOLS.split(","):
            if not item.strip():
                continue
            symbol = resolve_stock_symbol(item)
            if symbol not in symbols:
                symbols.append(symbol)
        return symbols

    @property
    def allowed_discord_ids(self) -> set[str]:
        return {item.strip() for item in self.ALLOWED_DISCORD_IDS.split(",") if item.strip()}

    @property
    def auth_configured(self) -> bool:
        return bool(
            self.DISCORD_CLIENT_ID
            and self.DISCORD_CLIENT_SECRET
            and self.SESSION_SECRET
            and self.allowed_discord_ids
        )

    @property
    def normalized_llm_provider(self) -> str:
        return self.LLM_PROVIDER.strip().lower()

    @property
    def gemini_api_key(self) -> str:
        return self.GEMINI_API_KEY or self.GOOGLE_API_KEY

    @property
    def dashboard_url(self) -> str:
        url = (self.DASHBOARD_URL or self.RENDER_EXTERNAL_URL).strip().rstrip("/")
        return url if url.startswith("https://") else ""

    @property
    def has_llm_key(self) -> bool:
        if self.normalized_llm_provider == "openai":
            return bool(self.OPENAI_API_KEY)
        if self.normalized_llm_provider == "gemini":
            return bool(self.gemini_api_key)
        return False


@lru_cache
def get_settings() -> Settings:
    return Settings()
