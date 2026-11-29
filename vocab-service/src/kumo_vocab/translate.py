"""Offline English translation of balloon text with PLaMo 3 Translate 0.8B (MLX or PyTorch).

Built with PLaMo (PLaMo Community License).
"""

import threading
from pathlib import Path
from typing import Protocol

from .downloads import PLAMO_MODELS, ensure_translation_model, translation_backend
from .models import PageResult

CONTEXT_PREFIX = "Manga dialogue (speech balloons, reading order): "
HISTORY = 2  # previous balloons given as translated examples
MAX_TOKENS = 200


class Translator(Protocol):
    revision: str

    def translate(self, texts: list[str]) -> list[str]: ...


def build_prompt(texts: list[str], index: int, done: list[str]) -> tuple[list[dict], str]:
    """Chat turns for texts[index]: the previous balloons with their translations, then it."""
    msgs: list[dict] = []
    for j in range(max(0, index - HISTORY), index):
        msgs += [{"role": "user", "content": texts[j]}, {"role": "assistant", "content": done[j]}]
    msgs.append({"role": "user", "content": texts[index]})
    return msgs, CONTEXT_PREFIX + " / ".join(texts)


def chat_prompt(tokenizer, texts: list[str], index: int, done: list[str]) -> str:
    msgs, ctx = build_prompt(texts, index, done)
    return tokenizer.apply_chat_template(
        msgs,
        source_lang="ja",
        target_lang="en",
        context=ctx,
        add_generation_prompt=True,
        tokenize=False,
    )


def greedy(model, ids, eos: set[int], max_tokens: int = MAX_TOKENS) -> list[int]:
    """Greedy decoding with the KV cache, calling the model directly: transformers 5's
    `generate` drops the cache of PLaMo's model code (written for 4.x) and the output loops."""
    import torch

    out: list[int] = []
    past, x = None, ids
    with torch.inference_mode():
        for _ in range(max_tokens):
            r = model(input_ids=x, past_key_values=past, use_cache=True)
            past = r.past_key_values
            nxt = int(r.logits[0, -1].argmax())
            if nxt in eos:
                break
            out.append(nxt)
            x = torch.tensor([[nxt]])
    return out


def clean_output(text: str) -> str:
    return text.split("<|plamo:")[0].strip()


class _Sequential:
    def translate(self, texts: list[str]) -> list[str]:
        idx = [i for i, t in enumerate(texts) if t.strip()]
        src = [texts[i] for i in idx]
        done: list[str] = []
        for k in range(len(src)):
            done.append(self._one(src, k, done))
        out = [""] * len(texts)
        for i, text in zip(idx, done, strict=True):
            out[i] = text
        return out

    def _one(self, texts: list[str], index: int, done: list[str]) -> str:
        raise NotImplementedError


class FakeTranslator(_Sequential):
    revision = "fake"

    def __init__(self) -> None:
        self.calls = 0

    def _one(self, texts: list[str], index: int, done: list[str]) -> str:
        self.calls += 1
        return f"EN: {texts[index]}"


class PlamoTranslator(_Sequential):
    """MLX build, Apple Silicon."""

    revision = PLAMO_MODELS["mlx"][1]

    def __init__(self, model_dir: Path):
        from mlx_lm import load
        from mlx_lm.sample_utils import make_sampler

        self._model, self._tok = load(
            str(model_dir), trust_remote_code=True, tokenizer_config={"trust_remote_code": True}
        )
        self._sampler = make_sampler(temp=0.0)
        # MLX generation is not re-entrant. The gate already serializes the service's
        # callers; this also covers any call made outside it.
        self._lock = threading.Lock()

    def _one(self, texts: list[str], index: int, done: list[str]) -> str:
        from mlx_lm import generate

        prompt = chat_prompt(self._tok, texts, index, done)
        with self._lock:
            out = generate(
                self._model, self._tok, prompt=prompt, max_tokens=MAX_TOKENS, sampler=self._sampler
            )
        return clean_output(out)


class TorchPlamoTranslator(_Sequential):
    """PyTorch build on the CPU, for every machine without MLX."""

    revision = PLAMO_MODELS["torch"][1]

    def __init__(self, model_dir: Path):
        import torch
        from transformers import AutoModelForCausalLM, AutoTokenizer

        self._tok = AutoTokenizer.from_pretrained(model_dir, trust_remote_code=True)
        # float32: bfloat16 is much slower on CPUs without native support for it.
        self._model = AutoModelForCausalLM.from_pretrained(
            model_dir, trust_remote_code=True, dtype=torch.float32
        ).eval()
        eos = self._model.generation_config.eos_token_id
        self._eos = {self._tok.eos_token_id, *(eos if isinstance(eos, list) else [eos])} - {None}
        self._lock = threading.Lock()

    def _one(self, texts: list[str], index: int, done: list[str]) -> str:
        prompt = chat_prompt(self._tok, texts, index, done)
        ids = self._tok(prompt, return_tensors="pt", add_special_tokens=False).input_ids
        with self._lock:
            out = greedy(self._model, ids, self._eos)
        return clean_output(self._tok.decode(out))


def translate_balloons(page: PageResult, translator: Translator) -> dict[str, str]:
    outs = translator.translate([b.text for b in page.balloons])
    return {b.id: o for b, o in zip(page.balloons, outs, strict=True) if b.text.strip() and o}


def load_translator(data_dir: Path) -> Translator:
    model_dir = ensure_translation_model(data_dir)
    if translation_backend() == "mlx":
        return PlamoTranslator(model_dir)
    return TorchPlamoTranslator(model_dir)
