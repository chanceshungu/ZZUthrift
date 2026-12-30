"""Live notifications over WebSockets.

Exchange a bearer token at POST /auth/ws-ticket, then connect once at
/ws?ticket=<opaque>. The server pushes small
JSON events; the client decides what to refresh:

    {"type": "message", "conversation_id": 3, "message": {...MessageOut}}
    {"type": "unread", "unread": 2}

Design notes:
- Connections are held in-process. That's correct for a single backend
  instance (Railway/Render/Fly starter tiers). If you scale to multiple
  instances later, swap ConnectionManager's internals for a Redis pub/sub
  fan-out and move ticket consumption to a shared atomic store.
- The frontend still keeps a slow polling fallback, so a dropped socket
  degrades gracefully instead of silently losing messages.
"""

import asyncio
import hashlib
import json
import secrets
from collections import OrderedDict, defaultdict
from threading import Lock
from time import monotonic, time

from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect

from .auth import AccessGrant, enforce_trusted_origin
from .database import SessionLocal
from .models import Conversation
from .profile_privacy import blocked_between

router = APIRouter(tags=["realtime"])


# Ticket issuance runs on the HTTP threadpool, consumption on the event loop.
# Keep only digests and protect both operations in this single-worker service.
TICKET_TTL = 30
MAX_TICKETS = 4096
_tickets: OrderedDict[bytes, tuple[float, AccessGrant]] = OrderedDict()
_ticket_lock = Lock()


def issue_ticket(grant: AccessGrant) -> str:
    ticket = secrets.token_urlsafe(32)
    with _ticket_lock:
        now = monotonic()
        while _tickets and (next(iter(_tickets.values()))[0] <= now or len(_tickets) >= MAX_TICKETS):
            _tickets.popitem(last=False)
        _tickets[hashlib.sha256(ticket.encode()).digest()] = (now + TICKET_TTL, grant)
    return ticket


def consume_ticket(ticket: str) -> AccessGrant | None:
    if not ticket or len(ticket) > 64:
        return None
    digest = hashlib.sha256(ticket.encode()).digest()
    with _ticket_lock:
        entry = _tickets.pop(digest, None)
    if not entry or entry[0] <= monotonic():
        return None
    return entry[1]


class ConnectionManager:
    def __init__(self):
        self._sockets: dict[int, dict[WebSocket, int]] = defaultdict(dict)
        self._loop: asyncio.AbstractEventLoop | None = None

    def register_loop(self, loop: asyncio.AbstractEventLoop):
        self._loop = loop

    async def connect(self, grant: AccessGrant, ws: WebSocket):
        await ws.accept()
        self._sockets[grant.user_id][ws] = grant.session_id

    def disconnect(self, user_id: int, ws: WebSocket):
        sockets = self._sockets.get(user_id, {})
        sockets.pop(ws, None)
        if not sockets:
            self._sockets.pop(user_id, None)

    async def close_session(self, user_id: int, session_id: int):
        for ws, sid in list(self._sockets.get(user_id, {}).items()):
            if sid == session_id:
                self.disconnect(user_id, ws)
                try:
                    await ws.close(code=4401)
                except (RuntimeError, WebSocketDisconnect):
                    pass  # The tab closed during logout.

    async def _send(self, user_id: int, payload: dict):
        dead = []
        for ws in list(self._sockets.get(user_id, {})):
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.disconnect(user_id, ws)

    def send_threadsafe(self, user_id: int, payload: dict):
        """Callable from sync route handlers (which run in a threadpool)."""
        if self._loop and self._sockets.get(user_id):
            asyncio.run_coroutine_threadsafe(self._send(user_id, payload), self._loop)


manager = ConnectionManager()


@router.websocket("/ws")
async def websocket_endpoint(ws: WebSocket, ticket: str = ""):
    # Uvicorn logs the ASGI query on accept/reject even with access_log=False.
    # FastAPI already extracted the ticket, so discard it before the handshake.
    ws.scope["query_string"] = b""
    try:
        enforce_trusted_origin(ws)
    except HTTPException:
        await ws.close(code=4403)
        return
    grant = consume_ticket(ticket)
    if not grant:
        await ws.close(code=4401)
        return
    with SessionLocal() as db:
        expires_at = grant.session_deadline(db)
    if expires_at is None:
        await ws.close(code=4401)
        return
    user_id = grant.user_id
    manager.register_loop(asyncio.get_running_loop())
    await manager.connect(grant, ws)
    try:
        while True:
            seconds_left = expires_at - time()
            if seconds_left <= 0:
                await ws.close(code=4401)
                break
            raw = await asyncio.wait_for(ws.receive_text(), timeout=seconds_left)
            try:
                payload = json.loads(raw)
            except (json.JSONDecodeError, TypeError):
                continue
            if isinstance(payload, dict) and payload.get("type") == "typing":
                with SessionLocal() as db:
                    convo = db.get(Conversation, payload.get("conversation_id"))
                    if (
                        convo and user_id in (convo.buyer_id, convo.seller_id)
                        and not blocked_between(db, convo.buyer_id, convo.seller_id)
                    ):
                        recipient = convo.seller_id if user_id == convo.buyer_id else convo.buyer_id
                        await manager._send(recipient, {
                            "type": "typing", "conversation_id": convo.id,
                            "user_id": user_id, "typing": bool(payload.get("typing")),
                        })
    except TimeoutError:
        await ws.close(code=4401)
    except WebSocketDisconnect:
        pass
    finally:
        manager.disconnect(user_id, ws)
