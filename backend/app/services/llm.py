"""Thin client for Groq's OpenAI-compatible chat completions API, returning parsed JSON.

All AI features go through `chat_json`. Callers always have a rule-based fallback, so an AI
outage, a missing key or a malformed answer never blocks the data manager or the CRC.
"""
from __future__ import annotations

import json
import logging
import re

import httpx

from ..config import get_settings

log = logging.getLogger("clinova.ai")
settings = get_settings()


class AIUnavailable(RuntimeError):
    pass


def enabled() -> bool:
    return bool(settings.groq_api_key)


def engine_name() -> str:
    return f"groq:{settings.groq_model}" if enabled() else "rules"


def _parse(text: str) -> dict:
    text = text.strip()
    if text.startswith("```"):
        text = re.sub(r"^```[a-zA-Z]*\s*|\s*```$", "", text)
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        m = re.search(r"\{.*\}", text, re.S)
        if not m:
            raise
        return json.loads(m.group(0))


def chat_json(system: str, user: str, *, max_tokens: int = 8000, temperature: float = 0.1) -> dict:
    """Ask the model for a single JSON object. Raises AIUnavailable on any failure."""
    if not enabled():
        raise AIUnavailable("GROQ_API_KEY is not configured")
    payload = {
        "model": settings.groq_model,
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
        "temperature": temperature,
        "max_tokens": max_tokens,
        "response_format": {"type": "json_object"},
    }
    try:
        r = httpx.post(f"{settings.groq_base_url.rstrip('/')}/chat/completions", json=payload,
                       headers={"Authorization": f"Bearer {settings.groq_api_key}"}, timeout=settings.ai_timeout_seconds)
        if r.status_code >= 400:
            raise AIUnavailable(f"Groq API {r.status_code}: {r.text[:300]}")
        content = r.json()["choices"][0]["message"]["content"]
        return _parse(content)
    except AIUnavailable:
        raise
    except Exception as exc:  # network, timeout, bad JSON
        raise AIUnavailable(str(exc)) from exc
