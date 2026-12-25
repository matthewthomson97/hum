import type { Cut, What } from "./tally";

export type Step = { i?: number; t: string; s?: string };
/** The way to something in Roon's lists: which list, and what to open at each level. */
export type Ref = { h: string; input?: string; path: Step[] };
export type Item = { i: number; t: string; s?: string; k?: string; h?: string; prompt?: string; /** Every copy of an album that stands for several, itself among them. */ v?: Copy[]; /** Its own address, when it isn't simply inside of what's shown. */ at?: Ref; /** Every entry Roon has of an artist who stands for several, the one in front first. */ same?: Item[]; /** The names of an artist's albums, where more than one entry has a name like theirs. */ al?: string[]; /** The picture a playlist came with, whichever it shows. */ was?: string; /** On its way from TIDAL: Roon's search has it, its library not yet. Where it goes in Roon's own order, as a number between two others. */ way?: number; /** The album such a song is on. */ on?: string };
/** One copy of an album: how many songs it has, and whether the copies that stay have them all. */
export type Copy = Item & { n: number; spare: boolean };
export type Page = { ref: Ref; title: string; subtitle?: string; image?: string; total: number; items: Item[]; /** How many songs Roon says are in it while it gives none. */ missing?: number };
export type Act = "now" | "next" | "queue" | "shuffle" | "radio";
/** A category made of genres. */
export type Own = { id: string; name: string; of: string[] };
export type Kind = "albums" | "artists" | "playlists" | "tracks" | "genres" | "composers" | "radio";
export type Tidal = { on: boolean; waiting: boolean; reading: { kind: string; done: number } | null; error: string | null; /** Until when TIDAL wants hum to wait, in seconds since 1970, or 0. */ hold: number; /** How many songs have no release date and why, only for "Copy details". */ days?: unknown; /** Of the saved songs, how many TIDAL says can be streamed. */ streams?: { yes: number; no: number; unsaid: number }; /** With a date: those saved as an album, and those with a saved song. */ albums: number; saved: number; tracks: number; playlists: number; at: number; /** Whether the sign-in covers TIDAL's own mixes. */ recommends: boolean; /** Whether it covers adding to the library and playlists. */ adds: boolean; /** Whether it covers searching. */ finds?: boolean };
/** Saved on TIDAL, and not in Roon yet: a song or an album, and when it was saved. */
export type Coming = { t: string; s: string; al?: string | null; k?: string | null; best?: string | null; at: number; /** The day it came out, like 20240531, or 0. */ out?: number; /** What it is in the lists, and its address. An album has none until Roon's search has found it. */ found?: { item: Item; at: Ref } | null };
/** How much of a playlist's songs has been read from TIDAL. */
export type Far = { done: number; total: number; whole: boolean };
export type List = { items: Item[]; seen?: number[]; /** When TIDAL says each was added, once connected to it. */ added?: number[]; /** The day each came out, like 20240531, or 0: also from TIDAL. */ released?: number[]; /** Of the songs, who's on each as TIDAL has it, without its writers and producers. Empty where that isn't known. */ by?: string[][]; /** How many seconds each album takes, or 0: also from TIDAL. */ length?: number[]; /** When each playlist was last edited, also from TIDAL. */ edited?: number[]; /** What each comes in on TIDAL, such as "HIRES_LOSSLESS DOLBY_ATMOS". */ best?: (string | null)[]; /** Of the artists, the `i` of those with an album cover in place of a picture. */ lent?: number[]; /** Of the playlists: the covers inside, "one+two+three+four", for those with no picture but a default one. */ own?: (string | null)[]; at: number; total: number };

export type Volume = { type: string; min?: number; max?: number; value?: number; step?: number; is_muted?: boolean; /** The comfortable limit set in Roon. */ soft_limit?: number };
export type Output = {
  output_id: string;
  display_name: string;
  volume?: Volume;
  can_group_with_output_ids?: string[];
  source_controls?: { control_key: string; supports_standby: boolean; status: string }[];
};
type Lines = { line1: string; line2?: string; line3?: string };
export type Zone = {
  zone_id: string;
  display_name: string;
  state: "playing" | "paused" | "loading" | "stopped";
  outputs: Output[];
  is_previous_allowed?: boolean;
  is_next_allowed?: boolean;
  is_seek_allowed?: boolean;
  settings: { loop: "disabled" | "loop" | "loop_one"; shuffle: boolean; auto_radio: boolean };
  queue_items_remaining?: number;
  queue_time_remaining?: number;
  now_playing?: { seek_position?: number; length?: number; image_key?: string; two_line: Lines; three_line: Lines };
};
export type QueueItem = { queue_item_id: number; length: number; image_key?: string; two_line: Lines; three_line: Lines };
export type Play = { t: string; a: string; al: string; k?: string; z: string; at: number; /** Seconds of it heard. */ s?: number; /** What Roon played it from, such as "FLAC 96kHz 24bit 2ch". */ q?: string; /** Whether Roon found MQA in it, where that's known. */ m?: boolean; /** How long the song is, once hum has seen how it ended. */ d?: number };
/** `id` tells artists with the same name apart. */
export type Near = { id: string; name: string; score: number };
export type Release = { t: string; a: string; on: string; /** Who made it, by the same ids. */ by: string[] };

