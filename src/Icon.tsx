const PATHS = {
  play: "M7 4.5v15l12-7.5z",
  pause: "M7 5h3.6v14H7zM13.4 5H17v14h-3.6z",
  next: "M5 5v14l10-7zM16.5 5H19v14h-2.5z",
  prev: "M19 5v14L9 12zM5 5h2.5v14H5z",
};
const LINES = {
  grip: "M9 6h.01M9 12h.01M9 18h.01M15 6h.01M15 12h.01M15 18h.01",
  home: "M4 11 12 4l8 7v9h-5.500v-5.500h-5V20H4z",
  search: "M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13M15.5 15.5 20.5 20.5",
  back: "M14.5 5 7.5 12l7 7",
  ahead: "M9.5 5l7 7-7 7",
  lyrics: "M4 5h16v11.500h-7.500L8 20.500v-4H4zM10.300 8.700q-1.800.6-1.800 3.300h1.800zM15.300 8.700q-1.800.6-1.800 3.300h1.800z",
  queue: "M4 5v6l5-3zM13 8h7M4 14.5h16M4 19.5h16",
  append: "M4 6h16M4 11h16M4 16h9M17 14v6M14 17h6",
  shuffle: "M3 7h3.5c5 0 6 10 11 10H21M3 17h3.5c1.7 0 3-1 4-2.5M21 7h-3.5c-1.7 0-3 1-4 2.5M18.5 4.5 21 7l-2.5 2.5M18.5 14.5 21 17l-2.5 2.5",
  loop: "M17 3.5 20 6.5l-3 3M20 6.5H7a3 3 0 0 0-3 3V11M7 20.5 4 17.5l3-3M4 17.5h13a3 3 0 0 0 3-3V13",
  cloud: "M7.5 18.500a4 4 0 0 1-.6-7.950 5.500 5.500 0 0 1 10.700-.9A4.500 4.500 0 0 1 17 18.500z",
  radio: "M12 12h.01M8.5 15.5a5 5 0 0 1 0-7M15.5 8.5a5 5 0 0 1 0 7M5.7 18.3a9 9 0 0 1 0-12.6M18.3 5.7a9 9 0 0 1 0 12.6",
  volume: "M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11",
  muted: "M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5",
  disc: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5",
  compass: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17M15.5 8.5l-2 5-5 2 2-5z",
  mood: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17M8.5 14c.8 1.4 2 2.1 3.5 2.1s2.7-.7 3.5-2.1M9 9.5h.01M15 9.5h.01",
  bars: "M5 20v-7M12 20V4M19 20v-11",
  person: "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8M4.5 20.5c.5-4 3.5-6 7.5-6s7 2 7.5 6",
  note: "M9 17.5V5.5L19 3.5v12M6.5 15a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5M16.5 13a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5",
  tag: "M4 4h8l8.5 8.5-8 8L4 12zM8.5 8.5h.01",
  folder: "M3.5 6h6l2 2.5h9V19h-17z",
  clock: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17M12 7.5V12l3 2",
  room: "M6 3.5h12v17H6zM12 12.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6M12 7.5h.01",
  cant: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17M6 6l12 12",
  more: "M5.5 12h.01M12 12h.01M18.5 12h.01",
  moon: "M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5",
  mini: "M3.5 5h17v14h-17zM12 12h6v4.5h-6z",
  tobar: "M3.5 5h17v14h-17zM6 13.5h4v3H6z",
  full: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  settings: "M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4",
  copies: "M8.5 8.5h11v11h-11zM15.500 8.5v-4h-11v11h4",
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M18 6 6 18",
  expand: "M5 14.5 12 8l7 6.5",
  collapse: "M5 9.5 12 16l7-6.5",
  guard: "M4 5h16v11H4zM9 20h6M12 8v5M9.5 10.5h5",
  unguard: "M4 5h16v11H4zM9 20h6",
  grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  list: "M4 6h16M4 12h16M4 18h16",
  shelf: "M5 4v16M9 4v16M13 4v16M16 4.5l4 15.3",
  refresh: "M20 5v5h-5M4 19v-5h5M19 10a7.5 7.5 0 0 0-13-3M5 14a7.5 7.5 0 0 0 13 3",
  dice: "M4 4h16v16H4zM8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01",
  up: "M12 19V5M6.5 10.5 12 5l5.5 5.5",
  check: "M5 12.5 10 17.5 19 7",
  network: "M12 3.5v5M5 20.5v-4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v4M12 8.5v6M9 3.5h6v5H9zM3 20.5h4M17 20.5h4",
  wifi: "M12 18.5h.01M8.5 14.800a5 5 0 0 1 7 0M5.5 11.600a9.300 9.300 0 0 1 13 0M2.700 8.400a13.400 13.400 0 0 1 18.600 0",
  plug: "M9 3.5v5M15 3.5v5M6.5 8.5h11v3a5.5 5.5 0 0 1-11 0zM12 17v4",
  amp: "M1.5 12q1.2-3 2.4 0t2.4 0q1.7-9 3.4 0t3.4 0q2.2-19 4.4 0t4.4 0",
  tune: "M6 4v7M6 15v5M12 4v3M12 11v9M18 4v9M18 17v3M4 13h4M10 9h4M16 15h4",
  convert: "M4 8.5h14M14.5 5 18 8.5 14.5 12M20 15.5H6M9.5 12 6 15.5 9.5 19",
};
export type IconName = keyof typeof PATHS | keyof typeof LINES;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      {name in PATHS ? (
        <path d={PATHS[name as keyof typeof PATHS]} fill="currentColor" />
      ) : (
        <path d={LINES[name as keyof typeof LINES]} fill="none" stroke="currentColor" strokeWidth={["more", "dice", "grip"].includes(name) ? 2.4 : 1.7} strokeLinecap="round" strokeLinejoin="round" />
      )}
    </svg>
  );
}
