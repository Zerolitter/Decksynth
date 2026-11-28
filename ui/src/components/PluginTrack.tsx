/* Plugin tracks (27 Nov): a VST3 instrument as a track's device, next to Synth, Drum Rack and Sampler.
   The page (28 Nov): a tool rack (the plugin and its state, then small tools: window, bring to front, Resample, Knobs,
   Library, Swap) left of the plugin's live Output (a stereo wave on a dB scale and a meter, drawn from the frame clock),
   then a bar with the eight quick knobs and the octave, and the keys with Hold and Hide keys on their left.
   An empty Plugin track is the plugin picker itself. Resample captures what the plugin plays: the loop, what you
   play, or one note, and you choose where the take goes after it is done. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppWindow, ArrowLeftRight, ArrowUpToLine, ChevronLeft, ChevronRight, Circle, Keyboard as KeysIcon, Download, Hand, Library, Music, Plug, RefreshCw, Repeat, SlidersHorizontal, Square, Star, Trash2, X, AudioLines } from 'lucide-react';
import { deckStore, useDeck } from '../deck-store';
import { useContextTarget } from './ContextWheel';
import { useFrame } from '../frame-clock';
import { CommittedKnob } from './DrumRack';
import { ValueBox } from './ValueBox';
import { TouchKeys } from './Performance';
import { PluginSetup, usePlugins } from './PluginHost';
import { SampleLibrarySheet, type SampleLibraryState } from './SampleLibrary';
import { noteName, type PluginParam, type PluginStatus, type PluginTake, type PluginTrackStatus, type Track } from '../types';

type Send = (cmd: string, args?: unknown) => void;
const QUICK = 8;
const RING = 1024;                                   // live blocks kept for the Output wave (5.5 s at 48 kHz)
/** A plugin's own value text, without the long tails some hosts give it: "0.7520000" → "0.752", "-12.000000 st" → "-12 st". */
export const tidy = (text: string) => text.replace(/-?\d+\.\d+/g, m => { const v = Number(m), a = Math.abs(v);
  return String(Number(v.toFixed(a >= 100 ? 1 : a >= 10 ? 2 : 3))); });
const dB = (v: number) => v < .00003 ? '−∞' : (20 * Math.log10(v)).toFixed(1);

function usePluginTrack(): PluginTrackStatus | null {
  return useDeck(r => r.snapshot?.plugin_track ?? null, (a, b) => a === b);
}

/** The plugin's output peaks, kept in a ring the Output wave and meter read on every frame (never React state). */
const ring = { l: new Float32Array(RING), r: new Float32Array(RING), at: 0, hold: [0, 0], clip: -Infinity };
let lastOut: unknown = null;
deckStore.subscribe(() => {
  const out = deckStore.get().snapshot?.plugin_track?.out;
  if (!out || out === lastOut) return;
  lastOut = out;
  for (const [l, r] of out) { ring.l[ring.at % RING] = l; ring.r[ring.at % RING] = r; ring.at++; if (l >= 1 || r >= 1) ring.clip = performance.now(); }
});

const pos = (v: number) => v <= .001 ? 0 : Math.min(1, (20 * Math.log10(v) + 60) / 60);   // -60 dB..0 dB → 0..1

