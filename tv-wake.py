#!/usr/bin/env python3
# SOFA King's TV wake helper (Settings → Setup → Steam → Your TV → Wake the TV with any button).
#
# Runs in the background from when you log in, whether SOFA King is open or not: when any game
# controller's button is pressed and your TV is in standby, it turns the TV on (Sony's IP control,
# or the other brands' own ways, as SOFA King's Turn on button does). Installed by SOFA King into your home folder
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
# Turning it on: the remote's WakeUp button over the network (Sony's IRCC), not setPowerStatus: on
# the owner's X90L, setPowerStatus 6 s after going off left the screen dark (a hard reset), while
# WakeUp brought it straight back 3, 5 and 8 s after. setPowerStatus is only the fallback.
WAKE_UP = 'AAAAAQAAAAEAAAAuAw=='
# How long it must have been off before it's woken: none now (kept to be raised if a dark screen
# ever comes back).
SETTLE = float(os.environ.get('SOFA_TVWAKE_SETTLE') or 0)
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
# product: (where the report's kind is, the kind with buttons, where the buttons start, how many
# bytes[, bits that aren't presses]). The 2026 Steam Controller (1302-1305; 1304 is its wireless puck),
# read off the owner's puck with every button pressed: input reports are kind 0x42 in byte 0, 54
# bytes, byte 1 a counter; buttons are bits of bytes 2-4 (A B X Y the low four of byte 2), byte 5's
# 0x08 a trigger pulled all the way, bytes 6-9 how far each trigger is pulled; byte 5's 0x10 and
# 0x20 are its touch sensors (on and off as it's held), so they don't count; only bytes 2-5 are read
# (a finger resting on a trigger moves 6-9; a full pull sets a button bit anyway). Sticks (10-17,
# jittering at rest) and motion sensors (30 on) are never read; lying still, bytes 2-9 are all 0.
VALVE_LAYOUT = {
    '1102': (2, 0x01, 8, 3), '1142': (2, 0x01, 8, 3),  # Steam Controller (2015), wired / wireless
    '1205': (2, 0x09, 8, 8),                            # Steam Deck
    '1302': (0, 0x42, 2, 4, 0x30 << 24), '1303': (0, 0x42, 2, 4, 0x30 << 24),
    '1304': (0, 0x42, 2, 4, 0x30 << 24), '1305': (0, 0x42, 2, 4, 0x30 << 24),
}


def valve_buttons(product, report):
    lay = VALVE_LAYOUT.get(product)
    if not lay or len(report) < lay[2] + lay[3] or report[lay[0]] != lay[1]:
        return None
    bits = int.from_bytes(report[lay[2]:lay[2] + lay[3]], 'little')
    return bits & ~lay[4] if len(lay) > 4 else bits


# ---------------------------------------------------------------- the TV
# Sony: its IP control (below). Other brands, as SOFA King's tvbrands.js does it (none tried on a real
# TV): LG and Samsung by Wake-on-LAN (the "magic packet" to the TV's network address), Roku TVs by
# their PowerOn key (Roku's ECP, http on 8060), Vizio by its power key (SmartCast, https on 7345 or
# 9000, the key from pairing in SOFA King), any other TV by Wake-on-LAN alone.
PORTS = {'samsungHttp': 8001, 'roku': 8060, 'vizio': [7345, 9000]}
try:
    PORTS.update(json.loads(os.environ.get('SOFA_TV_PORTS') or '{}'))  # (tests: pretend TVs)
except ValueError:
    pass
NAMES = {'sony': 'TV', 'lg': 'LG', 'samsung': 'Samsung', 'roku': 'Roku TV', 'vizio': 'Vizio', 'wol': 'TV'}


def clean_mac(m):
    h = ''.join(c for c in str(m or '').lower() if c in '0123456789abcdef')
    return h if len(h) == 12 and h != '0' * 12 else ''


