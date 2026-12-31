"""Asks every platform at the same time and blends the answers into one feed."""
import asyncio
import logging
import os
import time
from collections import defaultdict

from .sources import SOURCES, SourceError
from .topics import has_slur

PER_CREATOR = 2             # one busy account must not fill the feed
RETRY_AFTER_SECONDS = 60    # don't ask a failing platform again before this
MAX_SAVED = 500             # answers kept in memory

saved = {}                          # (platform, topics) -> {"at", "posts", "error"}
locks = defaultdict(asyncio.Lock)   # so ten people asking together cause one call, not ten


async def ask(client, name, function, keep_minutes, topics):
    """One platform's posts, from memory if they are recent enough."""
    key = (name, tuple(topic.lower() for topic in topics))
    async with locks[key]:
        old = saved.get(key)
        if old:
            keep = RETRY_AFTER_SECONDS if old["error"] else keep_minutes * 60
            if time.time() - old["at"] < keep:
                return old

        try:
            answer = {"at": time.time(), "posts": await function(client, topics), "error": ""}
        except SourceError as problem:
            answer = {"at": time.time(), "posts": [], "error": str(problem)}
        except (KeyError, TypeError, ValueError, IndexError):
            # The platform changed its format. The others must still work.
            logging.exception("%s sent something unexpected", name)
            answer = {"at": time.time(), "posts": [], "error": "sent an answer we couldn't read"}

        # On a failure, keep showing the last good posts.
        if answer["error"] and old and old["posts"]:
            answer["posts"] = old["posts"]
        if len(saved) >= MAX_SAVED:
            oldest = min(saved, key=lambda k: saved[k]["at"])
            del saved[oldest]
            locks.pop(oldest, None)
        saved[key] = answer
        return answer


def tidy(posts):
    """Newest first, no repeats, no slurs, and at most two posts from one creator."""
    kept, seen, by_creator = [], set(), defaultdict(int)
    for post in sorted(posts, key=lambda p: p["published"], reverse=True):
        words = (post["title"] or post["text"]).lower()[:100]
        if not post["url"] or post["url"] in seen or words in seen or by_creator[post["creator"]] >= PER_CREATOR:
            continue
        if has_slur(f"{post['title']} {post['text']}"):
            continue
        seen.update({post["url"], words})
        by_creator[post["creator"]] += 1
        kept.append(post)
    return kept


def take_turns(lists):
    """First post of each platform, then the second of each, and so on.

    Sorting everything by time alone would show only Mastodon, because it gets
    new posts every minute and the video sites every few hours.
    """
    blended = []
    for position in range(max(map(len, lists), default=0)):
        blended += [posts[position] for posts in lists if position < len(posts)]
    return blended


async def build_feed(client, topics):
    active = [source for source in SOURCES if not source[3] or os.getenv(source[3])]
    answers = await asyncio.gather(*(ask(client, name, function, keep, topics) for name, function, keep, _ in active))

    lists, report = [], []
    for (name, *_), answer in zip(active, answers):
        posts = tidy(answer["posts"])
        lists.append(posts)
        report.append({"name": name, "count": len(posts), "problem": answer["error"], "fetched_at": answer["at"]})
    for name, _, _, setting in SOURCES:
        if setting and not os.getenv(setting):
            report.append({"name": name, "count": 0, "problem": "off, because no key is set", "fetched_at": None})
    return {"topics": topics, "posts": take_turns(lists), "sources": report}
