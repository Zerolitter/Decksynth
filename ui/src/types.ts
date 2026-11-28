export type Note = { start: number; duration: number; note: number; velocity: number };
export type Instrument = {
  harmonics: number[];
  attack: number; decay: number; sustain: number; release: number;
  filter: number; modulation: number;
  /** Optional spectral macros; missing = neutral (curve 0, balance .5, focus 0, centre 4). */
  curve?: number; balance?: number; focus?: number; focus_center?: number;
  character?:number; spectral_energy?:number; random_seed?:number;
  /** Filter, Unison and Character cards; missing = off (see VOICE_DEFAULTS in sound-cards.ts). */
  vcf_type?: number; vcf_cutoff?: number; vcf_reso?: number; vcf_env?: number;
  pan?:number;play_mode?:number;glide?:number;pitch?:number;velocity_brightness?:number;velocity_cutoff?:number;vcf_keytrack?:number;
  /** Full sound (17 Nov): Shape of the decay, Air, Drift, Dynamics, and the preset's own level. Missing = 0 (gain 1). */
  env_curve?:number;air?:number;drift?:number;vel_curve?:number;gain?:number;
  damp?:number;noise?:number;noise_on?:number;noise_decay?:number;noise_tone?:number;pitch_env?:number;pitch_decay?:number;
  /** Sample layer (25 Nov): layer_on 0 = off. layer_file is 'factory:NAME.wav' or an absolute path; missing = no layer. */
  layer_on?:number;layer_mode?:number;layer_level?:number;layer_tune?:number;layer_start?:number;layer_follow?:number;layer_loop?:number;layer_file?:string;
  vcf_morph?:number; fenv_a?:number; fenv_d?:number; fenv_s?:number; fenv_r?:number;
  uni_voices?: number; uni_detune?: number;
  formant?: number; vowel?: number; inharm?: number; sub?: number; sub_oct?: number;
  /** Oscillator (26 Nov): 0 drawn partials (missing), 1 saw, 2 pulse, 3 FM; pulse_width .02-.5, fm_ratio 1-8, fm_index 0-1. */
  wave?:number; pulse_width?:number; fm_ratio?:number; fm_index?:number;
};
export type DrumPad = {
  note:number;name:string;source:null|{path:string;sha256:string;[key:string]:unknown};
  gain:number;velocity:number;mute:boolean;solo:boolean;tune:number;choke:number;
  /** Non-destructive pad shaping (trim, fades, envelope, EQ, compressor, drive, pan); absent = as recorded. */
  shape?:DrumShape;
};
export type DrumShape={start:number;end:number;reverse:boolean;fade_in:number;fade_out:number;attack:number;hold:number;decay:number;
  low_cut:number;high_cut:number;eq_low:number;eq_mid:number;eq_freq:number;eq_high:number;
  comp_threshold:number;comp_ratio:number;comp_attack:number;comp_release:number;comp_makeup:number;drive:number;pan:number};
/** Mirrors decksynth/drum_shape.py DEFAULT_SHAPE. */
export const DEFAULT_DRUM_SHAPE:DrumShape={start:0,end:1,reverse:false,fade_in:0,fade_out:0,attack:0,hold:0,decay:0,
  low_cut:20,high_cut:20000,eq_low:0,eq_mid:0,eq_freq:1000,eq_high:0,
  comp_threshold:-18,comp_ratio:1,comp_attack:5,comp_release:120,comp_makeup:0,drive:0,pan:0};
export type DrumLibraryState = {root:string|null;folders:{id:string;name:string;count:number}[];scanning:boolean;loading:boolean;loading_track:number|null;error:string|null;memory_error?:string|null;
  sample_page?:{folder:string;page:number;total:number;items:{index:number;name:string;filename:string}[]}|null;
  preview?:{folder:string;index:number;loading:boolean;active:boolean}|null};
