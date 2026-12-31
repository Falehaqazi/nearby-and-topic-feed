"""One function for each platform.

Each takes the topics and returns posts in the same shape (see make_post), so the
rest of the app doesn't need to know which platform a post came from. To add a
platform, write one more function here and add it to SOURCES at the bottom.
"""
import html
import os
import re
from datetime import datetime, timedelta, timezone
from urllib.parse import urlparse

import httpx

from .topics import mentions

MASTODON_SERVER = os.getenv("MASTODON_SERVER", "https://mastodon.social")
LANGUAGES = {"en", "hi", None}  # None: the author didn't say
OLDEST_DAYS = 60                # older than this is not "recent"
YOUTUBE_DAYS = 14               # YouTube has plenty, so ask for newer videos


class SourceError(Exception):
    """Something a person can read, like "asked us to slow down"."""


# ---------- helpers ----------

def days_ago(days: int) -> datetime:
    return datetime.now(timezone.utc) - timedelta(days=days)


def web_time(moment: datetime) -> str:
    return moment.strftime("%Y-%m-%dT%H:%M:%SZ")


def to_time(text: str) -> datetime:
    return datetime.fromisoformat(text.replace("Z", "+00:00"))


def safe_link(url: str | None) -> str:
    """Only normal web links. Posts are written by strangers."""
    return url if url and url.startswith("https://") else ""


def plain_text(markup: str, limit: int = 280) -> str:
    text = re.sub(r"<br\s*/?>|</p>", " ", markup or "")
    text = html.unescape(re.sub(r"<[^>]+>", "", text))
    text = re.sub(r"\s+", " ", text).strip()
    return text if len(text) <= limit else text[:limit].rsplit(" ", 1)[0] + "…"


def make_post(platform, kind, url, creator, published, title="", text="", creator_url="", image="", player="", video="", link=""):
    return {
        "platform": platform,             # where it came from
        "kind": kind,                     # video, image or post
        "url": safe_link(url),            # the original post
        "creator": creator,
        "creator_url": safe_link(creator_url),
        "published": published.astimezone(timezone.utc).isoformat(),
        "title": title,
        "text": text,
        "image": safe_link(image),
        "player": safe_link(player),      # a page that plays the video, shown in a frame
        "video": safe_link(video),        # or a video file
        "link": safe_link(link),          # an article the post points to
    }


async def get_json(client: httpx.AsyncClient, url: str, params):
    try:
        response = await client.get(url, params=params)
    except httpx.TimeoutException:
        raise SourceError("took too long to answer")
    except httpx.HTTPError:
        raise SourceError("could not be reached")
    if response.status_code == 429:
        raise SourceError("asked us to slow down")
    if response.status_code in (401, 403):
        raise SourceError("refused the request")
    if response.status_code != 200:
        raise SourceError(f"had a problem (error {response.status_code})")
    try:
        return response.json()
    except ValueError:
        raise SourceError("sent an answer we couldn't read")


# ---------- Mastodon: images and videos, with their text ----------

async def mastodon(client, topics):
    # Mastodon is searched by hashtag, and hashtags have no spaces: "machine learning" is #machinelearning.
    tags = [re.sub(r"\W", "", topic).lower() for topic in topics]
    tags = [tag for tag in tags if tag]
    if not tags:
        return []
    # Only posts with a picture or a video. Text-only posts under a busy tag are mostly automatic link spam.
    params = [("limit", 40), ("only_media", "true")] + [("any[]", tag) for tag in tags[1:]]
    data = await get_json(client, f"{MASTODON_SERVER}/api/v1/timelines/tag/{tags[0]}", params)

    posts = []
    for item in data:
        if item["sensitive"] or item["in_reply_to_id"] or item["account"].get("bot") or item.get("language") not in LANGUAGES:
            continue
        account = item["account"]
        media = (item["media_attachments"] or [{}])[0]
        card = item.get("card") or {}
        kind = {"image": "image", "video": "video", "gifv": "video"}.get(media.get("type"), "post")
        posts.append(make_post(
            "Mastodon", kind,
            url=item["url"],
            creator=f"{account['display_name'] or account['username']} (@{account['acct']})",
            creator_url=account["url"],
            published=to_time(item["created_at"]),
            text=plain_text(item["content"]),
            image=media.get("preview_url") or card.get("image"),
            video=media.get("url") if kind == "video" else "",
            link=card.get("url"),
        ))
    return posts


