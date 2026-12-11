"""Routes served without a login. Only non-personal, cached data belongs here."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from web.showcase_service import fetch_showcase


router = APIRouter(prefix="/api/public", tags=["public"])


@router.get("/showcase")
async def showcase() -> dict[str, Any]:
    """The login page's board: this season's top anime and the US indices."""
    return await fetch_showcase()
