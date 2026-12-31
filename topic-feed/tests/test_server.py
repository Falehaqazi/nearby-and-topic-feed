from fastapi.testclient import TestClient

from app.main import app


def test_the_page_opens():
    with TestClient(app) as browser:
        page = browser.get("/")
        assert page.status_code == 200 and "Topic feed" in page.text


def test_an_empty_topic_gets_a_clear_message():
    with TestClient(app) as browser:
        answer = browser.get("/api/feed", params={"q": "the latest news"})
        assert answer.status_code == 400 and "at least one topic" in answer.json()["detail"]


def test_a_very_long_topic_is_refused():
    with TestClient(app) as browser:
        assert browser.get("/api/feed", params={"q": "x" * 500}).status_code == 422