export type DrumRuntime = {accelerated?:boolean;native_warning?:string|null;pads:{status:string;stereo?:boolean;peaks:number[][];event:number;playing:boolean;error?:string;
  /** Where the pad's sounding voices are, 0..1 of the sample (round 2: a moving playhead). */ at?:number[];/** while playing: dBFS going into the compressor and coming out */lvl?:number[]|null}[]};
export type AutomationLane={module:string;param:string;points:[number,number][]};
export type Track = {
  /** Names of the 8 clips (A–H); '' shows the letter. */
  clip_names?:string[];
  sound_ab?:{active:'A'|'B';A:unknown;B:unknown};automation?:AutomationLane[];
  midi_cc?:import('./parameter-registry').MidiMapping[];
  /** A VST3 instrument on this track (decksynth/plugin_track.py): which plugin, and its eight quick knobs. */
  plugin?:PluginSpec;
  device?:'synth'|'drum_rack'|'sampler'|'plugin';drum_rack?:{version:1;id:string;pads:DrumPad[];name?:string};
  /** A pad played across the keys (decksynth/sampler.py). */
  sampler?:SamplerSpec;
  name: string; preset: string; instrument: Instrument;
  volume: number; mute: boolean; notes: Note[];
  fx?: import('./fx').FxChain;
  /** Frozen to audio (decksynth/freeze.py): metadata only. */
  freeze?: FreezeMeta;
  /** The Loop freeze next to a Song freeze: a frozen track stays frozen in both modes. */
  freeze_loop?: FreezeMeta;
  /** How much of the track feeds each FX bus (decksynth/sends.py), by bus index: 0..1 after volume and pan;
   * through: the track goes only through that bus, not straight to the mix. */
  sends?: Record<string,{amount:number;through:boolean}>;
  /** FX per clip (decksynth/clip_fx.py), by clip index: what each clip changes in this track's FX and sends. */
  clip_fx?: Record<string,import('./components/ClipFx').ClipEntry>;
};
/** The old send names, still used by the Sound pages' Send knobs: Bus A (Reverb) and Bus B (Delay). */
export type SendBus='reverb'|'delay';
/** One FX bus (decksynth/sends.py): an FX chain every track can feed. */
export type FxBus={name:string;colour:number;chain:import('./fx').FxChain;return:number;mute:boolean};
/** The shared Reverb and Delay every track can feed: their settings and Return level. */
export type Sends={reverb:{params:{predelay:number;decay:number;locut:number;hicut:number;width:number};level:number};
  delay:{params:{time:number;feedback:number;width:number};level:number}};
export type SamplerMode='oneshot'|'hold'|'loop'|'grain';
export type SamplerSpec={version:1;id:string;name:string;family:string;source:DrumPad['source'];shape?:Partial<DrumShape>;
  root:number;tune:number;fine:number;mode:SamplerMode;start:number;end:number;loop_start:number;loop_end:number;
  attack:number;decay:number;sustain:number;release:number;poly:boolean;glide:number;gain:number;velocity:number;
  /** Chop: [start, end] or [start, end, root] pairs, 0..1 of the sample, in order (sampler expansion stage 3). */ slices?:number[][];
  /** Stage 4: how keys play the slices, and the extra tuning. */
  keymap?:'whole'|'slices'|'pitched';reverse?:boolean;normalize?:boolean;filter?:'off'|'lp'|'lp24'|'bp'|'hp';cutoff?:number;resonance?:number;
  f_env?:number;f_attack?:number;f_decay?:number;f_velocity?:number;p_env?:number;p_decay?:number;
  /** Filter batch (25 Nov): the rest of the filter envelope, velocity to its amount and to the amp attack, Glide Always, Pan. */
  f_hold?:number;f_sustain?:number;f_release?:number;f_env_vel?:number;vel_attack?:number;glide_mode?:'legato'|'always';pan?:number;
  /** Sampler batch (27 Nov): seconds of the sample faded in after Start and out before End, on what each key plays. */
  fade_in?:number;fade_out?:number;
  /** Grain mode (24 Nov, decksynth/sampler_grain.py). */
  g_pos?:number;g_size?:number;g_density?:number;g_spray?:number;g_scan?:number;g_spread?:number;g_scale?:GrainScale;
  g_reverse?:number;g_jitter?:number;g_size_rnd?:number;g_amp_rnd?:number;g_window?:GrainWindow;
  g_roam?:GrainRoam;g_range?:number;g_speed?:number;g_sync?:GrainSync;g_wander?:number;g_smooth?:number;
  g_jump?:number;g_hold?:number;g_rev?:number;g_chaos?:number;g_pulse?:number;
  g_rhythm?:GrainRhythm;g_div?:GrainDiv;g_swing?:number;g_prob?:number;g_var?:'A'|'B'|'C'|'D';g_off?:number[][];g_flip?:number[][];
  g_harm?:GrainHarm;g_kmode?:'major'|'minor';g_notes?:number[]};
