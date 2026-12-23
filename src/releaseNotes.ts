/** Settings → What's new. Written by hand, newest first; add an entry with each release. */
export interface Release {
  version: string;
  date: string;
  headline: string;
  /** A big release, by subject: its gists show, and the notes of each once it's opened. */
  groups?: { title: string; gist: string; notes: string[] }[];
  /** A small one, simply as a list. */
  notes?: string[];
}

export const RELEASES: Release[] = [
  {
    version: "0.6",
    date: "Dec 2026",
    headline: "Waves as loud as the song",
    notes: [
      "Discover gets its slow pages ready in the background: TIDAL's mixes, Deep cuts, New releases and New artists. It asks for one thing at a time, stops while you do something or a full-screen game is on, and carries on where it was",
      "Play all on a TIDAL mix starts with the songs found so far, and the others join the queue as they're found, in TIDAL's order",
      "Deep cuts, TIDAL’s mixes, Old playlists and Search show songs as big covers that fill the window. Deep cuts has far more of them, keeps going as you scroll, and gives every artist a turn before anyone comes back",
      "More like this, New releases and New artists show more, with bigger covers. Genres have covers, a genre shows its albums right away, and so do History's top albums and artists, and Duplicates",
      "Suggestions are no longer by somebody else with the same name. hum checks what the artist has made first, and leaves out people known only as guests on other people's songs",
      "Rediscover's years cover everything that has a date or comes from a playlist named after a time, and each album and song says the month you added it, unless it came in with an import",
      "Select several songs in any list, or albums among the covers: Ctrl+click for one at a time, Shift+click for a range, Ctrl+A for everything the filter shows, Esc to clear. A bar below plays them now, next or after the queue, in the order shown. Up to 500 at a time, or a whole playlist of any length",
      "Songs being added can wait their turn: adding more no longer cuts off the ones before",
      "With stream quality on, the wave follows how loud the song really is, once Roon has worked that out: tall where it's loud and nearly flat where it's quiet. Until then, and with stream quality off, hum makes one up as before",
      "Pages, menus, lists and popups fade out where there's more to scroll to, where they used to be cut off in a straight line",
      "On a record, the song that's playing and the one under the mouse are easy to see on every kind of vinyl",
      "Right-click a song anywhere to go to its album, in your library or not",
      "The song that's playing has a small wave on it wherever you come across it in a list. It moves for a few seconds when it comes up, and lies flat while the music is paused. The album it's on has a still one",
      "The stream quality panel is bigger, with icons you can make out",
      "Songs show their quality in every list where it's known: mood playlists, the queue, History, Discover and search too. Their album sits close by, and only the performers are named, not every writer",
      "The record is already turning when you open its view, and gets going without a pause when you press play",
      "The record shows the whole album, also when you only added a few of its songs or are playing the single. A button cuts it down to only your songs",
      "Mood playlists have one song per artist. Somebody only comes back when there are too few others that fit, and then far apart. Ask for an artist by name and you get as many as suit",
      "Sorting albums by when you added them now also works for albums you only saved songs from on TIDAL: they go by the newest of those songs. Those albums show their best quality too",
      "An album with only some of its songs in your library has a button to its full version",
      "The wave bends much less under the mouse, and not at all when the mouse only passes by. It can be turned off in Settings, under Look",
      "Going to another song is one smooth movement in every view: the record and the colours change together, the queue glides up, and skipping quickly goes straight to the last one. For another album, one sleeve slides away and the next slides in, with its record",
      "The background is smooth, without the steps and stripes dark covers used to give it. So are the colours in Drift",
      "Drift's buttons work with the mouse again: clicks went through to the player underneath. It also closes sooner",
      "With burn-in protection off for a monitor, the cover and title stay in the middle in Drift. Only the colours behind them move",
      "In the left menu the wavy line goes under the page you're on, also when that's one an entry unfolds to, such as Rediscover under Discover",
      "Playlists show their cover from Roon or TIDAL, or four covers from inside when they have none",
      "Playlists of more than 5,000 songs are read in full, where hum used to stop at 5,000",
      "Sorting a playlist by when songs were added puts the newest on top within seconds, and shows how far it is with the rest. A stopped reading goes on where it was, and after the first time only new songs are read",
      "Artists and albums Roon has no picture for get TIDAL's, once it's connected. An artist TIDAL has none of either shows one of their album covers",
      "An artist Roon lists twice is shown once, with all their albums together, when their albums make clear it's the same one. Two people who only share a name stay apart. A button on their page puts it right where hum got it wrong",
      "Tracks shows a song once when its album is in your library more than once",
      "Shuffling a playlist you sorted or filtered, or an album in several copies, plays all of it. It used to leave only one song in the queue",
      "Settings, Usage has graphs of what hum took over the last 10 minutes, hour or day, coloured by what it was doing, with the highest of the day in words",
      "TIDAL has a page of its own in the menu, in place of Browse: everything Roon offers from it, in rows of covers, and the mixes TIDAL makes for you, which were in Discover. It unfolds to its parts. The rest of Browse was in the menu already, except for composers, who are now next to your artists",
      "Stats opens up: click any artist, album, song, genre, room, hour, day or figure for its own page, go on from there, and play what's on it",
      "Stats shows your genres by colour, bigger lists of your top artists, songs and albums, your best days and latest nights, and which rooms you listen in. A song whose album is in two genres counts half for each",
      "Play your week, month or year: a full-screen look back on the Stats page, made from your covers",
      "hum now also remembers which songs you skip and which you hear to the end, from this version on. Like everything in Stats, that stays on this PC",
      "Everything you point at in Stats fades in and out gently, as in the rest of hum",
    ],
  },
  {
    version: "0.5",
    date: "Dec 2026",
    headline: "The song as a wave, and a record that knows its album",
    groups: [
      {
        title: "The string",
        gist: "The song is one long wave across the window, and there are no boxes around things",
        notes: [
          "The part that has played is lively and what's to come is gentle, with the dot from hum's name gliding along it. Turning the volume up makes the waves taller, and a ripple runs out when a song starts. Every song that starts gets a new wave, and one turns smoothly into the next. Click or drag anywhere on it to move through the song",
          "What's playing is much larger. Its cover sits above the bar in the side menu, or small in the bar: point at it for buttons that change its size",
          "In the full view the wave grows, and Cover shows the album's songs too. Click one to play it and keep your queue. Record, Giant title and Drift are still there",
          "The page you're on has a wave under its name in the menu, and covers get larger in a larger window until you set their size",
        ],
      },
      {
        title: "The record",
        gist: "It carries the songs of the album you're hearing, and all of it turns",
        notes: [
          "Each band is a song of the album that's playing, whether or not it's in your library. Point at one for its name, and click to play it now, add it next or add it to the end of the queue",
          "Play now on the record keeps your queue: the song goes in next and is skipped to",
          "Add the whole album next, or to the end of the queue",
          "Records come in eleven kinds of vinyl, from plain black to marbled, splattered and see-through, in the colours of the cover, and with four kinds of label. An album always gets the same one. Click the label to pick another, or keep them all black in Settings, Look",
          "A single is a smaller record with a large label. If its song is on an album too, one click puts that album on, and otherwise there are other songs by the artist",
          "Dust, fine scratches and uneven grooves turn with the label, a little different on every album. It gets up to speed and runs down",
        ],
      },
      {
        title: "Albums you have more than once",
        gist: "Shown as one, with every song from all the copies",
        notes: [
          "Copies with the same name, artist and songs are one album everywhere, and playing it plays the full list. Different albums that share a name stay apart, and so do remixes and live versions of a song",
          "A Duplicates badge marks them on the album's page. Click it for the list of all of them",
        ],
      },
      {
        title: "Rooms and songs",
        gist: "A picture for every speaker, and the best quality of each song",
        notes: [
          "Every room has a picture of its speaker or DAC from the front. Edit, under Rooms, changes the picture and what hum calls the room",
          "Songs show the best quality they come in: Hi-Res, CD, Atmos. That's from TIDAL, once it's connected. With stream quality on, hum also learns the exact format, such as 24/96, from songs as you play them",
        ],
      },
      {
        title: "Mood playlists",
        gist: "Better picks, kept lists, and new artists if you like",
        notes: [
          "A better model, Gemma 4 26B, knows songs far better. It's 14.3 GB in place of 6.7. Get it in Settings, Mood playlists; until then the one you have keeps working",
          "Every song is judged by itself, against what the moment needs: no singing for deep work, nothing slow before a party. It takes a little longer. When too few songs fit, the list is shorter instead of padded",
          "A list can build up or wind down, and an artist comes back less often",
          "Every list is kept. Ask for the same thing and it opens at once, Refresh finds other songs, and the version before stays a click away. Save the ones you like",
          "12, 24 and 48 songs change the list you're looking at",
          "Mix in a few songs by artists you don't have, marked as new to you, and swap any of them",
          "The model took far too much memory, up to 8 GB more than it needed. It also closes sooner after its work, and at once when you pause it",
          "The album ratings pause for full-screen games, and from the menu by the clock",
          "Settings has a Usage page: what hum is doing, and what each part takes from this PC",
        ],
      },
      {
        title: "Around the app",
        gist: "Volume, stream quality, and white instead of beige",
        notes: [
          "Arrows beside the volume change it by 1, and the scroll wheel over it by 5. In decibels that's 1 and 2, and the wheel stops at Roon's comfort limit",
          "Stream quality has a wave with its own shape for each level, and a picture for every step on the way to the speakers",
          "The ripple of the play button also shows when you play from a cover, add something to the queue or make a mood playlist, and when the quality changes",
          "Much less work for the processor while music plays, and nothing is drawn while hum is minimised or put away",
          "Behind a black, white or grey cover it's charcoal instead of blue, with the colours the cover does have glowing in it",
          "The window no longer shifts by a few pixels when you come back to it. That was the protection against burn-in putting everything back at once. It now works only in the full now playing views, a single pixel at a time, and nothing moves on the other pages",
          "Burn-in protection can be turned on or off for each monitor, in Settings or with the small screen at the top of now playing",
          "The Mood page shows how far its download is",
          "The cover no longer blinks the first time you open the full view",
          "Buttons, sliders and whatever is chosen are white instead of beige, so the colour comes from your covers",
          "Sentences just say hum",
        ],
      },
    ],
  },
  {
    version: "0.4",
    date: "23 Dec 2026",
    headline: "Ways to find music again, and playlists for a mood",
    groups: [
      {
        title: "Discover",
        gist: "Ways to dig through your library, and artists you don't have yet",
        notes: [
          "A wall of tiles, or a front page to scroll: switch at the top of Discover. Each tile opens a page of its own, and the same pages unfold under Discover in the left menu",
          "Both start with an album for right now. Something else brings the next one",
          "Rediscover brings back what you haven't heard in ages: albums you added years ago, and songs from your older half-year playlists that didn't make it onto the newer ones. Time travel plays a few from each",
          "Playlists named after a time, like JAN-JUN 2026, tell it what you play now. What you hear a lot and what was suggested lately wait their turn",
          "Dig goes through your albums one sleeve at a time, starting with the ones you haven't played",
          "Mix genres: click bubbles to add genres together or leave them out, then dig through the result, shuffle it or save it",
          "More like this follows what's playing. Left halfway, in Rediscover, carries on with albums you didn't finish. Deep cuts finds songs you've missed by the artists you play most",
          "Also from your library: albums not played yet, one-album artists, artists who share an album, and genres you hardly play",
          "From outside it: new releases and artists picked by what you play or by playlists you choose, and going outward from one artist",
          "The mixes TIDAL makes for you, once it's connected in Settings",
          "Only artist names are looked up online for new releases and artists, and it can be turned off",
        ],
      },
      {
        title: "Mood playlists",
        gist: "Type what you're in the mood for, and get a playlist from your own library",
        notes: [
          "Switch it on in Settings, Mood playlists, and download the model there: 6.7 GB, and you can remove it again",
          "The model runs on this PC and sees only the names and genres of your music",
          "It rates how each of your albums sounds first, once, in the background. You can start before it's done",
          "Ask for different songs, take songs out, and save the ones you like. Saved playlists stay in hum, because Roon doesn't let other apps make playlists",
        ],
      },
      {
        title: "The left menu",
        gist: "Unfolds to what you played last",
        notes: [
          "Albums, artists, playlists, genres and live radio unfold in the left menu to the last five you played, to open or play from there",
          "The cover below makes room, and hum remembers what you left open",
        ],
      },
      {
        title: "Dates from TIDAL",
        gist: "Your newest music first, by when you added it on TIDAL",
        notes: [
          "Sort albums, tracks, playlists and the songs in a playlist by Recently added, and play them in that order",
          "Connect it once in Settings, Library, with a free app you make on TIDAL's developer site",
        ],
      },
      {
        title: "Stats",
        gist: "How much you listened, to what, when and where",
        notes: [
          "By week, month, year or all time, with your most played artists, albums and songs",
          "The history keeps up to 100,000 songs instead of 5,000, with how long you listened",
        ],
      },
      {
        title: "By the clock",
        gist: "Controls without opening hum",
        notes: [
          "Click the icon by the clock for the cover, controls, volume and room. Click anywhere else and it's gone",
          "Double click the icon to open hum, or right click it for the menu",
        ],
      },
      {
        title: "Playing",
        gist: "The end of the queue in one click",
        notes: [
          "Hover over a song and one click adds it to the end of the queue. The song playing, the queue and the history have it when you right click",
          "Previous takes a paused song back to its start, and it waits there until you press play",
          "While Roon gets a room ready, a ring around the play button ripples like a sound wave, and settles once the music is there",
        ],
      },
      {
        title: "Look",
        gist: "The icon's beige is the colour of whatever is on",
        notes: [
          "The same beige as the icon is on the sliders, the play button and whatever is chosen",
          "On the shelf, covers melt into their spines and unfold in one movement when you pull one out",
          "Headings in Settings and What's new fold",
          "Nothing is cut off in a small window, and genres have a sign of their own in lists",
        ],
      },
    ],
  },
  {
    version: "0.3",
    date: "23 Dec 2026",
    headline: "Smoother all round, and a view to leave running",
    groups: [
      {
        title: "Drift",
        gist: "A dark, full screen view to leave running, kind to OLED screens",
        notes: [
          "The cover and title are always on the move over slow sweeps of the cover's colours. Press D, or pick it in now playing",
          "It can open by itself while music plays and nobody is at the PC",
          "In the other views the controls fade when left alone, and everything moves over by a few pixels now and then",
        ],
      },
      {
        title: "Now playing",
        gist: "A record that looks like vinyl, and titles that always fit",
        notes: [
          "What has been played catches the light on the record, and its bands still take you to a song",
          "The giant title fills along its own words, is full exactly when the song ends, and flows between its small and wide layouts as you resize",
          "On a very wide window the giant title makes room for a large cover and as many of the next songs as fit",
          "Long titles fit any window, and Cover always shows the whole cover",
        ],
      },
      {
        title: "Movement",
        gist: "Covers travel, pages ease in and out, and nothing jumps",
        notes: [
          "Covers travel between the library, an album and now playing, which rises over the library and sinks away again",
          "The progress bar, the giant title and the record move evenly instead of once a second",
          "The queue slides in and out without a flash, and takes over from the list under the cover",
          "Movement can be turned off in Settings, and stays off if Windows' own animation effects are off",
        ],
      },
      {
        title: "Playing",
        gist: "A ring while speakers wake up, and sleep at the end of the song",
        notes: [
          "The play button shows a ring while Roon gets a room ready",
          "The sleep timer can stop exactly when the song ends",
          "Choose what clicking a song does, how far to skip, and the room and page to open with",
        ],
      },
      {
        title: "Stream quality",
        gist: "In plain words, and lighter on your Roon Server",
        notes: [
          "It says what the verdict means, not only what it is",
          "It answers Roon faster, starts a fresh connection before the old one gets heavy, and waits longer between tries when Roon says no",
        ],
      },
      {
        title: "Settings",
        gist: "Pages of their own, and a new icon",
        notes: [
          "Your version and Check for updates are at the bottom of every page",
          "Read your library again, clear the history, and choose whether to look for updates by itself",
          "A new icon: h. on beige",
        ],
      },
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
