from typing import Optional
import httpx
from app.core.config import get_settings

settings = get_settings()


class LLMProviderInterface:
    """
    Configurable LLM wrapper supporting OpenAI-compatible APIs, Gemini, or Ollama.
    Automatically returns None when unconfigured or unreachable so callers fall back
    cleanly to deterministic Python analytical logic.
    """

    def __init__(self) -> None:
        self.provider = settings.LLM_PROVIDER.lower().strip()
        self.api_key = settings.LLM_API_KEY
        self.model = settings.LLM_MODEL
        self.base_url = settings.LLM_BASE_URL.rstrip("/")

    @property
    def is_available(self) -> bool:
        return settings.llm_enabled

    def generate(self, system_prompt: str, user_prompt: str, timeout: float = 12.0) -> Optional[str]:
        if not self.is_available:
            return None
        try:
            if self.provider in ("openai", "custom"):
                url = f"{self.base_url or 'https://api.openai.com/v1'}/chat/completions"
                headers = {"Authorization": f"Bearer {self.api_key}", "Content-Type": "application/json"}
                payload = {
                    "model": self.model,
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                    "temperature": 0.1,
                }
                with httpx.Client(timeout=timeout) as client:
                    resp = client.post(url, headers=headers, json=payload)
                    resp.raise_for_status()
                    return resp.json()["choices"][0]["message"]["content"]

            if self.provider == "ollama":
                url = f"{self.base_url or 'http://localhost:11434'}/api/chat"
                payload = {
                    "model": self.model or "llama3.1",
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                    "stream": False,
                }
                with httpx.Client(timeout=timeout) as client:
                    resp = client.post(url, json=payload)
                    resp.raise_for_status()
                    return resp.json()["message"]["content"]
        except Exception:
            return None
        return None


llm_provider = LLMProviderInterface()
