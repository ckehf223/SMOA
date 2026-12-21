"""Private, single-operation Telegram client. Only the parent process sees this pipe."""
import asyncio
import json
import logging
import sys

sys.path.insert(0, sys.argv[1])
logging.disable(logging.CRITICAL)

import qrcode
from telethon import TelegramClient, errors, types
from telethon.sessions import StringSession


def emit(**reply):
    print(json.dumps(reply, ensure_ascii=True), flush=True)


def read():
    return json.loads(sys.stdin.buffer.readline())


def matrix(url):
    qr = qrcode.QRCode(border=4)
    qr.add_data(url)
    return ["".join("1" if cell else "0" for cell in row) for row in qr.get_matrix()]


def bold_questions(text):
    entities = []
    offset = 0
    for line in text.splitlines(keepends=True):
        if line.startswith("- ") and "?" in line:
            question = line[2:line.index("?") + 1]
            entities.append(types.MessageEntityBold(offset + 2, len(question.encode("utf-16-le")) // 2))
        offset += len(line.encode("utf-16-le")) // 2
    return entities


async def login(client):
    qr = await client.qr_login()
    for attempt in range(4):
        if attempt:
            await qr.recreate()
        emit(stage="qr", qr=matrix(qr.url))
        try:
            await qr.wait()
            return True
        except asyncio.TimeoutError:
            continue
        except errors.SessionPasswordNeededError:
            emit(stage="password")
            password = read().get("password")
            if not password:
                return False
            await client.sign_in(password=password)
            return True
    return False


async def operation(client, data):
    action = data["action"]
    if action == "link" and not await login(client):
        return emit(error="expired")
    me = await client.get_me()
    if not me:
        return emit(ok=True) if action == "unlink" else emit(error="session")
    if me.bot or (action != "link" and str(me.id) != data["userId"]):
        return emit(error="session")
    if action == "link":
        return emit(ok=True, userId=str(me.id), session=client.session.save())
    if action == "unlink":
        return emit(ok=True) if await client.log_out() else emit(error="logout")
    chats = []
    async for dialog in client.iter_dialogs(ignore_migrated=True):
        peer = dialog.entity
        if (getattr(peer, "broadcast", False) or getattr(peer, "left", False)
                or getattr(peer, "deleted", False) or getattr(peer, "deactivated", False)
                or getattr(peer, "bot", False) or getattr(getattr(peer, "admin_rights", None), "anonymous", False)):
            continue
        chat_id = str(dialog.id)
        title = "저장한 메시지" if dialog.id == me.id else dialog.name
        if not title:
            continue
        if action == "chats":
            chats.append({"id": chat_id, "title": title, "group": dialog.is_group})
        elif chat_id == data["target"]:
            if action == "send":
                text = data["text"]
                await client.send_message(peer, text, formatting_entities=bold_questions(text),
                                          parse_mode=None, link_preview=False,
                                          send_as=me if getattr(peer, "megagroup", False) else None)
            return emit(ok=True, title=title)
    return emit(ok=True, chats=chats) if action == "chats" else emit(error="chat")


async def main():
    data = read()
    client = TelegramClient(StringSession(data.get("session", "")), int(data["apiId"]), data["apiHash"],
                            device_model="SMOA 활동사후", app_version="1.0", connection_retries=1,
                            request_retries=0, flood_sleep_threshold=0, auto_reconnect=False)
    try:
        await client.connect()
        await operation(client, data)
    finally:
        await client.disconnect()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except errors.PasswordHashInvalidError:
        emit(error="password")
    except errors.ApiIdInvalidError:
        emit(error="api")
    except errors.FloodWaitError:
        emit(error="wait")
    except errors.UnauthorizedError:
        emit(error="session")
    except errors.ForbiddenError:
        emit(error="denied")
    except Exception:
        emit(error="unavailable")
