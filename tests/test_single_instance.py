"""Mở app lần hai: bản sau báo cho bản đầu hiện cửa sổ rồi thoát."""
import sys
import threading
import uuid
from unittest.mock import Mock

import pytest

from apps import desktop_app as desktop
from apps.single_instance import SingleInstance

windows_only = pytest.mark.skipif(sys.platform != "win32", reason="chỉ dùng trên Windows")


@pytest.fixture
def name():
    return f"cit-test-{uuid.uuid4().hex}"


@windows_only
def test_second_launch_activates_the_first(name):
    first, second = SingleInstance(name), SingleInstance(name)
    shown = threading.Event()
    assert first.acquire()
    first.on_activate = shown.set
    assert not second.acquire()
    assert second.activate_running(timeout=0.5)
    assert shown.wait(1)
    first.release()


@windows_only
def test_launch_while_first_is_still_starting_is_accepted(name):
    first, second = SingleInstance(name), SingleInstance(name)
    assert first.acquire()          # chưa có cửa sổ: on_activate còn rỗng
    assert not second.acquire()
    assert second.activate_running(timeout=0.5)
    first.release()


@windows_only
def test_unresponsive_first_is_reported(name, monkeypatch):
    monkeypatch.setattr(SingleInstance, "_listen", lambda self, k, event: None)
    first, second = SingleInstance(name), SingleInstance(name)
    assert first.acquire()
    assert not second.acquire()
    assert not second.activate_running(timeout=0.2)
    first.release()


@windows_only
def test_can_open_again_right_after_window_closes(name):
    first, second = SingleInstance(name), SingleInstance(name)
    assert first.acquire()
    first.release()
    assert second.acquire()
    second.release()


def test_other_systems_always_start(name, monkeypatch):
    monkeypatch.setattr("apps.single_instance.sys.platform", "linux")
    assert SingleInstance(name).acquire() and SingleInstance(name).acquire()


def test_second_launch_exits_without_backend_or_touching_the_log(monkeypatch):
    instance = Mock()
    instance.acquire.return_value = False
    instance.activate_running.return_value = True
    monkeypatch.setattr(desktop, "_instance", instance)
    reserve, new_log = Mock(), Mock()
    monkeypatch.setattr(desktop, "_reserve_listener", reserve)
    monkeypatch.setattr(desktop, "_start_new_log", new_log)
    desktop.main()
    reserve.assert_not_called()
    new_log.assert_not_called()
