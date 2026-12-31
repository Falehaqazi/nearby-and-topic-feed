# Topic feed: one topic, many platforms

Type a topic or a few tags ("latest AI updates, #robotics") and scroll one feed of recent videos,
images and posts from different platforms. Every card names the creator and the platform, says when
it was published, and links to the original.

## Run it

You need Python 3.11 or newer. No key is needed.

Windows:

```
cd topic-feed
py -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python -m uvicorn app.main:app
```

Mac or Linux:

```
cd topic-feed
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -m uvicorn app.main:app
```

Then open http://localhost:8000.

To run the tests, install `requirements-dev.txt` the same way and run `python -m pytest`.

### Adding YouTube (optional)

1. In the Google Cloud console, make a project, turn on **YouTube Data API v3** and create an API key.
2. Copy `.env.example` to `.env` and put the key after `YOUTUBE_API_KEY=`.
3. Restart the app. Never commit `.env`.

## Try this

1. Search `latest AI updates`. The app reads it as the topic "AI".
2. Type `+robotics` to add a second topic. The feed reloads.
3. Press **AI ×** to remove the first one.
4. Filter to one platform, or press **Newest first**.
5. Press **Play video** on a video card.

## Where the posts come from

| Platform | What it gives | Access |
|---|---|---|
| Mastodon | images and videos with their text | Public hashtag timeline, no key. 300 calls per 5 minutes. |
| PeerTube | videos | Its public search engine, Sepia Search, no key |
| Hacker News | links and discussions | Public search API, no key. 10,000 calls an hour. |
| YouTube | videos | Official API, free key. 100 searches a day, so answers are kept for an hour. |

Left out on purpose:

- **Bluesky:** its documentation says search is public, but on 31 December 2026 the documented address refused it (error 403).
- **Instagram and Facebook:** searching public posts needs Meta to review and approve the app first.

## Files

- `app/topics.py` turns the sentence into topics
- `app/sources.py` has one function for each platform, all returning the same shape
- `app/feed.py` asks them all at once, keeps answers for a while, and blends the results
- `app/main.py` is the web server
- `static/` is the page

## What it does not do yet

- Mastodon is searched by hashtag only, and only posts with a picture or a video are shown.
- Slurs are filtered with a very short word list. There is no other moderation.
- Some PeerTube channels are copies of someone's YouTube channel. The card shows the channel that posted it there.
- English and Hindi posts only, when the author has set a language.
- No sign-in, saved topics or endless scrolling. A feed holds what each platform returned, usually up to about 80 posts.
- Answers are kept in memory, so they are lost on a restart and not shared between two servers.