export type GrainRhythm='off'|'skip'|'hold'|'gate'|'flow'|'random'|'pingpong';
export type GrainDiv='1/4'|'1/8'|'1/16'|'1/32'|'1/8t'|'1/16t';
export type GrainRoam='off'|'forward'|'reverse'|'bounce';
export type GrainSync='free'|'1/4'|'1/2'|'1'|'2'|'4'|'8'|'16';
export type GrainHarm='off'|'root'|'fifth'|'triad'|'scale'|'own';
export type GrainScale='chromatic'|'major'|'minor'|'penta'|'octaves'|'fifths';
export type GrainWindow='hann'|'tri'|'welch'|'perc'|'rect';
export type SamplerRuntime={status:'EMPTY'|'LOADING'|'MISSING'|'READY'|'PLAYING';peaks:number[][];seconds:number;playing:number[];event:number;voices:number;error?:string|null;accelerated?:boolean;native_warning?:string|null;
  /** The waveform's zoom (0..1) the peaks cover, the slice being auditioned, and background jobs. */
  view?:[number,number];audition?:{index:number;at:number}|null;busy?:string[];
  /** Grain mode: where the sounding grains read now (0..1 of the sample). */ grains?:number[];
  /** Grain Rhythm: the slice each held key reads now. */ steps?:number[];
  /** Hold: played keys and MIDI notes keep sounding after they are let go. */ hold?:boolean;
  /** The sample that plays is stereo (27 Nov): the track carries its own right channel. */ stereo?:boolean;
  /** Grain mode's live input, while it is on: the waveform is then the last 8 s of the input. */ live?:{frozen:boolean;level:number}};