/** Output: the last ~2 bars of the plugin's own output (L up, R down) and a stereo meter with a clip lamp. */
function Output({ name, bpm, live, take, trim, setTrim }: { name: string; bpm: number; live: boolean; take: PluginTake | null; trim: Trim; setTrim: (t: Trim) => void }) {
  const wave = useRef<HTMLCanvasElement>(null), meter = useRef<HTMLCanvasElement>(null), lamp = useRef<HTMLSpanElement>(null), peak = useRef<HTMLElement>(null);
  const bpmRef = useRef(bpm); bpmRef.current = bpm;
  useEffect(() => { if (!live) { ring.l.fill(0); ring.r.fill(0); ring.hold = [0, 0]; } }, [live]);   // no stale wave under "not playing"
  useFrame(() => {
    const c = wave.current, m = meter.current; if (!c || !m) return;
    const css = getComputedStyle(c), left = css.getPropertyValue('--c-plugin').trim(), right = css.getPropertyValue('--c-plugin-r').trim();
    const w = c.clientWidth, h = c.clientHeight, dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const g = c.getContext('2d'); if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    const span = Math.min(RING, Math.max(64, Math.round(8 * 60 / Math.max(30, bpmRef.current) * 48000 / 256)));   // 2 bars of 4/4
    const mid = h / 2, scale = mid - 6;
    // A dB scale (-60 to 0 dB fills the half height): a plugin at -30 dB is half high, not a flat line (28 Nov).
    g.strokeStyle = css.getPropertyValue('--ui-line-soft').trim(); g.lineWidth = 1;
    g.beginPath(); g.moveTo(0, mid + .5); g.lineTo(w, mid + .5); g.stroke();
    for (const [buf, colour, dir] of [[ring.l, left, -1], [ring.r, right, 1]] as const) {
      g.fillStyle = colour; g.globalAlpha = .78; g.beginPath(); g.moveTo(0, mid);
      for (let k = 0; k < span; k++) {
        const i = ring.at - span + k; const v = i < 0 ? 0 : pos(buf[((i % RING) + RING) % RING]);
        g.lineTo(k / (span - 1) * w, mid + dir * v * scale);
      }
      g.lineTo(w, mid); g.closePath(); g.fill();
    }
    g.globalAlpha = 1;
    // Meter: the last ~50 ms of each channel, with a falling peak hold.
    const mw = m.clientWidth, mh = m.clientHeight;
    if (m.width !== Math.round(mw * dpr) || m.height !== Math.round(mh * dpr)) { m.width = Math.round(mw * dpr); m.height = Math.round(mh * dpr); }
    const mg = m.getContext('2d'); if (!mg) return;
    mg.setTransform(dpr, 0, 0, dpr, 0, 0); mg.clearRect(0, 0, mw, mh);
    const level = (buf: Float32Array) => { let v = 0; for (let k = 1; k <= 10; k++) { const i = ring.at - k; if (i >= 0) v = Math.max(v, buf[i % RING]); } return v; };
    const bw = (mw - 6) / 2;
    [level(ring.l), level(ring.r)].forEach((v, ch) => {
      ring.hold[ch] = Math.max(v, ring.hold[ch] * .97);
      const x = ch * (bw + 6), p = pos(v), hp = pos(ring.hold[ch]);
      mg.fillStyle = css.getPropertyValue('--ui-well').trim(); mg.fillRect(x, 0, bw, mh);
      mg.fillStyle = css.getPropertyValue(p > .9 ? '--ui-rec' : p > .7 ? '--ui-warn' : '--ui-play').trim(); mg.fillRect(x, mh * (1 - p), bw, mh * p);
      mg.fillStyle = css.getPropertyValue('--ui-text-hi').trim(); if (hp > 0) mg.fillRect(x, mh * (1 - hp), bw, 2);
    });
    if (lamp.current) lamp.current.classList.toggle('lit', performance.now() - ring.clip < 2000);
    if (peak.current) { const t = dB(Math.max(ring.hold[0], ring.hold[1])); if (peak.current.textContent !== t + ' dB') peak.current.textContent = t + ' dB'; }
  });
  return <section className="pt-out" aria-label={'Output of ' + name}>
    <header><h2>Output</h2><i /><span>peak <b ref={peak}>−∞ dB</b></span></header>
    <div className="pt-out-body">
      <div className="pt-wave"><canvas ref={wave} aria-hidden="true" /><b className="pt-ch l">L</b><b className="pt-ch r">R</b>
        {take ? <div className="pt-take-over"><TakeWave take={take} start={trim[0]} end={trim[1]} onTrim={take.state === 'done' ? (s, e) => setTrim([s, e]) : undefined} />
          <span className="pt-take-tag">{take.state === 'done' ? 'Take · ' + ((take.span ? (take.span[1] - take.span[0]) : 0) * (trim[1] - trim[0])).toFixed(1) + ' s · peak ' + dB(take.peak) + ' dB'
            : take.state === 'armed' ? 'Armed' : 'Recording'}</span></div> : null}</div>
      <div className="pt-meter"><span ref={lamp} className="pt-clip">CLIP</span><canvas ref={meter} role="img" aria-label="Output level, left and right" /><span className="pt-lr"><b>L</b><b>R</b></span></div>
    </div>
  </section>;
}

/** Play: a bar (the quick knobs, the octave) above Perform's own keyboard with its Pitch, Mod and AT strips, played through
 *  this track (so Perform, the arp and REC hear them, and the strips reach the plugin), with Hold and Hide keys on the
 *  left like Perform. Three octaves from `base`. */
const NO_NOTES: number[] = [], NONE = new Set<number>();
let keysShown = true;                                // kept while the app runs, across tracks
function Play({ onMidi, base, setBase, hold, setHold, knobs }: { onMidi: (s: number, a: number, b: number) => void; base: number; setBase: (n: number) => void;
  hold: boolean; setHold: (on: boolean) => void; knobs: ReactNode }) {
  const [shown, setShown] = useState(keysShown);
  const show = (on: boolean) => { keysShown = on; setShown(on); };
  const side = <div className="pt-side">
    <button type="button" className={'pt-side-btn' + (hold ? ' on' : '')} aria-pressed={hold} title="Hold: the notes you play stay down until you turn Hold off"
      onClick={() => setHold(!hold)}>Hold</button>
    <button type="button" className="pt-side-btn" aria-label={(shown ? 'Hide' : 'Show') + ' keys'} title={(shown ? 'Hide' : 'Show') + ' the keys'}
      aria-expanded={shown} aria-controls="plugin-keys" onClick={() => show(!shown)}><KeysIcon size={20} /></button></div>;
  return <section className={'pt-play' + (shown ? '' : ' folded')} aria-label="Play">
    <div className="pt-bar">{shown ? null : side}{knobs}<i />
      <div className="pt-oct"><button type="button" aria-label="Octave down" disabled={base <= 12} onClick={() => setBase(base - 12)}>−</button>
        <span>{noteName(base)}–{noteName(base + 36)}</span>
        <button type="button" aria-label="Octave up" disabled={base >= 84} onClick={() => setBase(base + 12)}>+</button></div></div>
    {shown ? <div className="pt-keys-row">{side}
      <TouchKeys id="plugin-keys" base={base} keyCount={37} held={NO_NOTES} sounding={NONE} channel={0} onMidi={onMidi} chord={null} scale={null} /></div> : null}
  </section>;
}

