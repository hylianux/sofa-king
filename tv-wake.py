#!/usr/bin/env python3
# SOFA King's TV wake helper (Settings → Setup → Steam → Your TV → Wake the TV with any button).
#
# Runs in the background from when you log in, whether SOFA King is open or not: when any game
# controller's button is pressed and your Sony TV is in standby, it turns the TV on (Sony's IP
# control, the same request SOFA King's Turn on button sends). Installed by SOFA King into your home folder
# as a systemd user service, so it needs no admin password and works on SteamOS, Bazzite and
# other systems whose own files can't be changed.
#
# Controllers are read the way any game reads them, without taking them over: ordinary pads through
# /dev/input/event* (gamepads only, never keyboards or mice), and Valve's own (Steam Controller,
# Steam Deck) also through their raw HID reports, which still arrive while Steam is using them.
# Plain Python 3, nothing to install. The TV's address and key come from tv-wake.json beside
# SOFA King's settings (re-read on every press, so changes in SOFA King apply straight away). The key
# is never printed.

import glob
import json
import os
import select
import struct
import sys
import time
import urllib.request

CONFIG = os.environ.get('SOFA_TVWAKE_CONFIG') or os.path.join(
    os.environ.get('XDG_CONFIG_HOME') or os.path.expanduser('~/.config'), 'sofa-king', 'tv-wake.json')
RESCAN = 5          # seconds between looks for controllers plugged in or switched on
QUIET_AFTER = float(os.environ.get('SOFA_TVWAKE_QUIET') or 8)  # seconds after asking the TV before asking again (a burst of presses asks once)
POLL = float(os.environ.get('SOFA_TVWAKE_POLL') or 30)  # seconds between asking the TV whether it's on (so a TV switched off with its remote is noticed)
# A TV turned back on while it's still shutting down can come up with its screen dark (sound, no
# picture, even its own menus: the owner's X90L needed a hard reset). So it's only woken once it's
# been off this long, waiting out the rest if a button is pressed sooner.
SETTLE = float(os.environ.get('SOFA_TVWAKE_SETTLE') or 15)
CHECK = float(os.environ.get('SOFA_TVWAKE_CHECK') or 20)  # seconds to watch, after waking it, for the TV showing an input again
OFF_FILE = os.path.join(os.path.dirname(CONFIG), 'tv-off.json')  # when SOFA King last turned the TV off

EV_KEY, EV_ABS = 1, 3
GAMEPAD_KEYS = list(range(0x120, 0x130)) + list(range(0x130, 0x13f)) + list(range(0x220, 0x224))  # joystick, gamepad, D-pad buttons
HATS = (0x10, 0x11)  # ABS_HAT0X / ABS_HAT0Y: many pads' D-pad
EVENT = struct.Struct('llHHi')  # struct input_event on 64-bit Linux


def say(*a):
    print('[tv-wake]', *a, flush=True)


# ---------------------------------------------------------------- which devices are controllers

def has_key(event_dir, code):
    try:
        with open(os.path.join(event_dir, 'device', 'capabilities', 'key')) as f:
            words = f.read().split()
    except OSError:
        return False
    bits = 64 if sys.maxsize > 2 ** 32 else 32
    i = len(words) - 1 - code // bits
    return 0 <= i < len(words) and (int(words[i], 16) >> (code % bits)) & 1 == 1


def udev_marks(event_dir):
    """What udev says the device is (ID_INPUT_JOYSTICK, ID_INPUT_KEYBOARD…), or None if it can't be read."""
    try:
        with open(os.path.join(event_dir, 'dev')) as f:
            num = f.read().strip()
        with open('/run/udev/data/c' + num) as f:
            return {l[2:].split('=', 1)[0] for l in f if l.startswith('E:ID_INPUT')}
    except OSError:
        return None


def gamepads():
    """/dev/input/eventN for every game controller: what udev calls a joystick (the same mark that lets
    you read it), never a keyboard. (Some virtual keyboards, like a remote desktop's, claim every key,
    gamepad buttons included, so buttons alone aren't enough.)"""
    out = []
    for d in sorted(glob.glob('/sys/class/input/event*')):
        marks = udev_marks(d)
        if marks is not None:
            ok = 'ID_INPUT_JOYSTICK' in marks and 'ID_INPUT_KEYBOARD' not in marks
        else:  # (no udev data: go by its buttons, and no letter keys)
            ok = (has_key(d, 0x130) or has_key(d, 0x120)) and not has_key(d, 30)  # BTN_SOUTH / BTN_TRIGGER, not KEY_A
        if ok:
            out.append(('evdev', '/dev/input/' + os.path.basename(d)))
    return out


