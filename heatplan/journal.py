"""Dagboken: varje automatisk åtgärd loggas med orsak och (när det går) Ångra."""

from __future__ import annotations

import json
import uuid
from dataclasses import asdict, dataclass, field
from datetime import datetime
from pathlib import Path


@dataclass
class Entry:
    time: str  # ISO 8601
    text: str
    who: str
    kind: str = "info"
    can_undo: bool = False
    undone: bool = False
    data: dict = field(default_factory=dict)
    id: str = field(default_factory=lambda: uuid.uuid4().hex[:10])

    def as_panel(self) -> dict:
        t = datetime.fromisoformat(self.time)
        return {
            "id": self.id,
            "t": t.strftime("%H:%M"),
            "date": t.date().isoformat(),
            "text": self.text,
            "who": self.who,
            "canUndo": self.can_undo and not self.undone,
            "undone": self.undone,
            "kind": self.kind,
        }


class Journal:
    def __init__(self, path: str | Path | None = None, max_entries: int = 500):
        self.path = Path(path) if path else None
        self.max_entries = max_entries
        self.entries: list[Entry] = []
        self._reload()

    def _reload(self) -> None:
        """Läs om filen: flera appar (värmen, poolen) skriver i samma dagbok."""
        if self.path and self.path.exists():
            try:
                raw = json.loads(self.path.read_text(encoding="utf-8"))
                self.entries = [Entry(**e) for e in raw]
            except (ValueError, TypeError):
                pass

    def add(self, when: datetime, text: str, who: str, kind: str = "info", can_undo: bool = False, **data) -> Entry:
        self._reload()
        e = Entry(time=when.isoformat(timespec="seconds"), text=text, who=who, kind=kind, can_undo=can_undo, data=data)
        self.entries.append(e)
        self.entries = self.entries[-self.max_entries :]
        self._save()
        return e

    def get(self, entry_id: str) -> Entry | None:
        self._reload()
        return next((e for e in self.entries if e.id == entry_id), None)

    def mark_undone(self, entry_id: str) -> Entry | None:
        e = self.get(entry_id)
        if e:
            e.undone = True
            self._save()
        return e

    def for_day(self, day: str) -> list[Entry]:
        self._reload()
        return [e for e in self.entries if e.time[:10] == day]

    def _save(self) -> None:
        if not self.path:
            return
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps([asdict(e) for e in self.entries], ensure_ascii=False, indent=1), encoding="utf-8")
        tmp.replace(self.path)