/** One quick knob: the plugin's own parameter, turned here (live while dragging, one step on release). */
function QuickKnob({ track, slot, q, value, send, onPick, learning }: { track: number; slot: number; q: { i: number; name: string } | null;
  value: [number, string] | null; send: Send; onPick: () => void; learning: boolean }) {
  const last = useRef(0);
  if (!q) return <button type="button" className={'pt-qk-empty' + (learning ? ' learning' : '')} onClick={onPick}
    aria-label={'Choose quick knob ' + (slot + 1)}><b>{learning ? 'Learning' : 'Knob ' + (slot + 1)}</b><span>{learning ? 'turn it in the window' : 'Choose'}</span></button>;
  const raw = value?.[0] ?? 0, text = value?.[1] ?? '';
  return <div className={'pt-qk' + (learning ? ' learning' : '')}>
    <CommittedKnob id={'plug-' + track + '-q' + slot} name={q.name} value={raw} min={0} max={1} step={.001} description={q.name + ' in the plugin'}
      format={n => text && Math.abs(n - raw) < .0005 ? tidy(text) : Math.round(n * 100) + ' %'}
      onDraft={n => { const now = performance.now(); if (now - last.current > 40) { last.current = now; send('plugin', ['set', q.i, n]); } }}
      onCommit={n => send('plugin', ['set', q.i, n])} />
  </div>;
}

/** Choose the eight knobs: Learn from the plugin window, or find a parameter by name. */
function QuickSheet({ track, spec, status, send, slot, setSlot, learning, onClose }: { track: number; spec: NonNullable<Track['plugin']>; status: PluginStatus;
  send: Send; slot: number; setSlot: (n: number) => void; learning: [number, number] | null; onClose: () => void }) {
  const sent = useDeck(r => r.snapshot?.plugin_params ?? null);
  const paged = !!status.loaded?.paged;
  const [find, setFind] = useState('');
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); close.current(); } };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, []);
  useEffect(() => { if (!paged) return; const t = window.setTimeout(() => send('plugin', ['params', 0, find]), 150); return () => window.clearTimeout(t); }, [find, paged]); // eslint-disable-line react-hooks/exhaustive-deps
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const params: PluginParam[] = sent?.params ?? [];
  const hits = useMemo(() => params.filter(p => words.every(w => p.name.toLowerCase().includes(w))), [params, find]); // eslint-disable-line react-hooks/exhaustive-deps
  const SHOWN = 20;                                  // five rows of four: the sheet never scrolls
  const q = spec.quick[slot], learnHere = learning?.[0] === track && learning[1] === slot;
  const total = sent?.parameter_count ?? params.length;
  return <div className="smp-sheet-screen" onPointerDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="smp-sheet pt-sheet pt-quick-sheet" role="dialog" aria-label="Choose quick knobs">
      <header><SlidersHorizontal size={20} /><h2>Quick knob <em>{slot + 1}</em> for <em>{spec.name}</em></h2>
        {q ? <button type="button" className="pt-clear" onClick={() => send('plugin_track', ['quick', track, slot, null, ''])}><X size={16} />Clear knob {slot + 1}</button> : null}
        <button type="button" className="smp-done" onClick={onClose}>Done</button></header>
      <div className="pt-slots" role="radiogroup" aria-label="Quick knob">
        {spec.quick.map((s, i) => <button key={i} type="button" role="radio" aria-checked={i === slot} onClick={() => setSlot(i)}>
          <b>{i + 1}</b><span>{s?.name ?? 'empty'}</span></button>)}
      </div>
      <div className="pt-learn-row">
        <button type="button" className={'pt-learn' + (learnHere ? ' on' : '')} aria-pressed={learnHere}
          onClick={() => send('plugin_track', learnHere ? ['learn_cancel'] : ['learn', track, slot])}>
          <Hand size={26} /><span><b>{learnHere ? 'Turn a control in the window, then close it' : 'Learn from the plugin window'}</b>
            <small>{learnHere ? 'The control that moved most fills knob ' + (slot + 1) + '. Tap to stop learning.' : 'Opens ' + spec.name + '\'s window; the control you turn fills knob ' + (slot + 1) + '.'}</small></span></button>
        <label className="pt-find"><input type="search" value={find} onChange={e => setFind(e.target.value)} placeholder={'Find one of ' + total + ' by name'}
          aria-label="Find a plugin parameter" autoComplete="off" spellCheck={false} />{find ? <button type="button" aria-label="Clear" onClick={() => setFind('')}><X size={16} /></button> : null}</label>
      </div>
      {hits.length ? <div className="pt-params">{hits.slice(0, SHOWN).map(p => <button key={p.i} type="button" aria-pressed={q?.i === p.i}
          onClick={() => send('plugin_track', ['quick', track, slot, p.i, p.name])}>
          {p.name}<small>{p.text ? tidy(p.text) + (p.label && !p.text.endsWith(p.label) ? ' ' + p.label : '') : Math.round(p.raw * 100) + ' %'}</small></button>)}</div>
        : <p>{params.length ? 'No parameter matches “' + find + '”.' : 'This plugin shows no parameters to the host: use Learn, or its own window.'}</p>}
      {hits.length > SHOWN ? <p>Showing {SHOWN} of {paged ? total : hits.length}: type more of a name to narrow them.</p> : null}
    </div>
  </div>;
}

