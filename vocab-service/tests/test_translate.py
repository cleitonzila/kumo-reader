from kumo_vocab.models import Balloon, Box, PageResult
from kumo_vocab.translate import (
    FakeTranslator,
    build_prompt,
    clean_output,
    greedy,
    translate_balloons,
)


def test_prompt_uses_previous_two_balloons_and_page_context():
    msgs, ctx = build_prompt(["a", "b", "c", "d"], index=3, done=["A", "B", "C"])
    assert msgs == [
        {"role": "user", "content": "b"},
        {"role": "assistant", "content": "B"},
        {"role": "user", "content": "c"},
        {"role": "assistant", "content": "C"},
        {"role": "user", "content": "d"},
    ]
    assert ctx == "Manga dialogue (speech balloons, reading order): a / b / c / d"


def test_first_balloon_has_no_history():
    msgs, _ = build_prompt(["a", "b"], index=0, done=[])
    assert msgs == [{"role": "user", "content": "a"}]


def test_output_is_cut_at_the_next_special_token():
    assert clean_output(" The house went boom.<|plamo:op|>x") == "The house went boom."


def test_empty_texts_skip_the_model():
    t = FakeTranslator()
    assert t.translate(["", "家"]) == ["", "EN: 家"] and t.calls == 1


def _page(*texts):
    box = Box(x=0, y=0, w=1, h=1)
    balloons = [Balloon(id=f"b{i}", box=box, vertical=True, text=t) for i, t in enumerate(texts)]
    return PageResult(page_hash="h", width=1, height=1, balloons=balloons, words=[])


def test_translate_balloons_keys_by_id_and_skips_empty():
    t = FakeTranslator()
    assert translate_balloons(_page("家", "", "雨"), t) == {"b0": "EN: 家", "b2": "EN: 雨"}


def test_empty_model_output_is_not_kept():
    class Blank(FakeTranslator):
        def _one(self, texts, index, done):
            self.calls += 1
            return "" if texts[index] == "家" else f"EN: {texts[index]}"

    assert translate_balloons(_page("家", "雨"), Blank()) == {"b1": "EN: 雨"}


class _Counter:
    """A model that always predicts the next of a fixed token sequence, and records its inputs."""

    def __init__(self, seq):
        self.seq, self.inputs = seq, []

    def __call__(self, input_ids, past_key_values, use_cache):
        from types import SimpleNamespace

        import torch

        self.inputs.append((input_ids.tolist(), past_key_values))
        step = len(self.inputs) - 1
        logits = torch.zeros(1, input_ids.shape[1], 10)
        logits[0, -1, self.seq[step]] = 1.0
        return SimpleNamespace(logits=logits, past_key_values=f"cache{step}")


def test_greedy_feeds_one_token_with_the_cache_and_stops_at_eos():
    import torch

    model = _Counter([5, 6, 1])
    assert greedy(model, torch.tensor([[2, 3]]), eos={1}) == [5, 6]
    assert model.inputs == [([[2, 3]], None), ([[5]], "cache0"), ([[6]], "cache1")]


def test_greedy_stops_at_max_tokens():
    import torch

    assert greedy(_Counter([4] * 10), torch.tensor([[2]]), eos={1}, max_tokens=3) == [4, 4, 4]
