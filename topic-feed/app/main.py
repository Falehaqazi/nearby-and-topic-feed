"""The web server: one address for the feed, and the page itself."""
import logging
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
from dotenv import load_dotenv

load_dotenv()  # reads .env, if there is one, before the sources look at their settings

from fastapi import FastAPI, HTTPException, Query, Request  # noqa: E402
from fastapi.staticfiles import StaticFiles  # noqa: E402

from .feed import build_feed  # noqa: E402
from .topics import read_topics  # noqa: E402

# httpx writes full addresses to the log, and YouTube's address contains the key.
logging.getLogger("httpx").setLevel(logging.WARNING)


@asynccontextmanager
async def lifespan(app: FastAPI):
    headers = {"User-Agent": "topic-feed-prototype/1.0"}
    async with httpx.AsyncClient(timeout=10, headers=headers, follow_redirects=True) as client:
        app.state.client = client
        yield


app = FastAPI(title="Topic feed", lifespan=lifespan)


@app.get("/api/feed")
async def feed(request: Request, q: str = Query(max_length=200)):
    topics = read_topics(q)
    if not topics:
        raise HTTPException(400, "Type at least one topic, like AI or cricket.")
    return await build_feed(request.app.state.client, topics)


# Last, so it doesn't hide the address above.
app.mount("/", StaticFiles(directory=Path(__file__).parent.parent / "static", html=True))