def tv_settings():
    """What's needed to turn the TV on, or None: {brand, host, base, psk, mac, token, port}."""
    try:
        with open(CONFIG) as f:
            c = json.load(f)
    except (OSError, ValueError):
        return None
    brand = c.get('brand') or 'sony'
    host = str(c.get('host') or '').strip()
    for pre in ('http://', 'https://'):
        if host.lower().startswith(pre):
            host = host[len(pre):]
    host = host.split('/')[0]
    tv = {'brand': brand, 'host': host, 'psk': str(c.get('psk') or ''), 'mac': clean_mac(c.get('mac')),
          'token': str(c.get('token') or ''), 'port': c.get('port')}
    if brand == 'sony':
        if not host or not tv['psk']:
            return None
        tv['base'] = 'http://' + host
        return tv
    name = host[1:host.index(']')] if host.startswith('[') and ']' in host else host.rsplit(':', 1)[0] if host.count(':') == 1 else host
    tv['name'] = name
    if brand in ('lg', 'samsung', 'wol'):
        return tv if tv['mac'] else None
    if brand == 'roku':
        return tv if name else None
    if brand == 'vizio':
        return tv if name and tv['token'] else None
    return None


def wake_on_lan(tv):
    """The magic packet (six 0xff, then the MAC sixteen times) to everyone, and to the TV's own address."""
    import socket
    packet = b'\xff' * 6 + bytes.fromhex(tv['mac']) * 16
    target = os.environ.get('SOFA_WOL_TARGET')
    targets = [(target.rsplit(':', 1)[0], int(target.rsplit(':', 1)[1]))] if target else [('255.255.255.255', 9)]
    if not target and tv.get('name') and all(p.isdigit() for p in tv['name'].split('.')) and tv['name'].count('.') == 3:
        targets.append((tv['name'], 9))
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        for t in targets:
            try:
                s.sendto(packet, t)
            except OSError:
                pass
    finally:
        s.close()


def http(method, url, body=None, headers=None, timeout=4):
    import ssl
    data = None if body is None else (body if isinstance(body, bytes) else json.dumps(body).encode())
    h = dict(headers or {})
    if data is not None and 'content-type' not in h:
        h['content-type'] = 'application/json'
    req = urllib.request.Request(url, data=data, method=method, headers=h)
    ctx = ssl._create_unverified_context() if url.startswith('https:') else None  # (a TV's own certificate)
    with urllib.request.urlopen(req, timeout=timeout, context=ctx) as r:
        return r.read().decode(errors='replace')


def vizio(tv, method, path, body=None):
    last = None
    for port in ([tv['port']] if tv.get('port') else PORTS['vizio'] if isinstance(PORTS['vizio'], list) else [PORTS['vizio']]):
        try:
            d = json.loads(http(method, 'https://%s:%s%s' % (tv['name'], port, path), body, {'AUTH': tv['token']}) or '{}')
            res = (d.get('STATUS') or {}).get('RESULT')
            if res and res.upper() != 'SUCCESS':
                raise PermissionError(res)
            return d
        except PermissionError:
            raise
        except Exception as e:
            last = e
    raise last or OSError('no answer')


def other_status(tv):
    """'on', 'standby', or None (LG and plain Wake-on-LAN: can't be asked here)."""
    b = tv['brand']
    try:
        if b == 'roku':
            x = http('GET', 'http://%s:%s/query/device-info' % (tv['name'], PORTS['roku']), timeout=3)
            mode = x.split('<power-mode>')[1].split('<')[0].strip() if '<power-mode>' in x else ''
            return 'on' if not mode or mode == 'PowerOn' else 'standby'
        if b == 'samsung':
            d = json.loads(http('GET', 'http://%s:%s/api/v2/' % (tv['name'], PORTS['samsungHttp']), timeout=3) or '{}')
            ps = (d.get('device') or {}).get('PowerState')
            return 'on' if not ps or ps == 'on' else 'standby'
        if b == 'vizio':
            d = vizio(tv, 'GET', '/state/device/power_mode')
            return 'on' if int(((d.get('ITEMS') or [{}])[0] or {}).get('VALUE') or 0) == 1 else 'standby'
    except PermissionError:
        raise
    except Exception:
        return 'standby'  # (switched right off: nothing answers)
    return None


def other_on(tv):
    b = tv['brand']
    if b == 'roku':
        try:
            http('POST', 'http://%s:%s/keypress/PowerOn' % (tv['name'], PORTS['roku']), b'')
            return 'pressed PowerOn'
        except Exception:
            if not tv['mac']:
                raise
    if b == 'vizio':
        try:
            vizio(tv, 'PUT', '/key_command/', {'KEYLIST': [{'CODESET': 11, 'CODE': 1, 'ACTION': 'KEYPRESS'}]})
            return 'pressed power on'
        except PermissionError:
            raise
        except Exception:
            if not tv['mac']:
                raise
    wake_on_lan(tv)
    return 'sent the wake-up packet'


