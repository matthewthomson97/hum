/** Settings → What's new. Written by hand, newest first; add an entry with each release.
 *
 *  Each system shows only what changed there. A note is for both, or for one of them:
 *  `{ windows: "…" }` or `{ mac: "…" }`. With both of those in one, each gets its own words. The same
 *  goes for a headline. A subject or a version with nothing for a system isn't shown there. */
export type Text = string | { windows?: string; mac?: string };
type Written<T> = {
  version: string;
  date: string;
  headline: T;
  /** A big release, by subject: its gists show, and the notes of each once it's opened. */
  groups?: { title: string; gist: string; notes: T[] }[];
  /** A small one, simply as a list. */
  notes?: T[];
};
export type Release = Written<string>;

/** What's new as one of the two systems shows it. */
export function releasesOn(on: "windows" | "mac", all: Written<Text>[] = RELEASES): Release[] {
  const say = (t: Text) => (typeof t === "string" ? t : t[on]) ?? "", list = (l: Text[]) => l.map(say).filter(Boolean);
  return all.flatMap((r) => {
    const groups = r.groups?.map((g) => ({ ...g, notes: list(g.notes) })).filter((g) => g.notes.length), notes = r.notes && list(r.notes);
    return groups?.length || notes?.length ? [{ ...r, headline: say(r.headline), groups, notes }] : [];
  });
}

