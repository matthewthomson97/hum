/** Settings → What's new. Written by hand, newest first; add an entry with each release. */
export interface Release {
  version: string;
  date: string;
  headline: string;
  notes: string[];
}

export const RELEASES: Release[] = [
  {
    version: "0.3",
    date: "23 Dec 2026",
    headline: "Smoother, and easier on your Roon Server",
    notes: [
      "The play button shows a ring while Roon gets a room ready, for speakers that need a moment to wake up",
      "Discover: albums you haven't played, artists you have one album of, a random album or album after album. Dig goes through your library one sleeve at a time",
      "New to you: artists you don't have, found through the ones you do, and new albums from your artists. Only artist names are looked up online",
      "Stats: how much you listened, to what, when and where. The history keeps about 100,000 songs instead of 5,000",
      "Covers travel between the library, an album and now playing. Pages, menus and buttons ease in and out",
      "Now playing rises over the library and sinks away again",
      "Drift: a dark, full screen view to leave running on an OLED screen, with everything always on the move. It can open by itself, too",
      "Left alone, the controls in now playing fade and everything moves over a little, to look after the screen",
      "The record looks like real vinyl, and what has been played catches the light. Its bands still take you to a song",
      "A new icon: h. on beige",
      "The giant title flows between its small and wide layouts as you resize, and long titles fit any window",
      "The queue slides in and out without a flash, and takes over from the list under the cover",
      "The sleep timer can stop exactly when the song ends, and Cover always shows the whole cover",
      "Movement can be turned off in Settings, and stays off if Windows' own animation effects are off",
      "Settings has pages of its own, with your version and Check for updates at the bottom of every one",
      "The progress bar, the giant title and the record move evenly instead of once a second",
      "The giant title fills along its own words, line by line, and is full exactly when the song ends",
      "On a very wide window the giant title uses the space: bigger words, a large cover and as many of the next songs as fit",
      "Stream quality reads in plain words, and says what the verdict means",
      "The stream quality connection is lighter: it answers Roon faster, is swapped for a fresh one before it gets old, and waits longer between tries when Roon says no",
      "New settings: what clicking a song does, the room and page to open with, a plain background, how far to skip, reading the library again, clearing the history, and whether to look for updates by itself",
    ],
  },
  {
    version: "0.2",
    date: "23 Dec 2026",
    headline: "The first release",
    notes: [
      "Your Roon library as covers, a shelf or a list, with filters, sorting and search inside playlists",
      "Now playing as a record, a giant title or the cover",
      "Rooms, groups, the queue, a sleep timer, a mini player and media keys",
      "Stream quality, from the file to the speaker",
    ],
  },
];
