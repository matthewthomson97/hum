// What's different on a Mac: the key for shortcuts, and what things are called. Text on the screens
// takes these words from here, so that every change fits both (platform.test.ts looks after that).
export const mac = /Mac OS X/.test(globalThis.navigator?.userAgent ?? "");

const say = (windows: string, macos: string) => (mac ? macos : windows);
/** As in "this PC". */
export const PC = say("PC", "Mac");
/** What the other computer with hum is, most likely. */
export const OTHER = say("Mac", "PC");
/** hum on Windows only calls, as listening brings up the firewall's question. */
export const CALLS = !mac;
export const CTRL = say("Ctrl", "Cmd");
export const ALT = say("Alt", "Option");
export const CARD = say("graphics card", "graphics chip");
/** Where the small icon is. */
export const TRAY = say("by the clock", "in the menu bar");
export const MONITOR = say("Task Manager", "Activity Monitor");
export const SYSTEM = say("Windows", "macOS");

type Pressed = { ctrlKey: boolean; metaKey: boolean };
/** The key that goes with letters and arrows. On a Mac, Ctrl with an arrow already belongs to macOS. */
export const held = (e: Pressed) => (mac ? e.metaKey && !e.ctrlKey : e.ctrlKey);

/** For text that was written for Windows and stays as it was, like the notes of older versions.
 *  What's about the two together already says which is which. */
export const fit = (text: string) => (mac && !/\bMac\b/.test(text) ? text.replace(/\bPC\b/g, PC).replace(/\bCtrl\b/g, CTRL).replace(/\bAlt\b/g, ALT).replace(/graphics card/g, CARD).replace(/by the clock/g, TRAY).replace(/Task Manager/g, MONITOR) : text);
