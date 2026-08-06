"""Live notifications over WebSockets.

One socket per signed-in tab at /ws?token=<jwt>. The server pushes small
JSON events; the client decides what to refresh:

    {"type": "message", "conversation_id": 3, "message": {...MessageOut}}
    {"type": "unread", "unread": 2}

Design notes:
- Connections are held in-process. That's correct for a single backend
  instance (Railway/Render/Fly starter tiers). If you scale to multiple
  instances later, swap ConnectionManager's internals for a Redis pub/sub
  fan-out — the send_* call sites don't change.
- The frontend still keeps a slow polling fallback, so a dropped socket
  degrades gracefully instead of silently losing messages.
"""

import asyncio
import json
from collections import defaultdict
from datetime import UTC, datetime

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from .auth import decode_token_details
from .database import SessionLocal
from .models import AuthSession, Conversation

router = APIRouter(tags=["realtime"])


class ConnectionManager:
    def __init__(self):
        self._sockets: dict[int, set[WebSocket]] = defaultdict(set)
        self._loop: asyncio.AbstractEventLoop | None = None

    def register_loop(self, loop: asyncio.AbstractEventLoop):
        self._loop = loop

    async def connect(self, user_id: int, ws: WebSocket):
        await ws.accept()
        self._sockets[user_id].add(ws)

    def disconnect(self, user_id: int, ws: WebSocket):
        self._sockets[user_id].discard(ws)

    async def _send(self, user_id: int, payload: dict):
        dead = []
        for ws in self._sockets.get(user_id, set()):
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self._sockets[user_id].discard(ws)

    def send_threadsafe(self, user_id: int, payload: dict):
        """Callable from sync route handlers (which run in a threadpool)."""
        if self._loop and self._sockets.get(user_id):
            asyncio.run_coroutine_threadsafe(self._send(user_id, payload), self._loop)


manager = ConnectionManager()


@router.websocket("/ws")
async def websocket_endpoint(ws: WebSocket, token: str = ""):
    details = decode_token_details(token)
    if not details:
        await ws.close(code=4401)
        return
    user_id, session_id, expires_at = details
    with SessionLocal() as db:
        session = db.get(AuthSession, session_id)
        if not session or session.revoked or session.user_id != user_id:
            await ws.close(code=4401)
            return
    manager.register_loop(asyncio.get_running_loop())
    await manager.connect(user_id, ws)
    try:
        while True:
            # We don't act on client frames yet; reading keeps the socket
            # alive and lets us notice disconnects promptly.
            seconds_left = expires_at - int(datetime.now(UTC).timestamp())
            if seconds_left <= 0:
                await ws.close(code=4401)
                break
            raw = await asyncio.wait_for(ws.receive_text(), timeout=seconds_left)
            try:
                payload = json.loads(raw)
            except (json.JSONDecodeError, TypeError):
                continue
            if payload.get("type") == "typing":
                with SessionLocal() as db:
                    convo = db.get(Conversation, payload.get("conversation_id"))
                    if convo and user_id in (convo.buyer_id, convo.seller_id):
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
