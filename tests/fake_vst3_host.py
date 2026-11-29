"""A stand-in for the JUCE plugin helper (decksynth_vst3_host) in the plugin tests. It speaks the same JSON lines and the
same live socket, with plain Python (no JUCE, numpy or real plugin), so PluginHost is tested end to end.

What a plugin path means: 'broken' cannot be opened, 'yabridge' says yabridge is missing, 'crash' ends the process while
loading, 'synth' is an instrument (anything else is a gain effect)."""
import base64
import json
import math
import os
import socket
import struct
import sys
import threading
import time
import wave
from array import array

PRESETS = ['Init', 'Wide Pad', 'Bass']
SILENCE = 10 ** (-70 / 20)
OPTIONS = ('Soft', 'Warm', 'Hard')
MAX_TAIL = 10.
OUT = sys.stdout
OUT_LOCK = threading.Lock()


def answer(**message):
    with OUT_LOCK:
        OUT.write(json.dumps(message, separators=(',', ':')) + '\n'); OUT.flush()


class Plugin:
    def __init__(self, path):
        self.path = path
        self.instrument = 'synth' in path
        self.name = 'Fake Synth' if self.instrument else 'Fake Gain'
        self.raw = [.5, 0., 0.]                      # Gain, Drive, Bypass
        self.program = 0
        self.rate = 48000

    names = ('Gain', 'Drive', 'Bypass')

    def text(self, i, raw):
        if i == 2: return 'On' if raw >= .5 else 'Off'
        if i == 1: return OPTIONS[min(2, int(round(raw * 2)))]
        return '%.0f %%' % (raw * 100)

    def param(self, i):
        item = dict(i=i, name=self.names[i], raw=round(self.raw[i], 5), text=self.text(i, self.raw[i]), label='%' if i == 0 else '',
                    kind=('value', 'options', 'switch')[i])
        if i == 1: item['options'] = list(OPTIONS)
        return item

    def page(self, offset=0, query=''):
        wanted = [i for i in range(3) if not query or query.lower() in self.names[i].lower()]
        out = dict(params=[self.param(i) for i in wanted[offset:offset + 64]], parameter_count=len(wanted), parameter_offset=offset,
                   programs=len(PRESETS), program=self.program, program_name=PRESETS[self.program])
        return out

    def gain(self):
        return 1. if self.raw[2] >= .5 else self.raw[0]


plugin = None
live_socket = None
live_thread = None
editor_open = False


def load(request):
    global plugin
    path = request['path']
    if 'crash' in path: os._exit(3)
    if 'yabridge' in path:
        sys.stderr.write("[error] Could not find 'libyabridge-vst3.so'\n"); sys.stderr.flush(); time.sleep(.1)
    if 'broken' in path or 'yabridge' in path:
        raise ValueError('Unable to scan plugin %s: unsupported plugin format or scan failure.' % path)
    print('fake plugin scanning', path, file=sys.stderr)
    plugin = Plugin(path); plugin.rate = int(request.get('rate') or 48000)
    state_file = request.get('state_file')
    if state_file and os.path.isfile(state_file):
        try:
            with open(state_file, encoding='utf-8') as f: data = base64.b64decode(json.load(f)['state'])
            plugin.raw = [b / 255. for b in data[:3]] + plugin.raw[len(data):]
        except Exception: pass
    return dict(name=plugin.name, vendor='Tests', kind='instrument' if plugin.instrument else 'effect', **plugin.page())


def need():
    if plugin is None: raise ValueError('Load a plugin first')
    return plugin


def write_take(path, left, right, rate):
    ints = array('i')
    for a, b in zip(left, right): ints.extend((int(max(-1., min(1., a)) * 8388607), int(max(-1., min(1., b)) * 8388607)))
    pcm = b''.join(struct.pack('<i', v)[:3] for v in ints)
    with wave.open(path + '.part', 'wb') as w:
        w.setnchannels(2); w.setsampwidth(3); w.setframerate(rate); w.writeframes(pcm)
    os.replace(path + '.part', path)


