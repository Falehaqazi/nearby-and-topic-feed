"""Turns what the person typed into a short list of topics.

"latest AI updates, #robotics" becomes ["AI", "robotics"].
"""
import re

MAX_TOPICS = 3  # each topic costs one call per source, so keep it small

# Words that describe the request, not the topic.
FILLER = {
    "a", "about", "and", "any", "content", "feed", "find", "for", "from", "get", "give", "in", "latest", "me",
    "new", "newest", "news", "of", "on", "posts", "recent", "show", "some", "stuff", "the", "today", "trending",
    "update", "updates", "videos", "what's", "whats", "with",
}


def read_topics(text: str) -> list[str]:
    topics = []
    # "#ai #robotics" and "ai, robotics" are both lists
    for part in re.split(r"[,;\n]|\s(?=#)", text[:200]):
        words = [word for word in re.findall(r"[\w'+.&-]+", part) if word.lower() not in FILLER]
        topic = " ".join(words).strip(" .-'&")
        if topic and topic.lower() not in [t.lower() for t in topics]:
            topics.append(topic)
    return topics[:MAX_TOPICS]


def mentions(topic: str, text: str) -> bool:
    """True if every word of the topic is in the text as a whole word.

    Without this, a search for "AI" also returns "airlines".
    """
    return all(re.search(rf"(?<!\w){re.escape(word)}(?!\w)", text, re.IGNORECASE) for word in topic.split())
