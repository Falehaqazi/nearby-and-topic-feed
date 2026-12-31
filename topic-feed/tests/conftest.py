"""Shared pieces for the tests. All posts here are made up and nothing calls the real platforms."""
import httpx
import pytest

from app import feed


@pytest.fixture(autouse=True)
def clean(monkeypatch):
    feed.saved.clear()
    feed.locks.clear()
    monkeypatch.delenv("YOUTUBE_API_KEY", raising=False)


@pytest.fixture
def platforms():
    """Pretend platforms: platforms["mastodon"] = answer. Remembers every call."""

    class Platforms(dict):
        calls = []

        def client(self):
            def handle(request):
                self.calls.append(request)
                answer = next((value for name, value in self.items() if name in request.url.host), httpx.Response(404))
                if isinstance(answer, Exception):
                    raise answer
                return answer if isinstance(answer, httpx.Response) else httpx.Response(200, json=answer)
            return httpx.AsyncClient(transport=httpx.MockTransport(handle))

    made = Platforms()
    made.calls = []
    return made