def valve_hid():
    """/dev/hidrawN for Valve's controllers, with the product (Steam Controller, Steam Deck)."""
    out = []
    for d in sorted(glob.glob('/sys/class/hidraw/hidraw*')):
        try:
            with open(os.path.join(d, 'device', 'uevent')) as f:
                hid = next((l.split('=', 1)[1].strip() for l in f if l.startswith('HID_ID=')), '')
        except OSError:
            continue
        parts = hid.split(':')
        if len(parts) == 3 and parts[1].upper().endswith('28DE'):
            out.append(('valve:' + parts[2][-4:].lower(), '/dev/' + os.path.basename(d)))
    return out


def devices():
    # (Tests point this at pretend devices: "evdev:/path,valve:1102:/path".)
    fake = os.environ.get('SOFA_TVWAKE_FILES')
    if fake:
        out = []
        for item in filter(None, fake.split(',')):
            kind, _, p = item.rpartition(':')
            out.append((kind, p))
        return out
    return gamepads() + valve_hid()


# ---------------------------------------------------------------- what counts as a press

def evdev_presses(data):
    n = 0
    for i in range(0, len(data) - EVENT.size + 1, EVENT.size):
        _s, _us, typ, code, value = EVENT.unpack_from(data, i)
        if typ == EV_KEY and code in GAMEPAD_KEYS and value == 1:
            n += 1
        elif typ == EV_ABS and code in HATS and value != 0:
            n += 1
    return n


# Valve's raw reports, as the Linux kernel's own Steam driver (hid-steam) reads them: byte 2 is the
# report's kind, bytes 4-7 a counter that changes every report (never looked at: it would look like
# presses), then the buttons as a bitfield. A press is a bit that wasn't set before.
#   Steam Controller (2015, wired 1102, wireless 1142): kind 0x01, buttons in bytes 8-10.
#   Steam Deck (1205): kind 0x09, buttons in bytes 8-15.
# (Other Valve products, such as the 2026 Steam Controller, aren't read here: their report isn't
# known. They still count through the gamepad Steam makes for them, when it sends presses.)
VALVE_LAYOUT = {'1102': (0x01, 8, 3), '1142': (0x01, 8, 3), '1205': (0x09, 8, 8)}


def valve_buttons(product, report):
    lay = VALVE_LAYOUT.get(product)
    if not lay or len(report) < lay[1] + lay[2] or report[2] != lay[0]:
        return None
    return int.from_bytes(report[lay[1]:lay[1] + lay[2]], 'little')


# ---------------------------------------------------------------- the TV

def tv_settings():
    try:
        with open(CONFIG) as f:
            c = json.load(f)
        host, psk = str(c.get('host') or '').strip(), str(c.get('psk') or '')
        if not host or not psk:
            return None
        if '://' not in host:
            host = 'http://' + host
        return host.rstrip('/'), psk
    except (OSError, ValueError):
        return None


def tv_call(tv, method, params, service='system'):
    base, psk = tv
    body = json.dumps({'method': method, 'id': 55, 'params': params, 'version': '1.0'}).encode()
    req = urllib.request.Request(base + '/sony/' + service, data=body, method='POST',
                                 headers={'content-type': 'application/json', 'X-Auth-PSK': psk})
    with urllib.request.urlopen(req, timeout=4) as r:
        return json.loads(r.read().decode() or '{}')


# What the TV was last seen doing: 'on', 'standby' or None (not known), and since when (seconds).
seen = {'state': None, 'since': 0.0}


def off_at():
    """When SOFA King last turned the TV off (its menu, its Steam tile, quitting), in seconds."""
    try:
        with open(OFF_FILE) as f:
            return float(json.load(f).get('at') or 0) / 1000
    except (OSError, ValueError, AttributeError):
        return 0.0


def power_status(tv):
    st = tv_call(tv, 'getPowerStatus', [])
    if 'error' in st:
        raise PermissionError('refused')
    s = ((st.get('result') or [{}])[0] or {}).get('status')
    return 'on' if s == 'active' else 'standby' if s == 'standby' else None


def note(state):
    """Keep what the TV is doing; a TV seen going off just now counts as off from now."""
    if state == 'standby' and seen['state'] != 'standby':
        seen['since'] = time.time() if seen['state'] == 'on' else 0.0  # (off since before we started: long enough)
    seen['state'] = state