export type FreezeMeta = {file:string;mode:'song'|'loop';fingerprint:string;frames:number;pass_frames:number;rate:number;bpm:number;peaks:number[]};
export type FreezeHold = {mode:'song'|'loop';bars:number;ok:boolean};
/** 'listened': frozen, but a live track's Ducking or Vocoder (track `by`, 0-based) hears its own sound, so it plays live. */
export type FreezeInfo = {state:'none'|'rendering'|'frozen'|'stale'|'missing'|'listened';active?:boolean;progress?:number;holds?:FreezeHold[];by?:number};
export type StepNote = { note: number; velocity: number; tie: number };
export type StepPattern = {
  length: number; division: string; gate: number; swing: number;
  steps: StepNote[][];
};
export type PerformanceState = {
  sync: {source: 'Internal'|'USB MIDI'|'Auto';receive_transport:boolean};
  seq: {
    enabled:boolean; recording:boolean; bank:number; slot:number; length:number;
    division:string; gate:number; swing:number; overdub:boolean;
    quantize_strength:number; transpose:number; spice:number;
    spice_seed:number; mutate_seed:number;chain:string[];chain_enabled:boolean;
  };
  arp: {
    enabled:boolean; mode:string; length:number; division:string; gate:number;swing:number;
    octaves:number;hold:boolean;retrigger:boolean;spice:number;seed:number;
    velocity?:'As played'|'Fixed 100'|'Accent first';spice_seed?:number;octave_mode?:'Up'|'Down'|'UpDown';restart_bar?:boolean;
  };
  chord: {
    enabled:boolean;preset:string;user:number[];spread:number;strum_ms:number;
    strum_type:string;voicing:boolean;strum_sync?:string;bass?:number;slots?:number[][];
    inversion?:number;ext?:string;follow?:boolean;advance?:'Key'|'1 bar'|'2 bars';
    loop?:boolean;loop_rate?:'1/8'|'1/4'|'1/2'|'1 bar';tension?:number;
  };
  scale:{
    name:string;root:number;octave:number;velocity_curve:string;input_channel:number;
  };
  patterns:Record<string,StepPattern>;
};
export type Project = {
  version: number; bpm: number; bars: number; metronome: boolean; tracks: Track[];
  performance:PerformanceState;
  song?: import('./song').Song;
  /** Loops per track: the open one is in each track's own notes. */
  clips?: {open:number[];slots:Note[][][]};
  /** The FX buses A to D (a project from before them loads its shared Reverb and Delay as A and B). */
  buses?: FxBus[];
};
export type DeckUpdate = {
  pattern_library?:{roles:Record<string,number>;ready:Record<string,boolean>;preview:{id:string;track:number;step:number}|null};
  midi_learn?:{track:number;module:string;param:string}|null;
  drum_racks?: (DrumRuntime|null)[];
  sample_library?: import('./components/SampleLibrary').SampleLibraryState | null;
  /** The selected synth track's Sample layer file (name, length, outline), or null. */
  layer?: {status:'ready'|'loading'|'missing';name:string;seconds:number;peaks:number[]} | null;
  samplers?: (SamplerRuntime|null)[];
  /** Recording into a Sampler: the open input, its level, and the take. */
  sampler_record?: SamplerRecord;
  drum_library?:DrumLibraryState;
  state: Project; selected: number; beat: number;
  playing: boolean; recording: boolean; connected: string | null;
  /** REC count-in: counting (beat n of 4) or armed (waiting for the first note). */
  count_in?: {state:'count';beat:number;of:number}|{state:'armed';count:number}|null;
  devices: string[]; audio: string; audio_output: string;
  /** Autosave (25 Nov): seconds between autosaves (0 off), what opens at launch, the folder and the last write (epoch s). */
  session?: {autosave:number;on_launch:'last'|'new';folder:string|null;saved_at:number|null;error:string|null};
  audio_outputs: string[]; voices: number; underruns: number; dsp_load?: number; buffer_ms?: number; latency_mode?: string; preview?: boolean;
  sound_undo?:number[];can_redo?:boolean;automation_arm?:boolean;audio_channels?:number;
  meter?: { channels?:{rms:number;peak:number;wave:number[]}[];rms: number; peak: number; wave: number[]; spectrum?: number[]; fx?: number[][]; fx_live?: { gate?:import('./fx').GateRuntime|null;partials?:number[]|null;params:number[]; mods:number[]; phases?:number[]; puck?:number[]; sound?:Record<string,number> } };
  held_notes?: number[];
  /** Step record cursor: the step the next recorded key goes to. */
  rec_step?: number;
  /** Chords, Play in order: the saved chord the next key plays, and the one sounding (index among saved chords). */
  chord_step?: number; chord_now?: number;
  arp_view?: { groups:number[][]; step:number; phase?:number; paused?:boolean } | null;
  /** song position in beats (not wrapped to the loop), for the audio gate cursor */ song_beat?: number;
  song_pos?: { bar:number; length:number; marker:number|null; name:string|null } | null;
  /** Per track: frozen, out of date, or freezing (with progress 0..1). */
  freeze?: FreezeInfo[];
  /** WAV export progress 0..1 while it runs. */
  exporting?: number|null;
  /** VST3 plugins (27 Nov): set up state, the plugins found, the loaded one and the last take. */
  plugins?: PluginStatus;
  /** The loaded plugin's parameters (sent when it loads and when its window closes), and one that just changed. */
  plugin_params?: {path:string;params:PluginParam[];parameter_count?:number;parameter_offset?:number};
  plugin_param?: {i:number;raw:number;text:string};
  plugin_track?: PluginTrackStatus;
};
export type PluginSpec={version:1;path:string;name:string;vendor:string;quick:({i:number;name:string}|null)[]};
/** A Resample take (decksynth/plugin_track.py Capture): wave points are [min L, max L, min R, max R]. */
export type PluginTake={mode:'loop'|'play'|'note';state:'armed'|'recording'|'done'|'empty';seconds:number;peak:number;
  wave:[number,number,number,number][];track:number;span?:[number,number];label?:string};