export type PathStep = { kind: string; quality?: unknown; details: Record<string, unknown> };
export type SignalPath = { quality?: unknown; /** Roon found MQA in the song. */ mqa?: boolean; steps: PathStep[] };
/** Waiting for a room to start: which, what it had on, and whether Roon has begun on it. */
export type Start = { zone: string; title?: string; at: number; moved: boolean; live: boolean };
export type Status = { status: "searching" | "connecting" | "approve" | "connected"; note?: string; core?: { name: string; version: string }; host?: string };

/** The pages of Discover. Dig and Mix genres have routes of their own. */
export type Way = "again" | "unplayed" | "like" | "cuts" | "releases" | "artists";
export type Route =
  | { at: "list"; kind: Kind }
  | { at: "page"; ref: Ref; title: string; sub?: string; image?: string }
  | { at: "search"; q: string }
  | { at: "discover"; way?: Way }
  /** What a streaming service has to offer in Roon, by its name there; or the mixes it makes. */
  | { at: "service"; t: string; mixes?: true }
  | { at: "dig" }
  | { at: "mix" }
  | { at: "mood" }
  | { at: "copies" }
  | { at: "namesakes" }
  /** One of the categories made in hum. */
  | { at: "own"; id: string }
  | { at: "stats"; /** Narrowed down to these. */ cuts?: Cut[]; /** The list behind a number. */ list?: What }
  | { at: "home" }
  | { at: "history" }
  | { at: "settings" };
/** What Roon's search found, by group. */
export type Found = { q: string; best?: Item | null; groups: { title: string; step: { i?: number; t: string; s?: string }; total: number; items: Item[] }[] };

/** A song picked for a mood; `of` is its album, `e` its energy, and `new` who it's like when it's by an artist from outside the library (empty for one that's like nobody). */
export type MoodSong = { t: string; s?: string; al: string; k?: string; of: string; e?: number; new?: string; /** Its artist and guests, for keeping them apart. */ who?: string[]; ref: Ref };
export type MoodList = {
  id: string;
  q: string;
  songs: MoodSong[];
  /** How many of them show: with a shorter list the rest wait. */
  n: number;
  /** Nothing else in the library fits. */
  all?: boolean;
  saved?: boolean;
  /** Whether it builds up or winds down. */
  way?: "up" | "down" | "even";
  /** New songs that fit too, for swapping one. */
  spare?: MoodSong[];
  /** When it was made, in seconds. */
  at?: number;
  /** What it had before it was refreshed, newest first. */
  before?: MoodSong[][];
};
/** How the model behind mood playlists is doing. */
export type MoodState = { stage: "missing" | "getting" | "checking" | "ready"; done: number; size: number; /** It still works with the model from before, and a better one can be had. */ old: boolean; rated: number; albums: number; rating: boolean; on: boolean; /** Why it isn't rating: paused by hand, or for a full-screen game. */ paused: "you" | "game" | null; /** The game that's open. Empty when something else fills the screen. */ game: string | null; /** Told to carry on in spite of it. */ anyway: boolean; /** The model is in memory. */ loaded: boolean; making: boolean; /** Knows enough albums to start. */ enough: boolean; error?: string | null };
/** What a part of hum takes: bytes, and percent of the whole. Whatever Windows doesn't say is left out. */
type Takes = { memory?: number | null; cpu?: number | null; card?: number | null; load?: number | null };
export type Usage = { app: Takes; model: Takes | null; disk: { covers: number; model: number; window: number; rest: number } | null };

/** hum on the other computer: its name once they're paired, and whether it's there now. */
/** Another computer that hum is kept alike with. */
export type Peer = {
  id: string;
  name: string;
  on: boolean;
  /** When the two were last in step, in seconds since 1970. */
  last: number;
  error: string | null;
  /** How many seconds its clock is off, if that's a lot. */
  clocks: number;
  /** Two that both only call never connect, so the others pass things on. */
  through: boolean;
  /** Whether there's a key for it yet. */
  met: boolean;
  /** Its hum only knows about two computers. */
  old: boolean;
};
/** `pairing.code` is only there on the one that shows it, `pairing.pc` if that's for another PC. `answers`: this PC can be called by others. */
export type Together = { peers: Peer[]; pairing: { code: string | null; until: number; pc: boolean } | null; error: string | null; answers: boolean };
/** A monitor, and whether the window is on it. */
/** `notch` is the height of the strip beside a Mac's camera, for the one hum is on. */
export type Screen = { id: string; name: string; here: boolean; notch?: number };
