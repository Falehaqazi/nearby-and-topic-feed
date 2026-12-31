import asyncio
from datetime import datetime, timedelta, timezone

import httpx

from app import feed
from app.sources import make_post, plain_text

NOW = datetime.now(timezone.utc)


def toot(number, **changes):
    post = {
        "url": f"https://social.test/@sample{number}/{number}", "created_at": (NOW - timedelta(minutes=number)).isoformat(),
        "sensitive": False, "in_reply_to_id": None, "language": "en", "content": f"<p>Sample post {number} &amp; more</p>",
        "account": {"display_name": f"Sample {number}", "username": f"sample{number}", "acct": f"sample{number}@social.test", "url": f"https://social.test/@sample{number}"},
        "media_attachments": [], "card": None,
    }
    return {**post, **changes}


def video(number, name="A sample AI video"):
    return {
        "name": f"{name} {number}", "description": "Made up", "tags": [], "language": {"id": "en"}, "url": f"https://tube.test/w/{number}",
        "publishedAt": (NOW - timedelta(days=number)).isoformat(), "previewPath": "/p.jpg", "embedUrl": f"https://tube.test/e/{number}",
        "channel": {"displayName": f"Sample channel {number}", "host": "tube.test", "url": "https://tube.test/c"},
    }


def story(number, title="Sample AI story"):
    return {"title": f"{title} {number}", "url": "https://news.test/a", "author": f"writer{number}", "points": 5, "num_comments": None,
            "objectID": str(number), "created_at": (NOW - timedelta(hours=number)).isoformat()}


def build(platforms, topics=("AI",)):
    async def go():
        async with platforms.client() as client:
            return await feed.build_feed(client, list(topics))
    return asyncio.run(go())


def fill(platforms):
    platforms["mastodon"] = [toot(n) for n in range(1, 6)]
    platforms["sepiasearch"] = {"data": [video(1), video(2)]}
    platforms["algolia"] = {"hits": [story(1)]}


def test_platforms_take_turns(platforms):
    fill(platforms)
    answer = build(platforms)
    assert [post["platform"] for post in answer["posts"][:4]] == ["Mastodon", "PeerTube", "Hacker News", "Mastodon"]
    assert len(answer["posts"]) == 8


def test_every_post_says_who_where_and_when(platforms):
    fill(platforms)
    for post in build(platforms)["posts"]:
        assert post["creator"] and post["platform"] and post["published"] and post["url"].startswith("https://")


def test_one_broken_platform_does_not_empty_the_feed(platforms):
    fill(platforms)
    platforms["mastodon"] = httpx.Response(429)
    platforms["algolia"] = httpx.ConnectTimeout("slow")
    answer = build(platforms)
    assert {post["platform"] for post in answer["posts"]} == {"PeerTube"}
    problems = {source["name"]: source["problem"] for source in answer["sources"]}
    assert problems["Mastodon"] == "asked us to slow down"
    assert problems["Hacker News"] == "took too long to answer"


def test_a_changed_format_is_a_problem_not_a_crash(platforms):
    fill(platforms)
    platforms["sepiasearch"] = {"something": "new"}
    problems = {source["name"]: source["problem"] for source in build(platforms)["sources"]}
    assert problems["PeerTube"] == "sent an answer we couldn't read"


def test_the_same_topic_is_answered_from_memory(platforms):
    fill(platforms)
    build(platforms)
    build(platforms, ["ai"])
    assert len(platforms.calls) == 3


def test_a_new_topic_makes_new_calls(platforms):
    fill(platforms)
    build(platforms)
    build(platforms, ["space"])
    assert len(platforms.calls) == 6


def test_after_a_failure_the_last_good_posts_stay(platforms):
    fill(platforms)
    build(platforms)
    for answer in feed.saved.values():
        answer["at"] -= 3600  # an hour later
    platforms["mastodon"] = httpx.Response(503)
    answer = build(platforms)
    source = next(s for s in answer["sources"] if s["name"] == "Mastodon")
    assert source["count"] == 5 and "503" in source["problem"]


def test_unwanted_posts_are_left_out(platforms):
    fill(platforms)
    platforms["mastodon"] = [toot(1, sensitive=True), toot(2, in_reply_to_id="9"), toot(3, language="it"), toot(4)]
    platforms["algolia"] = {"hits": [story(1, title="Can airlines cancel")]}
    answer = build(platforms)
    assert [p["creator"] for p in answer["posts"] if p["platform"] == "Mastodon"] == ["Sample 4 (@sample4@social.test)"]
    assert not [p for p in answer["posts"] if p["platform"] == "Hacker News"]


def test_one_account_can_not_fill_the_feed():
    posts = [make_post("X", "post", f"https://x.test/{n}", "Busy bot", NOW, text=f"post {n}") for n in range(9)]
    assert len(feed.tidy(posts)) == 2


def test_slurs_are_left_out():
    posts = [make_post("X", "post", "https://x.test/1", "A", NOW, title="A retarded headline"), make_post("X", "post", "https://x.test/2", "B", NOW, title="Fine")]
    assert [post["title"] for post in feed.tidy(posts)] == ["Fine"]


def test_automatic_accounts_are_left_out(platforms):
    bot = toot(1)
    bot["account"]["bot"] = True
    platforms["mastodon"] = [bot, toot(2)]
    assert len([p for p in build(platforms)["posts"] if p["platform"] == "Mastodon"]) == 1


def test_only_https_links_are_kept():
    post = make_post("X", "post", "javascript:alert(1)", "Someone", NOW, link="http://plain.test", player="data:text/html,x")
    assert post["url"] == post["link"] == post["player"] == ""
    assert feed.tidy([post]) == []


def test_html_is_removed():
    assert plain_text("<p>One<br>two</p><p>3 &lt; 4</p>") == "One two 3 < 4"


def test_youtube_is_reported_as_off_without_a_key(platforms):
    fill(platforms)
    problems = {source["name"]: source["problem"] for source in build(platforms)["sources"]}
    assert problems["YouTube"].startswith("off")


def test_youtube_with_a_key(platforms, monkeypatch):
    # The shape follows Google's documentation. This has not been run against the real service.
    monkeypatch.setenv("YOUTUBE_API_KEY", "not-a-real-key")
    fill(platforms)
    platforms["googleapis"] = {"items": [{"id": {"videoId": "abc"}, "snippet": {
        "title": "Sample &amp; test", "channelTitle": "Sample channel", "channelId": "c1", "description": "Made up",
        "publishedAt": "2026-12-30T10:00:00Z", "thumbnails": {"default": {"url": "https://img.test/a.jpg"}}}}]}
    first = build(platforms, ["AI", "space"])["posts"][0]
    assert first["platform"] == "YouTube" and first["title"] == "Sample & test"
    assert first["player"] == "https://www.youtube-nocookie.com/embed/abc"
    asked = [call.url.params["q"] for call in platforms.calls if "googleapis" in call.url.host]
    assert asked == ["AI|space"]  # one search, however many topics