/** Plugin tracks: peaks of the plugin's live output since the last packet ([L, R] per 256 frames), the quick knobs'
 *  values ([raw, text] per slot), the take, which slot is learning, and whether a kept take is being saved. */
export type PluginTrackStatus={out:[number,number][];quick:([number,string]|null)[]|null;take:PluginTake|null;
  learning:[number,number]|null;saving:boolean};
export type PluginParam={i:number;name:string;raw:number;text:string;label:string;kind:'value'|'options'|'switch';options?:string[]};
export type PluginStatus={setup:'missing'|'installing'|'ready';progress:number|null;version:string|null;
  native_ready?:boolean;native_version?:string|null;
  plugins:{path:string;name:string;windows:boolean}[];vst2:number;scanning:boolean;scanned:boolean;
  loaded:{path:string;name:string;vendor:string;kind:'instrument'|'effect';paged?:boolean;editor:boolean;live:boolean;live_fault:string|null;track?:number|null;programs?:number;program?:number;program_name?:string}|null;
  busy:'loading'|'listen'|'record'|null;take:{name:string;seconds:number;where:string;clipped:boolean}|null;error:string|null;revision:number};
export type BridgeMessage = Partial<DeckUpdate> & { error?: string; message?: string; bridge?: string;
  midi_file?: { path: string; channels: { channel: number; notes: number; low: number; high: number }[] } };
export type DeckApi = {
  available: true;
  send(command: string, args?: unknown): void;
  onMessage(callback: (message: BridgeMessage) => void): () => void;
  windowAction?(op:'quit'|'minimize'|'fullscreen'):void;
  chooseFile(operation: 'save'|'open', extension:'project'|'midi'|'instrument'|'wav'|'sample'|'sample_folder', name?: string): Promise<string|null>;
};
declare global { interface Window { deckApi?: DeckApi } }
export const TRACK_COLORS = ['#d7b67c','#78d8bf','#ad9ce6','#8baddf','#e59a7a','#6fc6d8','#d68fc0','#a9b4c2'] as const;
/** Tracks can be added up to 8 and removed down to 4 (Sampler editing stage 10). */
export const MIN_TRACKS = 1, MAX_TRACKS = 8;
export const SONG_TRACK_COLORS = ['#a1b9d4', TRACK_COLORS[1], TRACK_COLORS[2], '#8193ab', TRACK_COLORS[4], TRACK_COLORS[5], TRACK_COLORS[6], TRACK_COLORS[7]] as const;
export const PRESETS = ['Warm Keys','Bass','Atmospheric Pad','Bell','Evolving Texture'] as const;
export function noteName(n: number) {
  const names = ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
  return names[n%12] + (Math.floor(n/12)-1);
}
export function clamp(n:number,low:number,high:number) { return Math.min(high,Math.max(low,n)); }

export type SamplerRecord = {
  inputs: string[]; input: string | null; error: string | null; track: number | null; /** the Drum Rack pad a live take goes onto */ pad?: number | null;
  state: 'idle' | 'armed' | 'recording' | 'saving'; level: number; peak?: number; threshold: number; length: number; seconds: number; clipped: boolean;
  gain?: number; normalize?: boolean;
};
