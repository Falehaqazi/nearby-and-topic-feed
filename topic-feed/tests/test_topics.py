from app.topics import mentions, read_topics


def test_the_example_from_the_brief():
    assert read_topics("latest AI updates") == ["AI"]


def test_lists_and_tags():
    assert read_topics("machine learning, #robotics") == ["machine learning", "robotics"]
    assert read_topics("#ai #space") == ["ai", "space"]


def test_repeats_are_dropped_and_the_list_is_short():
    assert read_topics("AI, ai, space, cricket, food") == ["AI", "space", "cricket"]


def test_nothing_useful():
    assert read_topics("the latest news") == []
    assert read_topics("  ,, ") == []


def test_whole_words_only():
    assert mentions("AI", "Is AI useful?")
    assert not mentions("AI", "Can airlines cancel?")
    assert mentions("machine learning", "Learning about a machine")
    assert mentions("C++", "Modern C++ tips")