def poll():
    tv = tv_settings()
    if not tv:
        return
    try:
        was = seen['state']
        note(power_status(tv))
        if was is not None and seen['state'] != was:
            say('the TV is', 'on' if seen['state'] == 'on' else 'off')
    except Exception:  # (no answer: it may be unplugged; not known)
        seen['state'] = None


def check_wake(tv):
    """After waking it: did the TV get back to showing an input (HDMI 3…)? Said either way. (On the
    owner's TV a good wake names its input within about 2 s; one that left the screen dark didn't.)"""
    started = time.time()
    while time.time() - started < CHECK:
        try:
            r = tv_call(tv, 'getPlayingContentInfo', [], 'avContent')
            if (r.get('error') or [None])[0] == 40005 and time.time() - started > 3:
                say('after waking, the TV was turned off again')  # (nothing more to say)
                return False
            p = ((r.get('result') or [{}])[0] or {})
            if p.get('uri'):
                say('after waking, the TV is showing %s (%.1f s)' % (p.get('title') or p['uri'], time.time() - started))
                return True
        except Exception:
            pass  # (no answer for a moment: keep watching)
        time.sleep(1)
    say('after waking, the TV says it\'s on but hasn\'t shown any input in %d s: it may be on one of its own apps, or its screen may be dark' % CHECK)
    return False


def wake():
    tv = tv_settings()
    if not tv:
        say('a button was pressed, but no TV is set up in SOFA King')
        return
    try:
        note(power_status(tv))
        if seen['state'] == 'on':
            return  # already on
        wait = max(seen['since'], off_at()) + SETTLE - time.time()
        if wait > 0:
            say('a button was pressed; the TV only just turned off, so waiting %d s before turning it on' % round(wait))
            time.sleep(wait)
            if power_status(tv) == 'on':
                note('on')
                return
        tv_call(tv, 'setPowerStatus', [{'status': True}])
        note('on')
        say('a button was pressed and the TV was in standby: turned it on')
        check_wake(tv)
    except PermissionError:
        say('the TV refused the request (check the Pre-Shared Key in SOFA King)')
    except Exception as e:  # (no answer, a refused key, a TV that's unplugged)
        say('couldn\'t reach the TV:', type(e).__name__)


# ---------------------------------------------------------------- the loop

def main():
    say('watching for controller buttons (pid %d)' % os.getpid())
    open_fds = {}   # fd -> (kind, path)
    last = {}       # fd -> last Valve button bits
    denied = set()
    last_wake = 0.0
    next_scan = 0.0
    next_poll = 0.0
    while True:
        now = time.monotonic()
        if now >= next_poll:
            next_poll = now + POLL
            poll()
        if now >= next_scan:
            next_scan = now + RESCAN
            want = devices()
            paths = {p for _k, p in want}
            for fd, (_k, p) in list(open_fds.items()):
                if p not in paths:
                    os.close(fd); open_fds.pop(fd); last.pop(fd, None)
            have = {p for _k, p in open_fds.values()}
            for kind, p in want:
                if p in have:
                    continue
                try:
                    fd = os.open(p, os.O_RDONLY | os.O_NONBLOCK)
                    open_fds[fd] = (kind, p)
                    denied.discard(p)
                except PermissionError:
                    if p not in denied:
                        say('not allowed to read', p, '(a controller rule for your system may be missing)')
                        denied.add(p)
                except OSError:
                    pass
        if not open_fds:
            time.sleep(min(RESCAN, POLL))
            continue
        ready, _, _ = select.select(list(open_fds), [], [], min(RESCAN, max(0.05, next_poll - time.monotonic())))
        pressed = False
        for fd in ready:
            kind, p = open_fds[fd]
            try:
                data = os.read(fd, 4096)
            except BlockingIOError:
                continue
            except OSError:  # unplugged
                os.close(fd); open_fds.pop(fd, None); last.pop(fd, None)
                continue
            if not data:
                if p.startswith('/dev/'):
                    os.close(fd); open_fds.pop(fd, None); last.pop(fd, None)
                else:
                    time.sleep(0.05)  # (tests' pretend devices are plain files: nothing new yet)
                continue
            if kind == 'evdev':
                pressed = pressed or evdev_presses(data) > 0
            elif kind.startswith('valve:'):
                bits = valve_buttons(kind[6:], data)
                if bits is not None:
                    if bits & ~last.get(fd, 0):
                        pressed = True
                    last[fd] = bits
        if pressed and time.monotonic() - last_wake > QUIET_AFTER:
            wake()
            last_wake = time.monotonic()  # (after: presses made while it waited ask nothing more)


if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        pass