const clock = (s: number) => Math.floor(s / 60) + ':' + (s % 60).toFixed(1).padStart(4, '0');

/** The take's waveform (L up, R down). In review, Start and End are tags to drag (44 px zones); the wave keeps half a
 *  tag clear at each side, so a tag at either end is still whole. */
const EDGE = 22;
const at = (f: number) => 'calc(' + EDGE + 'px + ' + f + ' * (100% - ' + 2 * EDGE + 'px))';
function TakeWave({ take, start, end, onTrim }: { take: PluginTake; start: number; end: number; onTrim?: (s: number, e: number) => void }) {
  const box = useRef<HTMLDivElement>(null), drag = useRef<'start' | 'end' | null>(null);
  const pts = take.wave, n = Math.max(1, pts.length), H = 100, W = 1000;
  const recording = take.state !== 'done';
  const width = recording ? Math.max(n, Math.ceil(n / 200 + 1) * 200) : n;       // while recording the wave grows into its box
  // Each channel's magnitude per point: L above the centre line, R below it.
  const path = (lo: number, hi: number, dir: 1 | -1) => 'M0 50 ' + pts.map((p, i) => 'L' + (i / Math.max(1, width - 1) * W).toFixed(1) + ' '
    + (50 - dir * Math.min(1, Math.max(-p[lo], p[hi])) * 46).toFixed(1)).join(' ') + ' L' + ((n - 1) / Math.max(1, width - 1) * W).toFixed(1) + ' 50 Z';
  const move = (e: React.PointerEvent) => {
    const which = drag.current, r = box.current?.getBoundingClientRect(); if (!which || !r || !onTrim) return;
    const f = Math.max(0, Math.min(1, (e.clientX - r.left - EDGE) / Math.max(1, r.width - 2 * EDGE)));
    if (which === 'start') onTrim(Math.min(f, end - .01), end); else onTrim(start, Math.max(f, start + .01));
  };
  return <div ref={box} className="pt-take-wave" onPointerMove={move} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
    <svg viewBox={'0 0 ' + W + ' ' + H} preserveAspectRatio="none" aria-hidden="true">
      <line x1="0" y1="50" x2={W} y2="50" className="pt-take-mid" />
      <path d={path(0, 1, 1)} className="pt-take-l" /><path d={path(2, 3, -1)} className="pt-take-r" />
    </svg>
    {recording && take.state === 'recording' ? <i className="pt-take-head" style={{ left: at((n - 1) / Math.max(1, width - 1)) }} /> : null}
    {onTrim ? <>
      <i className="pt-take-shade" style={{ left: 0, width: at(start) }} /><i className="pt-take-shade" style={{ left: at(end), right: 0 }} />
      {(['start', 'end'] as const).map(k => <span key={k} className="pt-tag" style={{ left: at(k === 'start' ? start : end) }}
        role="slider" aria-label={k === 'start' ? 'Start' : 'End'} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((k === 'start' ? start : end) * 100)} tabIndex={0}
        onKeyDown={e => { const d = e.key === 'ArrowLeft' ? -.01 : e.key === 'ArrowRight' ? .01 : 0; if (!d) return; e.preventDefault();
          if (k === 'start') onTrim(Math.max(0, Math.min(end - .01, start + d)), end); else onTrim(start, Math.min(1, Math.max(start + .01, end + d))); }}
        onPointerDown={e => { e.stopPropagation(); box.current?.setPointerCapture(e.pointerId); drag.current = k; }}
        onDoubleClick={() => k === 'start' ? onTrim(0, end) : onTrim(start, 1)}><b>{k === 'start' ? 'Start' : 'End'}</b></span>)}
    </> : null}
    <b className="pt-ch l">L</b><b className="pt-ch r">R</b>
  </div>;
}

