"""User configuration in vocab-config.json."""

import logging
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field, ValidationError

log = logging.getLogger("kumo_vocab")


class VocabConfig(BaseModel):
    """The keys of the shared file that this service reads; the app owns the others."""

    model_config = ConfigDict(extra="ignore")
    service_port: int = 8766  # manual runs only: the app always passes --port
    stoplist: list[str] = Field(default_factory=list)
    jlpt_path: Path | None = None

    @classmethod
    def load(cls, path: Path) -> "VocabConfig":
        try:
            return cls.model_validate_json(path.read_text(encoding="utf-8"))
        except FileNotFoundError:
            return cls()
        except (OSError, ValueError, ValidationError) as e:
            log.warning("ignoring invalid config %s: %s", path, e)
            return cls()