export const RELEASES: Written<Text>[] = [
  {
    version: "0.12",
    date: "Dec 2026",
    headline: "A matching marker for each progress bar, and Recently played day by day",
    groups: [
      {
        title: "Looks",
        gist: "A marker to go with each progress bar",
        notes: ["Each look of the progress bar has a marker of its own in place of the same dot: a taller bar for Bars, a ring for Beads, a clasp for Braid and a rounded handle for Plain. The wave keeps its dot"],
      },
      {
        title: "Lists",
        gist: "Clearer days in Recently played",
        notes: ["Sorted by Recently played, a list has a heading for each day of the last week, such as Today, Yesterday or Thursday, and so does the scroller at the side. What you haven't played in hum yet comes last and says so, where the scroller used to say No date", "A song counts as played once you've heard 30 seconds of it, or half of a shorter one. Jumping ahead in a song, or opening hum while one was already halfway, used to count right away"],
      },
    ],
  },
  {
    version: "0.11",
    date: "Dec 2026",
    headline: "Five looks for the progress bar, sync for more than two computers, and more release dates",
    groups: [
      {
        title: "Looks and movement",
        gist: "A progress bar to your taste, and small things that move more smoothly",
        notes: [
          "The progress bar comes in five looks: the wave, a plain bar, bars that show how loud the song is, beads or a braid. Pick one under Settings, Look",
          "The queue reaches further down, and fades out before the progress bar",
          { windows: "The full screen cover no longer flickers as it opens and closes from a maximised window" },
          "Selecting the last song in the queue no longer hides it under the buttons",
          "The small ring at the top, beside Rating albums or Making a playlist, turns smoothly",
        ],
      },
      {
        title: "Tracks",
        gist: "Fewer songs without a date, and orders that follow your history",
        notes: [
          "Many songs under \"Release date not known\" get their date: from their album in your library, or by asking TIDAL about them again. That happens by itself in the background, some time after hum opens",
          "Tracks by Recently played goes the way your history does. Songs with writers or guests in their credits used to count as never played there, and in Most played, Shuffle and Rediscover too",
        ],
      },
      {
        title: "TIDAL",
        gist: "Quicker covers for its playlists",
        notes: [
          "Covers of TIDAL's own playlists come in quicker, and hum finds them ahead of time while nothing else is going on, so they're mostly there when you open the page",
          "The button that looks for new music no longer misses a song you just saved when hum was already reading TIDAL at that moment",
        ],
      },
      {
        title: "Stats",
        gist: "Your listening time in minutes too",
        notes: ["Stats says how many minutes you listened, with the hours beside it. So do the pages behind an artist, an album or a song, and the look back on your week, month or year"],
      },
      {
        title: "Sync",
        gist: "More than two computers, and PCs without a Mac",
        notes: [
          "Settings, Sync can keep more than two computers alike. Add another there with a code, and it syncs with all of them. The ones you've already paired stay paired",
          "Two PCs can be paired too, without a Mac. One of them then has to let the other in, so Windows' firewall may ask you about hum. It never does for a PC and a Mac",
        ],
      },
    ],
  },
  {
    version: "0.10",
    date: "Dec 2026",
    headline: "New TIDAL songs right away, whole albums on the record, and an easier Usage page",
    groups: [
      {
        title: "Albums, songs and artists",
        gist: "More of the album on the record, and more of an artist's songs",
        notes: [
          "The record and album pages look harder for the whole album when you only added some of its songs. If Roon still doesn't give the rest, the record says so, and you can have it look again",
          "An artist's songs, and the number under their name, now include songs on somebody else's album that TIDAL lists them as an artist of. Before, those could sit behind the button for songs that only credit them. This needs hum to be connected to TIDAL",
        ],
      },
      {
        title: "Mood playlists",
        gist: "On both computers, and on TIDAL",
        notes: [
          "Mood playlists are on both your PC and your Mac once those are paired in Settings, Sync. They play without the model, which is only needed to make new ones",
          "Mood playlists can be saved to TIDAL, as a normal playlist that Roon shows too",
        ],
      },
      {
        title: "TIDAL",
        gist: "New songs right away, and covers for its playlists",
        notes: [
          "Songs and albums you save on TIDAL are in Tracks and Albums right away, before Roon has them. They fade in and out while they're on their way, and you can play them already. hum looks when you come back to it, so there's nothing to press",
          "A button above each list looks for new music on TIDAL and in Roon at once. It replaces Look for changes in Roon in the menu there",
          "TIDAL's own playlists get their covers much sooner: from TIDAL itself if you gave hum search there, and otherwise from the songs inside, three playlists at a time. hum remembers the ones it found inside, and draws one until then",
          "A TIDAL playlist that Roon shows without its songs is no longer called empty. hum asks again, and otherwise shows its songs from TIDAL",
        ],
      },
      {
        title: "Usage and settings",
        gist: "What hum takes from your PC, at a glance",
        notes: [
          "Settings, Usage is easier to read: big numbers for right now, one large graph at a time, and a list in words of what hum was doing, for how long and what it took",
          "Sections side by side in Settings line up",
          { mac: "Usage counts all the memory of the model for mood playlists" },
        ],
      },
      {
        title: "Looks and movement",
        gist: "Covers that are there when you are",
        notes: [
          "Covers that were missing after a start come as soon as Roon is connected, instead of a minute later",
          { mac: "Home no longer flickers while you scroll, and the queue opens without empty covers" },
          { mac: "The cover grows to the whole screen from where it is, smoothly, wherever the window stands" },
          { mac: "The name in the top left corner lines up with what's below it. The round window buttons take its place while your pointer is there" },
          { mac: "An icon of hum that you keep in the Dock stays the only one after an update" },
          { mac: "The background and Drift no longer show rings on a separate monitor, and stay sharp when the window goes from one screen to another" },
        ],
      },
    ],
  },
  {
    version: "0.9",
    date: "Dec 2026",
    headline: "hum on the Mac, in step with your PC, the cover on the whole screen, and lyrics that glide",
    groups: [
      {
        title: "PC and Mac",
        gist: "hum on both, with the same history and settings",
        notes: [
          "hum now runs on Macs with Apple's own processors too, with everything it does on Windows",
          "The PC and the Mac can share your history, stats and settings: Settings, Sync. Pair them once with a short code. After that they keep each other up to date over your home network, directly and encrypted, and a song both of them heard counts once",
        ],
      },
      {
        title: "Music and covers",
        gist: "More like this with music you don't have, and a cover as large as the screen",
        notes: [
          "More like this has a tab for music that's new to you: albums by artists you don't have, close to what's playing. In your library, the closest artists now come before those that only share a genre",
          "Click the cover in now playing, or press C, and it fills the whole screen. A click or Esc puts it back",
        ],
      },
      {
        title: "Lyrics",
        gist: "Lines that glide, and a plain word when there are none",
        notes: [
          "Lyrics glide up to the next line, full screen and in the panel. They used to jump",
          "Songs without lyrics say so. Some showed \"Roon wouldn't do that (NotFound)\" instead",
        ],
      },
      {
        title: "Smoother all over",
        gist: "Long lists, the queue and the shelf move without stutters",
        notes: [
          "Scrolling through long lists is smoother: songs and covers that come into view no longer hold up the rest of the window",
          "The queue opens and closes smoothly, in the library and full screen: covers and songs glide over to make room, where the whole page used to be drawn again at every step. Scrolling up in it to what was played before no longer stutters",
          "The scroll wheel moves the album shelf along smoothly. It used to jump",
          "The large names in the scroller at the side of long lists are sharp",
          "Songs in columns: a lit song stays clear of the line between the columns, with even space on both sides",
        ],
      },
    ],
  },
  {
    version: "0.8",
    date: "Dec 2026",
    headline: "Lyrics that move along with the song, and what everybody plays by an artist",
    groups: [
      {
        title: "Lyrics and the look",
        gist: "Words that follow the song, and pop-ups in the colours of the cover",
        notes: [
          "Lyrics is a new full screen view, next to Record, Giant title and Cover. The line being sung lights up, a click on any line plays from there, and you can scroll ahead. Roon doesn't time every song's words, and has none for some",
          "The Lyrics button in the bar opens them in a small panel, which stays there while you look around. The L key does too",
          "Nothing opens in a grey box any more, but in the colours of the cover: rooms, stream quality, the sleep timer, the lyrics panel, the record picker and the rest. Those from the bar can also open at the side, like the queue: Settings, Look, Pop-outs",
          "When you start to scroll, the next row slides in from below. It used to appear out of nowhere, half faded. The albums on an artist's page now fill the window too",
          "In a low window, the page of an artist no longer looks empty until you scroll",
        ],
      },
      {
        title: "Artists and your library",
        gist: "What everybody plays by an artist, and adding songs without leaving hum",
        notes: [
          "An artist's page opens on Popular: the songs most played by them on TIDAL, their albums, EPs and singles, and who their fans also like, in your library or not. Albums and Songs are next to it, as before. This needs hum connected to TIDAL, in Settings under Library",
          "Where a song or album is by several artists, each name opens its own page, and the menu has a line for each",
          "Songs and albums can be added to your library and to your playlists, or to a new one. Right-click them, or select several. The album page of something you don't have has buttons for it. Adding happens on TIDAL, and Roon follows when it syncs. If hum was connected to TIDAL before, first switch on collection.write, playlists.write and search.read in your app on TIDAL's developer dashboard, then press Sign in again in Settings, under Library",
        ],
      },
      {
        title: "Playing and the queue",
        gist: "Lists that go on from the right song, what was played before, and which songs are MQA",
        notes: [
          "Double-click a song and the ones right below it follow. Before, hum could skip the first fifty when the song took a moment to start",
          "A double click on a song in the queue jumps to it once. Before, hum asked Roon twice, and could say that Roon took too long to answer while the song was already playing",
          "Scroll up in the queue for what was played before in this room, the latest nearest to the song that's on. The clock at its top goes there too. A click plays a song again, and the queue goes on after it",
          "Songs that are MQA say so. TIDAL hides it, but Roon notices when one plays, so hum labels it from then on, and shows it with the stream quality. For songs you haven't played, make a playlist named MQA in Roon. More in Settings, under Stream quality",
        ],
      },
      {
        title: "When something goes wrong",
        gist: "Details to copy and send along",
        notes: [
          "When something goes wrong, the message has a Copy details button, for sending along. It copies what hum did lately and how long Roon took to answer, without the names of songs or your sign-ins. hum keeps this on your PC only. It's in Settings too, at the bottom left, and much shorter than before",
        ],
      },
    ],
  },
  {
    version: "0.7",
    date: "Dec 2026",
    headline: "A Home page, fuller album and artist pages, and lists that play on",
    groups: [
      {
        title: "Home and getting around",
        gist: "A page to start from, a left menu of your own, and a quick way through long lists",
        notes: [
          "hum opens on Home: albums and playlists to carry on with, the songs you play most, your newest playlist named after a time, like March 2026, one forgotten album a day and what you added last. Under an album you didn't finish, a wave shows how far you got, and Play goes on from there. If you chose another page to open on in Settings, that stays",
          "The left menu can be put in your own order, and what you don't use hidden. It's in Settings, under Left menu. Right-clicking an entry hides it too",
          "A quick way through long lists: move the mouse to the right edge and the letters, years, decades or play counts of the list come out, and grow under the mouse. Hold it still over a year or a decade to open it into months or years. Click one to go there, or drag to run through the list. It follows how the list is sorted, in Tracks, Albums, Artists, playlists, History and more",
          "Back is above the page now, with the name of where it goes, and stays there when you scroll. After going back, the way forward is next to it",
          "Opening a page always starts at the top, without the filter you left there. Back and forward still return to where you were",
          "Covers move more smoothly when you open something or go back: the line around them, the shadow and the lit box no longer jump",
          "Pages open with whole rows only: covers get the size that fits your window, on any monitor, and nothing is cut off until you scroll. A small arrow says there's more",
          "Discover's wall has lower tiles, and pictures that fill them whatever the size of the window. On a wide window there's a row of music from its pages underneath, to play right away. The front page layout is gone: Home takes over from it",
          "In Rediscover, the line that says where an album is from lights up along with its cover, and opens it too",
          "In a low window the entries of the left menu move closer together, so Settings stays in sight",
          "In the left menu, the entry you're on lights up under the mouse like the others, also with one of its pages open",
          "Scroll bars stay hidden until you scroll, or point at where they are",
        ],
      },
      {
        title: "Albums, artists and genres",
        gist: "Whole albums, who an artist is, all their songs, and the smaller genres",
        notes: [
          "An album's page shows every song on it, also when you only added a few. The ones you don't have are dimmer and play like the others. Below are more albums by the artist, with those not in your library marked, and albums close to it in your library. When it came out, how long it takes and its genres are at the top; click a genre to open it. The date and length come from TIDAL, so they're there for what you saved on it",
          "An artist's page has their genres, their albums that aren't in your library, and what's close to them in it. About this artist opens a window with where they're from, their years and what Wikipedia says about them. hum looks that up at MusicBrainz and Wikipedia only when you click it, and sends only the artist's name",
          "An artist's page has a switch between Albums and Songs. Songs has every song of theirs in your library, also from albums you only added a few songs of, and those they're a guest on. Songs where Roon only names them in the credits, as it does with writers and producers, stay behind a button. The number of songs is under each artist's name too, beside that of their albums",
          "Genres shows the smaller genres too, under the large ones they're part of or all together, each with a typical cover from your library. Put genres together into categories of your own, like Late night, and they come first",
          "Albums, Tracks and playlists can be sorted by release date, oldest first, once hum is connected to TIDAL and has read the dates. That takes a few minutes the first time",
          "Songs in columns read down each column, under headings that follow the order, such as Last 7 days, November 2026 or a letter. That goes for Tracks, playlists, History, Stats, search and artists as a list",
          "An artist whose picture can't be loaded shows the cover of one of their albums, everywhere artists are shown. Songs Roon has no cover for get one in History and Stats too, and the white strip in empty pictures is gone",
        ],
      },
      {
        title: "Playing and the queue",
        gist: "A song brings the rest of its list, Shuffle repeats itself less, and the queue can be changed",
        notes: [
          "Double-click a song and the ones below it follow, in the order you see: in Tracks, playlists, albums and mood playlists. The next 50 go into the queue, and hum adds another each time one is over, to the end of the list. Keep playing above the list switches it off",
          "Tracks has Play and Shuffle at the top, for the whole list or what the filter leaves of it, however long that is. A playlist in an order of your own also plays to its end now, and not only its first 500 songs",
          "Shuffle on Tracks and playlists draws from all the songs, however many. Those you heard or skipped lately come up far less, wherever you played them, and are back to normal after four weeks. Songs by one artist are kept apart",
          "Move songs in the queue: drag them, or use the right-click menu. Take them out with the cross or Delete, select several with Ctrl+click, or press Clear for all that's still to come. The song that's playing can go too. It's off until you switch it on under Settings, Playing, because Roon has no official way for it",
          "Play next and Add to end of queue only say so once the song is in Roon's queue. Roon sometimes says yes and adds nothing, for example when a song isn't available, and hum tells you now. It also tells you when a song doesn't start",
          "A small sign marks songs that most likely can't be played: those Roon couldn't start or add in the last month, and saved songs that TIDAL says can't be streamed. You can still try them, and the sign goes once one plays. Keep playing and Shuffle pass them over",
          "The queue sits on the window like the menu on the left, without a box around it",
        ],
      },
      {
        title: "Playlists",
        gist: "Mood playlists stay out of the way of your games, and playlists get covers of their own",
        notes: [
          "A sign in the title bar shows when a mood playlist is being made, albums are being rated or the model downloads, and when a playlist is ready",
          "The model waits while a game is open, also in the middle of a playlist. Carry on anyway makes it go on. Stop now really stops it",
          "Playlists with only the default picture of four albums get a cover drawn by hum, different for each and in the colours of the music in it. Right-click a playlist to go back to its original cover",
          "Reading when songs were added to a long playlist no longer seems to get stuck. When TIDAL asks for a break, the page says so and for how long, and hum goes on by itself. The playlist you're looking at is read before the rest of your library, and until its dates are in, its songs go by when you saved them on TIDAL",
        ],
      },
      {
        title: "Look and settings",
        gist: "Backgrounds to choose from, and bars that move with the music",
        notes: [
          "The background can stay the same whatever is playing: Violet, Midnight, Deep sea, Forest, Ember, Charcoal or Black. It's under Settings, Look, and following the cover is still how it starts",
          "Small bars beside the song that's playing rise and fall with how loud it is, for as long as it plays. They take the place of the wave on its cover. With stream quality on they follow the song itself, otherwise they move gently",
          "The quality labels on songs have a soft colour each: green for CD, yellow for anything better, lilac for Atmos and red for compressed",
          "Settings has a General page: which page and room hum opens with, starting with Windows, closing, the mini player and updates. The size of covers now sits with albums, and the kind of vinyl with now playing",
          "No line above the bar for what you've selected",
          "Pointing at a genre in Stats only lights it up. It used to jump out of the list, and the page moved with it",
          "With a long album, the title in the Cover view stays in sight. In a low window, the top of an album or playlist leaves more room for its songs",
        ],
      },
    ],
  },
  {
    version: "0.6",
    date: "Dec 2026",
    headline: "Records that change over smoothly, and lists that open up",
    groups: [
      {
        title: "Now playing",
        gist: "Going to another song is one smooth movement, and the record has the whole album",
        notes: [
          "For another album, one sleeve slides away and the next slides in, with its record. The colours change with it, the queue glides up, and skipping quickly goes straight to the last song",
          "The record is already turning when you open its view",
          "The record shows the whole album, also when you only added a few of its songs or are playing the single. A button cuts it down to only your songs",
          "The song that's playing and the one under the mouse are easy to see on every kind of vinyl",
          "With stream quality on, the wave follows how loud the song really is, once Roon has worked that out. Until then, and with stream quality off, hum makes one up as before",
          "The wave bends much less under the mouse, and not at all when the mouse only passes by. You can turn that off in Settings, Look",
          "With the queue open, Record shows the album's songs instead of the queue a second time",
          "The bar and the full views name the performers only, and a long album title no longer pushes the artist away",
          "The stream quality panel is bigger, with icons you can make out",
          "Drift's buttons work with the mouse again. With burn-in protection off for a monitor, the cover and title stay in the middle",
        ],
      },
      {
        title: "Songs and albums",
        gist: "Select several at once, see the quality in every list, and get to the full album from anywhere",
        notes: [
          "Select several songs in any list, or albums among the covers: Ctrl+click for one at a time, Shift+click for a range, Ctrl+A for everything the filter shows, Esc to clear. A bar below plays them now, next or after the queue. Up to 500 at a time, or a whole playlist of any length",
          "An album with only some of its songs in your library has a button to its full version",
          "Right-click a song anywhere to go to its album, in your library or not",
          "Songs show their quality in every list where it's known. Their album sits close by, and only the performers are named, not every writer",
          "The song that's playing has a small wave on it wherever you come across it",
          "An artist Roon lists twice is shown once, with all their albums, when it's clearly the same one. Two people who only share a name stay apart. A button on their page puts it right where hum got it wrong",
          "Tracks shows a song once when its album is in your library more than once",
          "Artists and albums Roon has no picture for get TIDAL's, once it's connected",
          "On a wide window, lists of songs use the whole width in columns",
          "Adding more songs no longer cuts off the ones still being added, and Shuffle on a sorted or filtered playlist plays all of it",
        ],
      },
      {
        title: "Discover and TIDAL",
        gist: "TIDAL has a page of its own, and Discover has its slow pages ready before you open them",
        notes: [
          "TIDAL takes the place of Browse in the menu: everything Roon offers from it, in rows of covers, and the mixes TIDAL makes for you. The rest of Browse was in the menu already, except for composers, who are now next to your artists",
          "Discover gets its slow pages ready in the background, one thing at a time. It stops while you do something or a full-screen game is on",
          "Play all on a TIDAL mix starts right away, and the other songs join the queue as they're found",
          "Deep cuts has far more songs and keeps going as you scroll. Every artist gets a turn before anyone comes back",
          "More to see on every page, with bigger covers that fill the window. Genres have covers too, and show their albums right away",
          "New releases and New artists show how far along they are",
          "Every cover has its right-click menu, also the big picks, new artists and the crate in Dig",
          "Suggestions are no longer by somebody else with the same name",
          "Rediscover's years cover everything that has a date, and each album and song says the month you added it",
        ],
      },
      {
        title: "Stats",
        gist: "Click anything for a page of its own, and look back on your week, month or year",
        notes: [
          "Click any artist, album, song, genre, room, hour, day or figure, go on from there, and play what's on it",
          "Your genres by colour, longer lists of your top artists, songs and albums, your best days and latest nights, and the rooms you listen in",
          "Play your week, month or year as a full-screen look back, made from your covers",
          "From this version on hum remembers which songs you skip and which you hear to the end. Like everything in Stats, that stays on this PC",
        ],
      },
      {
        title: "Playlists",
        gist: "Long ones are read in full, and sorting by date added starts within seconds",
        notes: [
          "Playlists show their cover from Roon or TIDAL, or four covers from inside when they have none",
          "Playlists of more than 5,000 songs are read in full",
          "Sorting by when songs were added puts the newest on top within seconds, and shows how far it is with the rest. A stopped reading goes on where it was",
          "Sorting albums by when you added them also works for albums you only saved songs from on TIDAL",
          "Mood playlists have one song per artist. Somebody only comes back when too few others fit. Ask for an artist by name and you get as many as suit",
        ],
      },
      {
        title: "Looks, and what hum uses",
        gist: "Smooth backgrounds, soft edges, and graphs of what hum takes from your PC",
        notes: [
          "The background is smooth, without the steps and stripes dark covers used to give it",
          "Pages, menus, lists and popups fade out where there's more to scroll to",
          "In the left menu the wavy line goes under the page you're on, also inside an entry you unfolded",
          "Settings uses the width of a wide window, and the shelf fits a low one",
          "Settings, Usage has graphs of what hum took over the last 10 minutes, hour or day, coloured by what it was doing",
        ],
      },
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
          "Rediscover brings back what you haven't heard in ages: albums you added years ago, and songs from your older playlists named after a time that didn't make it onto the newer ones. Time travel plays a few from each",
          "Playlists named after a time, like March 2026, tell it what you play now. What you hear a lot and what was suggested lately wait their turn",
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
