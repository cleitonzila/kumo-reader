"""The bundle of replaceable parts the pipeline runs on."""

from dataclasses import dataclass

from .config import VocabConfig
from .detect import Detector
from .dictionary import Dictionary
from .jlpt import BUNDLED_JLPT, JlptList
from .tokenize import Tokenizer


@dataclass
class Engine:
    detector: Detector
    tokenizer: Tokenizer
    dictionary: Dictionary
    jlpt: JlptList


def load_engine(config: VocabConfig, detector: Detector | None = None) -> Engine:
    """The engine for `config`; without `detector`, the real one (loads the OCR models)."""
    if detector is None:
        from .detect import MokuroDetector

        detector = MokuroDetector()
    jlpt = JlptList.load(config.jlpt_path or BUNDLED_JLPT)
    return Engine(detector, Tokenizer(config.stoplist), Dictionary(), jlpt)