def render(request):
    p = need(); rate = int(request['rate']); path = request['path']
    if not path.endswith('.wav'): raise ValueError('Invalid take')
    gain = p.gain()
    if p.instrument:
        hold = float(request['hold']); notes = request.get('notes') or []
        if not 1 <= len(notes) <= 16 or not .02 <= hold <= 60: raise ValueError('Invalid instrument take')
        n = int((hold + .25) * rate); out = [0.] * n           # a 200 ms release, a 50 ms ring-out, then the take ends
        for note in notes:
            f = 440. * 2 ** ((note['note'] - 69) / 12.); end = hold + .2
            for i in range(n):
                t = i / rate
                if t < end: out[i] += gain * math.sin(2 * math.pi * f * t) * min(1., (end - t) / .2)
        left = right = out
    else:
        source = request.get('source')
        if not isinstance(source, str) or not source: raise ValueError('This effect needs a sample to play through it')
        with wave.open(source, 'rb') as w:
            frames, width, src_rate, w_channels = w.getnframes(), w.getsampwidth(), w.getframerate(), w.getnchannels(); raw = w.readframes(frames)
        if width == 2: dry = [v / 32768. for v in struct.unpack('<%dh' % (len(raw) // 2), raw)]
        elif width == 3: dry = [int.from_bytes(raw[i:i + 3], 'little', signed=True) / 8388608. for i in range(0, len(raw), 3)]
        else: dry = [v / 2147483648. for v in struct.unpack('<%di' % (len(raw) // 4), raw)]
        channels = w_channels
        dry = dry[::channels]                           # the first channel is enough for a stand-in
        n = len(dry) + int(.05 * rate)
        left = right = [v * gain * 2. for v in dry] + [0.] * (n - len(dry))
    peak = max(abs(v) for v in left)
    if peak <= SILENCE: raise ValueError('The plugin made no sound' + (' (is it an instrument that needs a preset?)' if p.instrument else ''))
    write_take(path, left, right, rate)
    return dict(path=path, seconds=round(len(left) / rate, 3), peak=round(peak, 4), clipped=peak >= 1.)


def recv_exact(sock, n):
    out = bytearray()
    while len(out) < n:
        part = sock.recv(n - len(out))
        if not part: return None
        out += part
    return bytes(out)


def live_loop():
    held = {}                                         # note -> samples played so far
    try:
        while True:
            head = recv_exact(live_socket, 8)
            if head is None: break
            seq, frames, count = struct.unpack('<IHH', head)
            body = recv_exact(live_socket, 5 * count) if count else b''
            if body is None: break
            events = sorted(((at, msg) for at, msg in struct.iter_unpack('<H3s', body)), key=lambda e: e[0])
            block = array('f', [0.]) * (frames * 2); gain = plugin.gain() if plugin else 0.; rate = plugin.rate if plugin else 48000
            queue_ = list(events)
            for i in range(frames):
                while queue_ and queue_[0][0] <= i:
                    _, msg = queue_.pop(0)
                    if msg[0] & 0xF0 == 0x90 and msg[2]: held[msg[1]] = 0
                    elif msg[0] & 0xF0 in (0x80, 0x90): held.pop(msg[1], None)
                    elif msg[0] & 0xF0 == 0xB0 and msg[1] == 123: held.clear()
                v = 0.
                for note in held:
                    v += gain * math.sin(2 * math.pi * 440. * 2 ** ((note - 69) / 12.) * held[note] / rate); held[note] += 1
                block[2 * i] = block[2 * i + 1] = v
            live_socket.sendall(struct.pack('<IH', seq, frames) + block.tobytes())
    except OSError: pass
    try: live_socket.shutdown(socket.SHUT_RDWR)
    except OSError: pass


def handle(request):
    global live_thread
    cmd = request.get('cmd')
    if cmd == 'load': return load(request)
    p = need() if cmd != 'state' else plugin
    if cmd == 'set':
        i = int(request['index']); p.raw[i] = float(request['raw'])
        return dict(i=i, raw=round(p.raw[i], 5), text=p.text(i, p.raw[i]))
    if cmd == 'params': return p.page(int(request.get('offset') or 0), request.get('query') or '')
    if cmd == 'program':
        p.program = int(request['index']) % len(PRESETS); return p.page()
    if cmd == 'render': return render(request)
    if cmd == 'state':
        if p is None or not request.get('state_file'): return dict(saved=False)
        f = request['state_file']; os.makedirs(os.path.dirname(f), exist_ok=True)
        with open(f, 'w', encoding='utf-8') as fh: json.dump(dict(path=p.path, state=base64.b64encode(bytes(int(v * 255) for v in p.raw)).decode()), fh)
        return dict(saved=True)
    if cmd == 'live_enable':
        if os.environ.get('FAKE_NATIVE_REJECT_LIVE') == '1' or live_socket is None: raise ValueError('Live audio transport is unavailable')
        if not p.instrument: raise ValueError('Live mode is for instrument plugins')
        if live_thread is None: live_thread = threading.Thread(target=live_loop, daemon=True); live_thread.start()
        return dict(live=True)
    if cmd == 'live_disable': return dict(live=False)
    if cmd == 'editor_front': return None
    raise ValueError('Unsupported fake-native command')


def main():
    global live_socket, editor_open
    fd = os.environ.get('DECKSYNTH_LIVE_FD')
    if fd: live_socket = socket.socket(fileno=int(fd))
    answer(id=0, ready=True, version='fake-juce-1.0')
    lines = iter(sys.stdin)
    for line in lines:
        try: request = json.loads(line)
        except ValueError: continue
        cmd, rid = request.get('cmd'), request.get('id')
        if cmd == 'quit': break
        if cmd == 'editor':
            if plugin is None: answer(id=rid, error='Load a plugin first'); continue
            answer(id=rid, ok=True, editor='open')
            for inner in lines:                           # the window is open until it is closed
                try: sub = json.loads(inner)
                except ValueError: continue
                if sub.get('cmd') == 'editor_close': break
                if sub.get('cmd') == 'quit': return
            plugin.raw[0] = .25                           # Sir turned Gain in the plugin's own window
            answer(id=rid, ok=True, editor='closed', **plugin.page())
            continue
        try:
            out = handle(request)
            if out is not None: answer(id=rid, ok=True, **out)
        except Exception as exc:
            answer(id=rid, error=str(exc) or exc.__class__.__name__)


main()