/** Record (28 Nov: part of the page, never a window over the keys): a strip under the Output with what to capture,
 *  then the take as it records, then its name and where it goes. The take itself is drawn in the Output's wave box,
 *  with Start and End to trim it. Both hands stay on the keys the whole time. */
type Trim = [number, number];
function Recorder({ track, name, bars, send, trim, setTrim }: { track: number; name: string; bars: number; send: Send; trim: Trim; setTrim: (t: Trim) => void }) {
  const pt = usePluginTrack(); const take = pt?.take && pt.take.track === track ? pt.take : null;
  const [mode, setMode] = useState<'loop' | 'play' | 'note'>(take?.mode ?? 'play');
  const [note, setNote] = useState(60), [hold, setHold] = useState(2), [normalize, setNormalize] = useState(true);
  const state = take?.state ?? 'idle', busy = state === 'armed' || state === 'recording';
  const cancel = useRef(() => {}); cancel.current = () => { if (busy) send('plugin_track', ['take_discard']); };
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === 'Escape') cancel.current(); };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, []);
  // The name the take is saved under: the plugin and the key at first; Sir types the preset's name.
  const [takeName, setTakeName] = useState(''), [fav, setFav] = useState(false);
  useEffect(() => { if (state === 'done') { setTrim([0, 1]); setTakeName(take?.label ?? ''); setFav(false); } }, [state]); // eslint-disable-line react-hooks/exhaustive-deps
  const start = (secs = hold) => send('plugin_track', ['resample', track, mode, mode === 'note' ? { note, velocity: 100, hold: secs } : {}]);
  /* One Note: hold Record and the note sounds for as long as your finger is down (a quick tap uses the Tap length). */
  const [heldMs, setHeldMs] = useState<number | null>(null);
  const press = useRef<{ at: number; id: number; timer: number } | null>(null);
  useEffect(() => () => { if (press.current) window.clearInterval(press.current.timer); }, []);
  const recDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (mode !== 'note' || e.button !== 0 || press.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const at = performance.now(); setHeldMs(0);
    press.current = { at, id: e.pointerId, timer: window.setInterval(() => setHeldMs(performance.now() - at), 100) };
  };
  const recUp = (cancelled: boolean) => (e: React.PointerEvent<HTMLButtonElement>) => {
    const p = press.current; if (!p || p.id !== e.pointerId) return;
    window.clearInterval(p.timer); press.current = null; setHeldMs(null);
    const ms = performance.now() - p.at;
    if (!cancelled) start(ms >= 400 ? Math.min(30, Math.max(0.1, Math.round(ms / 100) / 10)) : hold);
  };
  const keep = (dest: 'new' | 'library') => send('plugin_track', ['take_keep', dest, trim[0], trim[1], normalize, takeName, fav]);
  const MODES: [typeof mode, string, typeof Hand][] = [['loop', 'Loop · ' + bars + ' bars', Repeat], ['play', 'What I play', Hand], ['note', 'One note', Music]];
  return <section className={'pt-rec ' + state} aria-label="Record">
    {state === 'done' ? <>
      <button type="button" onClick={() => { send('plugin_track', ['take_discard']); setTimeout(start, 0); }}><Repeat size={16} />Again</button>
      <button type="button" onClick={() => send('plugin_track', ['take_discard'])}><Trash2 size={16} />Discard</button>
      <label className="pt-take-name">Name<input value={takeName} maxLength={80} placeholder={take?.label} onChange={e => setTakeName(e.target.value)} onKeyDown={e => e.stopPropagation()} /></label>
      <button type="button" className={'pt-fav' + (fav ? ' on' : '')} aria-pressed={fav} aria-label="Favourite" onClick={() => setFav(!fav)}><Star size={16} /></button>
      <div className="pt-seg" role="group" aria-label="Normalize"><span>Normalize</span>
        <button type="button" aria-pressed={!normalize} onClick={() => setNormalize(false)}>Off</button>
        <button type="button" aria-pressed={normalize} onClick={() => setNormalize(true)}>−1 dB</button></div>
      <button type="button" className="pt-keep" disabled={pt?.saving} onClick={() => keep('new')}><AudioLines size={16} />New Sampler track</button>
      <button type="button" className="pt-keep" disabled={pt?.saving} onClick={() => keep('library')}><Library size={16} />Library only</button>
    </> : busy ? <>
      <button type="button" className="pt-stop" disabled={state !== 'recording'} onClick={() => send('plugin_track', ['resample_stop'])}><Square size={16} />Stop and keep</button>
      <span className="pt-rec-time"><i className={state === 'recording' ? 'on' : ''} />{state === 'recording' ? clock(take?.seconds ?? 0) : 'Waiting for your first note…'}</span>
      {state === 'recording' && take ? <span className="pt-rec-note">peak {dB(take.peak)} dB · {mode === 'play' ? 'ends 2 s after the sound dies' : 'ends when the tail is quiet'}</span> : null}
      <i />
      <button type="button" onClick={() => send('plugin_track', ['take_discard'])}><X size={16} />Cancel</button>
    </> : <>
      <button type="button" className="pt-record" data-context-ignore disabled={!pt}
        title={mode === 'note' ? 'Tap records the Tap length; hold records for as long as you hold' : undefined}
        onPointerDown={recDown} onPointerUp={recUp(false)} onPointerCancel={recUp(true)}
        onClick={e => { if (mode !== 'note' || e.detail === 0) start(); }}><Circle size={16} fill="currentColor" />{heldMs !== null ? (heldMs / 1000).toFixed(1) + ' s' : 'Record'}</button>
      <div className="pt-modes" role="radiogroup" aria-label="What to record">
        {MODES.map(([m, t, Icon]) => <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)}><Icon size={16} />{t}</button>)}</div>
      {mode === 'note' ? <>
        <ValueBox label="Note" value={note} min={0} max={127} step={1} coarse={12} fine={1} format={noteName} onChange={n => setNote(Math.round(n))} />
        <ValueBox label="Tap length" value={hold} min={.1} max={30} step={.5} coarse={5} fine={.1} format={n => (Math.round(n * 10) / 10) + ' s'} onChange={n => setHold(Math.round(n * 10) / 10)} />
      </> : null}
    </>}
  </section>;
}

