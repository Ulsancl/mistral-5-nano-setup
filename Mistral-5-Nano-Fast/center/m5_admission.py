"""Fair, non-preemptive admission for the single-slot M5 code server."""
from __future__ import annotations
import select
import socket
import threading
import time
from contextlib import contextmanager


class ClientGone(Exception):
    """A trusted streaming client closed before it owned the model."""


def gone(client):
    if client is None:
        return False
    try:
        ready, _, bad = select.select([client], [], [client], 0)
        if bad:
            return True
        # A pipelined request belongs to http.server. Do not consume it.
        return bool(ready) and not client.recv(1, socket.MSG_PEEK)
    except (BlockingIOError, InterruptedError):
        return False
    except (OSError, ValueError):
        return True


class GenerationQueue:
    """Preserve FIFO per class. An older queued job may be passed once."""
    def __init__(self):
        self.cv = threading.Condition()
        self.owner = None
        self.pending = []
        self.total = self.advanced = self.withdrawn = self.peak = 0
        self.wait_s = 0.0

    def _next(self):
        first = self.pending[0]
        if first[0] or first[1]:
            return first
        return next((item for item in self.pending if item[0]), first)

    def sample(self):
        with self.cv:
            return dict(waiting=len(self.pending), serving=self.owner is not None,
                        peak=self.peak, completed=self.total, advanced=self.advanced,
                        withdrawn=self.withdrawn, waitMs=round(self.wait_s * 1000.0, 2))

    @contextmanager
    def enter(self, interactive, client=None):
        begin = time.monotonic()
        ticket = [bool(interactive), False, object()]
        with self.cv:
            self.pending.append(ticket)
            self.peak = max(self.peak, len(self.pending) - int(self.owner is None))
            try:
                while True:
                    if gone(client):
                        raise ClientGone
                    if self.owner is None and self._next() is ticket:
                        break
                    self.cv.wait(.2 if client is not None else None)
                idx = self.pending.index(ticket)
                if idx:
                    self.advanced += 1
                    for older in self.pending[:idx]:
                        older[1] = True
                self.pending.pop(idx)
                self.owner = ticket
                elapsed = time.monotonic() - begin
                self.wait_s += elapsed
            except BaseException:
                if ticket in self.pending:
                    self.pending.remove(ticket)
                if self.owner is ticket:
                    self.owner = None
                self.withdrawn += 1
                self.cv.notify_all()
                raise
        try:
            yield elapsed
        finally:
            with self.cv:
                self.owner = None
                self.total += 1
                self.cv.notify_all()
