"""Offline bridge contract test. Run with the dependency zip as the sole argument."""
import asyncio
import importlib.util
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

source = Path(__file__).resolve().parents[1] / "backend/src/main/resources/telegram/bridge.py"
spec = importlib.util.spec_from_file_location("bridge", source)
bridge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bridge)


async def test():
    client = SimpleNamespace()
    me = SimpleNamespace(id=100, bot=False)
    client.get_me = AsyncMock(return_value=me)
    client.send_message = AsyncMock()
    client.log_out = AsyncMock(return_value=True)
    client.session = SimpleNamespace(save=lambda: "test session")
    peer = SimpleNamespace(megagroup=True)

    async def dialogs(ignore_migrated):
        assert ignore_migrated
        for dialog_id, entity in [(-1, SimpleNamespace(broadcast=True)), (-2, peer), (100, me)]:
            yield SimpleNamespace(id=dialog_id, entity=entity, name="가상", is_group=dialog_id < 0)

    client.iter_dialogs = dialogs
    bridge.emit = Mock()
    qr = SimpleNamespace(url="tg://login?token=fixture", wait=AsyncMock(
        side_effect=bridge.errors.SessionPasswordNeededError(request=None)))
    client.qr_login = AsyncMock(return_value=qr)
    client.sign_in = AsyncMock()
    bridge.read = lambda: {"password": "test only"}
    await bridge.operation(client, {"action": "link"})
    assert len(bridge.emit.call_args_list[0].kwargs["qr"]) > 20
    assert bridge.emit.call_args_list[1].kwargs["stage"] == "password"
    client.sign_in.assert_awaited_once_with(password="test only")
    bridge.emit.assert_called_with(ok=True, userId="100", session="test session")
    await bridge.operation(client, {"action": "chats", "userId": "100"})
    assert [chat["id"] for chat in bridge.emit.call_args.kwargs["chats"]] == ["-2", "100"]
    data = dict(action="send", target="-1", userId="100", text="😀\n- 확인했는가? 2.5점\n\n[가상] <b>내용</b>")
    await bridge.operation(client, data)
    bridge.emit.assert_called_with(error="chat")
    data["target"] = "-2"
    await bridge.operation(client, {**data, "userId": "200"})
    bridge.emit.assert_called_with(error="session")
    client.send_message.assert_not_awaited()
    await bridge.operation(client, data)
    client.send_message.assert_awaited_once()
    call = client.send_message.await_args
    assert call.args == (peer, data["text"])
    assert call.kwargs["send_as"] == me and call.kwargs["parse_mode"] is None and not call.kwargs["link_preview"]
    assert call.kwargs["formatting_entities"][0].offset == 5
    await bridge.operation(client, {"action": "unlink", "userId": "100"})
    client.log_out.assert_awaited_once()
    print("Offline Telegram bridge contract passed")


asyncio.run(test())