/** Swap (28 Nov): the plugins listed in the rack's display, which holds them until one is chosen or Cancel. */
const SWAP_ROWS = 4;
function SwapList({ status, send, track, current, onDone }: { status: PluginStatus | null; send: Send; track: number; current: string; onDone(): void }) {
  const [page, setPage] = useState(0);
  useEffect(() => { if (status && !status.scanned && !status.scanning) send('plugin', ['scan']); }, [status?.scanned]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onDone(); };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, [onDone]);
  const all = (status?.plugins ?? []).filter(p => p.path !== current), pages = Math.max(1, Math.ceil(all.length / SWAP_ROWS));
  const shown = all.slice(page * SWAP_ROWS, page * SWAP_ROWS + SWAP_ROWS);
  return <div className="pt-swap" role="group" aria-label="Swap plugin">
    <header><b>Swap to</b><i />
      {pages > 1 ? <><button type="button" aria-label="Previous plugins" disabled={page === 0} onClick={() => setPage(page - 1)}><ChevronLeft size={16} /></button>
        <button type="button" aria-label="More plugins" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}><ChevronRight size={16} /></button></> : null}
      <button type="button" onClick={onDone}><X size={16} />Cancel</button></header>
    {!status?.scanned ? <p>Looking for plugins…</p> : !all.length ? <p>No other VST3 plugin found</p>
      : shown.map(p => { const blocked = p.windows && !status.native_ready;
        return <button key={p.path} type="button" className="pt-swap-row" disabled={blocked || !!status.busy} title={p.path}
          onClick={() => { send('plugin_track', ['choose', track, p.path]); onDone(); }}><Plug size={16} /><b>{p.name}</b>
          <small>{p.windows ? 'Windows' : 'Linux'}</small></button>; })}
  </div>;
}

/** An empty Plugin track: the plugins found, right here (rule 5). */
function Picker({ status, send, track, onBack }: { status: PluginStatus | null; send: Send; track: number; onBack?: () => void }) {
  useEffect(() => { if (status && !status.scanned && !status.scanning) send('plugin', ['scan']); }, [status?.scanned]); // eslint-disable-line react-hooks/exhaustive-deps
  const ready = status?.setup === 'ready';
  return <section className="pt-picker" aria-label="Choose a plugin">
    <header><h3>Choose an instrument plugin for track {track + 1}</h3><i />{onBack ? <button type="button" onClick={onBack}><X size={16} />Keep the current one</button> : null}</header>
    {!status ? <p>The engine is not connected.</p>
      : !ready ? <div className="pt-setup"><p>Plugins run in a helper of their own, so a plugin can never stop the sound. Set up fetches pedalboard and numpy (about 21 MB) into Decksynth's data folder once.</p><PluginSetup status={status} send={send} /></div>
      : !status.scanned ? <p>Looking for plugins…</p>
      : !status.plugins.length ? <p>No VST3 plugins found{status.vst2 ? ' (' + status.vst2 + ' VST2: Decksynth hosts VST3 only)' : ''}. Windows plugins show up after yabridgectl sync.</p>
      : <div className="pt-grid">{status.plugins.map(p => { const blocked = p.windows && !status.native_ready;
        return <button key={p.path} type="button" disabled={blocked || !!status.busy} title={blocked ? 'Windows plugins need the Decksynth VST3 helper' : p.path}
          onClick={() => send('plugin_track', ['choose', track, p.path])}><Plug size={24} /><span><b>{p.name}</b>
            <small>{p.windows ? 'Windows plugin through yabridge' : 'Linux VST3'}{blocked ? ' · needs the VST3 helper' : ''}</small></span></button>; })}</div>}
    <footer><span><Download size={15} />{status?.plugins.length ?? 0} plugins in ~/.vst3, ~/.vst3/yabridge, /usr/lib/vst3 and VST3_PATH</span><i />
      <button type="button" disabled={!ready || status?.scanning} onClick={() => send('plugin', ['scan'])}><RefreshCw size={16} />{status?.scanning ? 'Looking…' : 'Look again'}</button></footer>
  </section>;
}