def tv_call(tv, method, params, service='system'):
    base, psk = tv['base'], tv['psk']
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
    if tv['brand'] != 'sony':
        return other_status(tv)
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


def turn_on(tv):
    """The WakeUp button, else setPowerStatus. (Other brands: their own way.)"""
    if tv['brand'] != 'sony':
        return other_on(tv)
    base, psk = tv['base'], tv['psk']
    body = ('<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" '
            's:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:X_SendIRCC '
            'xmlns:u="urn:schemas-sony-com:service:IRCC:1"><IRCCCode>%s</IRCCCode></u:X_SendIRCC>'
            '</s:Body></s:Envelope>' % WAKE_UP).encode()
    req = urllib.request.Request(base + '/sony/IRCC', data=body, method='POST', headers={
        'content-type': 'text/xml; charset=UTF-8', 'X-Auth-PSK': psk,
        'SOAPACTION': '"urn:schemas-sony-com:service:IRCC:1#X_SendIRCC"'})
    try:
        with urllib.request.urlopen(req, timeout=4) as r:
            if 200 <= r.status < 300:
                return 'pressed WakeUp'
    except Exception:
        pass  # (a TV that won't take remote codes)
    tv_call(tv, 'setPowerStatus', [{'status': True}])
    return 'asked it to turn on'


def check_wake(tv):
    """After waking it: did the TV get back to showing an input (HDMI 3…)? Said either way. (On the
    owner's TV a good wake names its input within about 2 s; one that left the screen dark didn't.)
    Other brands: only whether it says it's on, when it can be asked."""
    started = time.time()
    if tv['brand'] != 'sony':
        if other_status(tv) is None and tv['brand'] in ('lg', 'wol'):
            return None
        while time.time() - started < CHECK:
            if other_status(tv) == 'on':
                say('after waking, the %s says it\'s on (%.1f s)' % (NAMES[tv['brand']], time.time() - started))
                return True
            time.sleep(1)
        say('after waking, the %s still hasn\'t said it\'s on in %d s' % (NAMES[tv['brand']], CHECK))
        return False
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


def wake(where=''):
    tv = tv_settings()
    if not tv:
        say('a button was pressed, but no TV is set up in SOFA King')
        return
    try:
        state = power_status(tv)
        if state is None:  # (LG, plain Wake-on-LAN: can't be asked, so just send it; harmless when it's on)
            other_on(tv)
            if time.time() - seen.get('blind', 0) > 600:
                say('a button was pressed%s: sent the TV the wake-up packet (it can\'t be asked whether it\'s on, so this is sent on presses, quietly from now)' % (' (%s)' % where if where else ''))
            seen['blind'] = time.time()
            return
        note(state)
        if seen['state'] == 'on':
            return  # already on
        wait = max(seen['since'], off_at()) + SETTLE - time.time()
        if wait > 0:
            say('a button was pressed; the TV only just turned off, so waiting %d s before turning it on' % round(wait))
            time.sleep(wait)
            if power_status(tv) == 'on':
                note('on')
                return
        how = turn_on(tv)
        note('on')
        say('a button was pressed%s and the TV was in standby: turned it on (%s)' % (' (%s)' % where if where else '', how))
        check_wake(tv)
    except PermissionError:
        say('the TV refused the request (check its key or pairing in SOFA King)')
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
        where = ''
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
                if evdev_presses(data) > 0:
                    pressed, where = True, where or p
            elif kind.startswith('valve:'):
                bits = valve_buttons(kind[6:], data)
                if bits is not None:
                    if fd in last and bits & ~last[fd]:  # (a device's first report only sets where it starts)
                        pressed, where = True, where or '%s, buttons %x' % (p, bits)
                    last[fd] = bits
        if pressed and time.monotonic() - last_wake > QUIET_AFTER:
            wake(where)
            last_wake = time.monotonic()  # (after: presses made while it waited ask nothing more)


if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        pass