# ---------- PeerTube: videos, found through its public search engine ----------

async def peertube(client, topics):
    posts = []
    for topic in topics:
        data = await get_json(client, "https://sepiasearch.org/api/v1/search/videos", {
            "search": topic, "count": 20, "sort": "-publishedAt", "nsfw": "false",
            "startDate": web_time(days_ago(OLDEST_DAYS)),
        })
        for item in data["data"]:
            description = item.get("description") or ""
            language = (item.get("language") or {}).get("id")
            if language not in LANGUAGES or not mentions(topic, " ".join([item["name"], description, *(item.get("tags") or [])])):
                continue
            channel = item["channel"]
            # The search engine's own copy of the picture can't be shown on other sites, so use the video site's.
            picture = item.get("previewPath") or item.get("thumbnailPath")
            posts.append(make_post(
                "PeerTube", "video",
                url=item["url"],
                creator=f"{channel['displayName']} ({channel['host']})",
                creator_url=channel["url"],
                published=to_time(item["publishedAt"]),
                title=item["name"],
                text=plain_text(description, 180),
                image=f"https://{urlparse(item['url']).netloc}{picture}" if picture else "",
                player=item.get("embedUrl"),
            ))
    return posts


# ---------- Hacker News: links and discussions ----------

async def hacker_news(client, topics):
    posts = []
    for topic in topics:
        data = await get_json(client, "https://hn.algolia.com/api/v1/search_by_date", {
            "query": topic, "tags": "story", "hitsPerPage": 30, "restrictSearchableAttributes": "title",
            # At least 3 points, which keeps out most of the spam
            "numericFilters": f"points>=3,created_at_i>{int(days_ago(OLDEST_DAYS).timestamp())}",
        })
        for item in data["hits"]:
            if not mentions(topic, item["title"]):
                continue
            link = item.get("url") or ""
            comments = item.get("num_comments") or 0
            posts.append(make_post(
                "Hacker News", "post",
                url=f"https://news.ycombinator.com/item?id={item['objectID']}",
                creator=item["author"],
                creator_url=f"https://news.ycombinator.com/user?id={item['author']}",
                published=to_time(item["created_at"]),
                title=item["title"],
                text=f"{item['points']} points, {comments} {'comment' if comments == 1 else 'comments'}" + (f". Links to {urlparse(link).netloc}" if link else ""),
                link=link,
            ))
    return posts


# ---------- YouTube: videos, only when a key is set ----------

async def youtube(client, topics):
    data = await get_json(client, "https://www.googleapis.com/youtube/v3/search", {
        "key": os.environ["YOUTUBE_API_KEY"], "part": "snippet", "type": "video", "maxResults": 20,
        "q": "|".join(topics),  # | means "or", so any number of topics costs one search
        "order": "relevance", "safeSearch": "moderate", "relevanceLanguage": "en",
        "publishedAfter": web_time(days_ago(YOUTUBE_DAYS)),
    })
    posts = []
    for item in data["items"]:
        info, video_id = item["snippet"], item["id"]["videoId"]
        picture = info["thumbnails"].get("high") or info["thumbnails"]["default"]
        posts.append(make_post(
            "YouTube", "video",
            url=f"https://www.youtube.com/watch?v={video_id}",
            creator=html.unescape(info["channelTitle"]),
            creator_url=f"https://www.youtube.com/channel/{info['channelId']}",
            published=to_time(info["publishedAt"]),
            title=html.unescape(info["title"]),
            text=plain_text(info["description"], 180),
            image=picture["url"],
            player=f"https://www.youtube-nocookie.com/embed/{video_id}",
        ))
    return posts


# name, function, minutes an answer is kept, setting it needs
# YouTube gives 100 free searches a day, so its answers are kept much longer.
SOURCES = [
    ("YouTube", youtube, 60, "YOUTUBE_API_KEY"),
    ("Mastodon", mastodon, 3, None),
    ("PeerTube", peertube, 15, None),
    ("Hacker News", hacker_news, 5, None),
]