export function PluginTrackPage({ track, trackIndex, bpm, bars, send, onMidi, library, onChooseFolder }: { track: Track; trackIndex: number; bpm: number; bars: number;
  send: Send; onMidi: (s: number, a: number, b: number) => void; library?: SampleLibraryState | null; onChooseFolder(): Promise<string | null> }) {
  const status = usePlugins(), pt = usePluginTrack();
  const spec = track.plugin;
  const [swap, setSwap] = useState(false), [quickOpen, setQuickOpen] = useState(false), [slot, setSlot] = useState(0), [trim, setTrim] = useState<Trim>([0, 1]);
  const [libOpen, setLibOpen] = useState(false), [base, setBase] = useState(48), [hold, setHoldState] = useState(false);
  const l = status?.loaded, here = !!(l && spec?.path && l.path === spec.path && l.track === trackIndex);
  // The plugin plays on the track whose page is open: load it (or move it here) when it isn't.
  useEffect(() => { if (spec?.path && status?.setup === 'ready' && status.scanned && !here && !status.busy) send('plugin_track', ['activate', trackIndex]); },
    [spec?.path, trackIndex, here, status?.setup, status?.scanned, status?.busy]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (spec?.path) setSwap(false); }, [spec?.path]);
  // Hold: a key you let go of stays down (its note-off waits here) until Hold goes off or the page closes.
  const latched = useRef(new Set<number>()), holdRef = useRef(hold), midi = useRef(onMidi); holdRef.current = hold; midi.current = onMidi;
  const letGo = () => { for (const n of latched.current) midi.current(0x80, n, 0); latched.current.clear(); };
  useEffect(() => letGo, []); // eslint-disable-line react-hooks/exhaustive-deps
  const setHold = (on: boolean) => { if (!on) letGo(); setHoldState(on); };
  const play = (s: number, a: number, b: number) => {
    const kind = s & 0xF0;
    if (holdRef.current && (kind === 0x80 || (kind === 0x90 && b === 0))) { latched.current.add(a); return; }
    if (kind === 0x90 && b > 0 && latched.current.delete(a)) midi.current(0x80 | (s & 15), a, 0);   // played again: strike it anew
    midi.current(s, a, b);
  };
  const live = here && !!l?.live, effect = here && l?.kind === 'effect', editorOpen = here && !!l?.editor;
  const pick = (i: number) => { setSlot(i); setQuickOpen(true); };
  // Touch-hold or right-click the tools: their actions in the radial menu.
  // Every hook stays above the picker's early return: a hook below it blanked the window on Swap (28 Nov).
  const context = useContextTarget(() => ({ area: 'sound', accent: 'var(--c-plugin)', kind: 'plugin', label: spec?.name ?? 'Plugin', caps: {
    ...(spec?.path && here && !status?.busy ? { open: () => send('plugin', [l?.editor ? 'editor_close' : 'editor']), knobs: () => pick(Math.max(0, spec.quick.findIndex(q => !q))) } : {}),
    swap: () => setSwap(true) } }));
  const sheet = libOpen ? <SampleLibrarySheet library={library} browse startCategory="Plugins" send={send} onChooseFolder={onChooseFolder}
    onClose={() => { setLibOpen(false); send('sample_library_stop', null); }} /> : null;
  if (!spec?.path) return <div className="pt-page" style={{ ['--pad-accent' as string]: 'var(--c-plugin)' }}>
    <Picker status={status} send={send} track={trackIndex} />
    <Play onMidi={play} base={base} setBase={setBase} hold={hold} setHold={setHold} knobs={null} /></div>;
  const words = status?.busy === 'loading' ? 'Loading…' : !here ? (status?.error ?? 'Not loaded') : effect ? 'An effect: it belongs on the FX page'
    : l?.live_fault ? l.live_fault : live ? 'Playing' : 'Starting…';
  const learning = pt?.learning ?? null;
  const take = pt?.take && pt.take.track === trackIndex ? pt.take : null;
  const knobs = <div className="pt-knobs" role="group" aria-label="Quick knobs">{spec.quick.slice(0, QUICK).map((q, i) =>
    <QuickKnob key={i + ':' + (q?.i ?? 'x')} track={trackIndex} slot={i} q={q} value={pt?.quick?.[i] ?? null} send={send} onPick={() => here && pick(i)}
      learning={learning?.[0] === trackIndex && learning[1] === i} />)}</div>;
  return <div className="pt-page" style={{ ['--pad-accent' as string]: 'var(--c-plugin)' }}>
    <div className="pt-top">
      <section {...context} className="pt-rack" aria-label="Plugin tools">
        {swap ? <SwapList status={status} send={send} track={trackIndex} current={spec.path} onDone={() => setSwap(false)} /> : <>
        <div className="pt-display"><b title={spec.path}>{spec.name}</b><span className={live ? 'ok' : l?.live_fault || (!here && status?.error) ? 'bad' : ''}>{live ? '● ' : ''}{words}</span>
          {here && (l?.programs ?? 0) > 1 ? <div className="pt-preset" role="group" aria-label="Plugin preset">
            <button type="button" aria-label="Previous preset" disabled={!!status?.busy} onClick={() => send('plugin', ['program', -1])}><ChevronLeft size={18} /></button>
            <span title={l?.program_name}>{l?.program_name || 'Preset ' + ((l?.program ?? 0) + 1)}</span>
            <button type="button" aria-label="Next preset" disabled={!!status?.busy} onClick={() => send('plugin', ['program', 1])}><ChevronRight size={18} /></button></div> : null}
          {here && !live && l?.live_fault ? <button type="button" className="pt-again" onClick={() => send('plugin_track', ['activate', trackIndex])}><RefreshCw size={16} />Start again</button> : null}</div>
        <div className="pt-tools">
          <button type="button" className={'pt-tool win' + (editorOpen ? ' on' : '')} aria-pressed={editorOpen} disabled={!here || !!status?.busy}
            aria-label={(editorOpen ? 'Close ' : 'Open ') + spec.name + ' window'} onClick={() => send('plugin', [l?.editor ? 'editor_close' : 'editor'])}>
            <AppWindow size={18} /><span>{editorOpen ? 'Close' : 'Window'}</span></button>
          <button type="button" className="pt-tool front" disabled={!editorOpen || !l?.paged} aria-label={'Bring ' + spec.name + ' window to the front'}
            title={!l?.paged ? 'Only the Decksynth VST3 helper can raise the window' : 'Bring the plugin window above Decksynth'}
            onClick={() => send('plugin', ['editor_front'])}><ArrowUpToLine size={18} /><span>Front</span></button>
          <button type="button" className={'pt-tool knobs' + (quickOpen ? ' on' : '')} disabled={!here} aria-label="Quick knobs"
            onClick={() => quickOpen ? setQuickOpen(false) : pick(Math.max(0, spec.quick.findIndex(q => !q)))}><SlidersHorizontal size={18} /><span>Knobs</span></button>
          <button type="button" className={'pt-tool lib' + (libOpen ? ' on' : '')} aria-label="Sample library" onClick={() => setLibOpen(!libOpen)}><Library size={18} /><span>Library</span></button>
          <button type="button" className="pt-tool swap" aria-label="Swap plugin" onClick={() => setSwap(true)}><ArrowLeftRight size={18} /><span>Swap</span></button>
        </div></>}
      </section>
      <Output name={spec.name} bpm={bpm} live={live} take={take} trim={trim} setTrim={setTrim} />
    </div>
    <Recorder track={trackIndex} name={spec.name} bars={bars} send={send} trim={trim} setTrim={setTrim} />
    <Play onMidi={play} base={base} setBase={setBase} hold={hold} setHold={setHold} knobs={knobs} />
    {quickOpen && status ? <QuickSheet track={trackIndex} spec={spec} status={status} send={send} slot={slot} setSlot={setSlot} learning={learning} onClose={() => setQuickOpen(false)} /> : null}
    {sheet}
  </div>;
}

/** The window button beside a Plugin track's chip: the plugin's window from any page (Sir: "open it quickly"). */
export function PluginWindowButton({ track, spec, send }: { track: number; spec: Track['plugin']; send: Send }) {
  const status = usePlugins(), l = status?.loaded;
  const here = !!(l && spec?.path && l.path === spec.path && l.track === track);
  if (!spec?.path) return null;
  const open = here && !!l?.editor;
  const win = <button type="button" className={'page-track-window' + (open ? ' on' : '')} aria-pressed={open}
    aria-label={(open ? 'Close ' : 'Open ') + spec.name + ' window'} title={(open ? 'Close ' : 'Open ') + spec.name + '\'s window'} disabled={!!status?.busy}
    onClick={() => here ? send('plugin', [open ? 'editor_close' : 'editor']) : send('plugin_track', ['activate', track])}>
    <AppWindow size={18} /></button>;
  // Open, it gets a second button that brings the window above Decksynth (it opens behind a full-screen app).
  return open && l?.paged ? <>{win}<button type="button" className="page-track-window" aria-label={'Bring ' + spec.name + ' window to the front'}
    title={'Bring ' + spec.name + '\'s window to the front'} onClick={() => send('plugin', ['editor_front'])}><ArrowUpToLine size={18} /></button></> : win;
}
