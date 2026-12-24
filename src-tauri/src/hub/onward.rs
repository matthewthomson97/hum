//! Playing on from a song: the others in its list follow it. Roon takes them one at a time, so only
//! the next fifty go into its queue, and one more each time one is over. The rest waits here, and on
//! disk for when hum is closed in the meantime.

use std::collections::VecDeque;

use super::*;

/// How many wait in Roon's queue. They also play on when hum isn't there to add more.
const AHEAD: usize = 50;
/// With this many in a row that Roon can't find, the list isn't what it was.
const LOST: usize = 20;
/// What comes within this time is one change to the queue.
const MOMENT: Duration = Duration::from_millis(700);
/// A song that isn't playing after this long may never do.
const STARTS: Duration = Duration::from_secs(12);

#[derive(Clone, Serialize, Deserialize)]
pub(super) struct Onward {
    #[serde(skip)]
    id: u64,
    /// The room, by one of its outputs: the id of a room changes when it's grouped.
    output: String,
    /// What the list is called.
    from: String,
    rest: VecDeque<Ref>,
    /// The titles in the queue as last seen, to know it again after a break.
    line: Vec<String>,
    /// It's over, or in another room now.
    #[serde(skip)]
    wake: Arc<Notify>,
}

/// On its album's page a song has its number in front: "3. " or "1-3. ".
pub(super) fn unnumbered(s: &str) -> &str {
    match s.split_once(". ") {
        Some((n, t)) if !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit() || b == b'-') => t,
        _ => s,
    }
}
pub(super) fn title(s: &str) -> String {
    unnumbered(s).trim().to_lowercase()
}
fn titles(q: &[Value]) -> Vec<String> {
    q.iter().map(|i| title(&crate::browse::clean(i["three_line"]["line1"].as_str().unwrap_or("")))).collect()
}
fn ids(q: &[Value]) -> Vec<u64> {
    q.iter().filter_map(|i| i["queue_item_id"].as_u64()).collect()
}

/// Whether it's still the same queue. If nothing that was waiting is left, something else was put on
/// or it was cleared, here or in another of Roon's apps.
fn goes_on(was: &[u64], is: &[u64]) -> bool {
    let waiting = if was.len() > 1 { &was[1..] } else { was };
    waiting.iter().any(|i| is.contains(i))
}
/// The same after a break, when the numbers may be others: most of it must be known.
fn known(was: &[String], is: &[String]) -> bool {
    !is.is_empty() && is.iter().filter(|t| was.contains(t)).count() * 2 >= is.len()
}

impl Hub {
    pub(super) fn onward_read(dir: &std::path::Path) -> Vec<Onward> {
        let mut l: Vec<Onward> = store::read(&dir.join("onward.json"));
        for (n, o) in l.iter_mut().enumerate() {
            // Those of this run count up from one.
            o.id = u64::MAX - n as u64;
        }
        l
    }

    pub(super) fn onward_value(&self) -> Value {
        let l = self.onward.lock().unwrap();
        l.iter().map(|o| json!({ "output": o.output, "from": o.from, "left": o.rest.len() })).collect()
    }

    fn onward_changed(&self) {
        store::write(&self.dir.join("onward.json"), &*self.onward.lock().unwrap());
        self.tell("onward", self.onward_value());
    }

    fn onward_drop(&self, which: impl Fn(&Onward) -> bool) {
        let gone = {
            let mut l = self.onward.lock().unwrap();
            let n = l.len();
            l.retain(|o| {
                let go = which(o);
                if go {
                    o.wake.notify_one();
                }
                !go
            });
            l.len() < n
        };
        if gone {
            self.onward_changed();
        }
    }

    /// Something else is put on in this room, or no more is wanted. What's in Roon's queue stays there.
    pub(super) fn onward_end(&self, zone: &str) {
        let outs = self.outputs(zone);
        self.onward_drop(|o| outs.contains(&o.output));
    }
    pub(super) fn onward_end_all(&self) {
        self.onward_drop(|_| true);
    }

    /// Of a room, by its own id or that of an output.
    fn outputs(&self, zone: &str) -> Vec<String> {
        let st = self.state.lock().unwrap();
        let of = |z: &Value| -> Vec<String> { z["outputs"].as_array().into_iter().flatten().filter_map(|o| o["output_id"].as_str().map(str::to_string)).collect() };
        st.zones.iter().find(|z| z["zone_id"] == zone || of(z).iter().any(|o| o == zone)).map(of).unwrap_or_default()
    }
    fn room_of(&self, output: &str) -> Option<String> {
        let st = self.state.lock().unwrap();
        let z = st.zones.iter().find(|z| z["outputs"].as_array().is_some_and(|l| l.iter().any(|o| o["output_id"] == output)))?;
        z["zone_id"].as_str().map(str::to_string)
    }

    /// The music moved to another room, and what follows goes with it.
    pub(super) fn onward_move(&self, from: &str, to: &str) {
        let (from, to) = (self.outputs(from), self.outputs(to));
        let Some(first) = to.first().filter(|_| !from.is_empty()) else { return };
        self.onward_drop(|o| to.contains(&o.output));
        for o in self.onward.lock().unwrap().iter_mut().filter(|o| from.contains(&o.output)) {
            o.output = first.clone();
            o.wake.notify_one();
        }
        self.onward_changed();
    }

    /// Starts the first of these. The others follow in their order.
    pub(super) async fn play_on(self: &Arc<Self>, mut refs: VecDeque<Ref>, zone: &str, from: String) -> Result<Value, String> {
        let conn = self.conn()?;
        let Some(first) = refs.pop_front() else { return Err("There's nothing here to play.".into()) };
        let id = self.job.fetch_add(1, Ordering::SeqCst) + 1;
        self.tell("job", Value::Null);
        // In its place before the song starts, so that whatever is put on next finds and ends it.
        if let Some(output) = self.outputs(zone).into_iter().next().filter(|_| !refs.is_empty()) {
            let line = first.path.last().map(|s| title(&s.t)).into_iter().collect();
            self.onward.lock().unwrap().push(Onward { id, output, from, rest: refs, line, wake: Arc::default() });
        }
        if let Err(e) = self.act(&conn, &first, Act::Now, zone, &|| {}).await {
            self.onward_drop(|o| o.id == id);
            return Err(e);
        }
        tokio::spawn(self.clone().onward_run(conn, id, true));
        Ok(json!({ "played": 1, "missed": 0 }))
    }

    /// Goes on with what was still to come when the connection was lost, or hum closed.
    pub(super) fn onward_again(self: &Arc<Self>, conn: &Arc<Conn>) {
        for o in self.onward.lock().unwrap().iter() {
            tokio::spawn(self.clone().onward_run(conn.clone(), o.id, false));
        }
    }

    fn onward_get<T>(&self, id: u64, f: impl FnOnce(&mut Onward) -> T) -> Option<T> {
        self.onward.lock().unwrap().iter_mut().find(|o| o.id == id).map(f)
    }

    /// Waits for what was just put on to really play. Until then Roon can say yes to what's queued
    /// behind it and add nothing. Not when it's no longer wanted.
    pub(super) async fn begun(&self, zone: &str, song: Option<&str>, still: impl Fn() -> bool) {
        let since = Instant::now();
        while since.elapsed() < STARTS && still() {
            // What's known of the room is a moment old.
            tokio::time::sleep(Duration::from_millis(250)).await;
            let Some(z) = self.room_of(zone).or_else(|| Some(zone.into())).and_then(|z| self.zone(&z)) else { return };
            let on = z["now_playing"]["three_line"]["line1"].as_str().map(|t| title(&crate::browse::clean(t)));
            if z["state"] == "playing" && song.is_none_or(|s| on == Some(title(s))) {
                return;
            }
        }
    }

    /// Adds the next `n` to the end of the queue, each once the one before it is there: Roon's yes
    /// doesn't mean that it is.
    async fn onward_add(&self, conn: &Conn, id: u64, output: &str, line: &mut Line, was: &mut Vec<u64>, n: usize) -> Added {
        let Some(wake) = self.onward_get(id, |o| o.wake.clone()) else { return Added::Over };
        let (mut added, mut missed) = (0, 0);
        while added < n {
            // A lot that's being added goes in as one.
            let _one = self.adding.lock().await;
            while let Heard::Change = line.hear(Duration::ZERO).await {}
            if self.onward_get(id, |o| o.output == output) != Some(true) {
                return Added::Again;
            }
            let now = ids(&line.q);
            if !goes_on(was, &now) {
                self.onward_drop(|o| o.id == id);
                return Added::Over;
            }
            *was = now;
            let Some(r) = self.onward_get(id, |o| o.rest.pop_front()).flatten() else { break };
            let mut there = false;
            // A second time only where the song before it did go in, or a whole album that's gone
            // takes minutes.
            for _ in 0..if missed == 0 { 2 } else { 1 } {
                match self.act(conn, &r, Act::Queue, output, &|| {}).await {
                    Ok(answer) => match tokio::select! { h = line.gains(was) => h, _ = wake.notified() => Heard::Over } {
                        Heard::Change => {
                            *was = ids(&line.q);
                            there = true;
                            break;
                        }
                        Heard::Quiet => {
                            if let Some(t) = unplayable::song_of(&answer) {
                                self.doubt(t);
                            }
                        }
                        Heard::Over => return Added::Again,
                    },
                    Err(_) if conn.is_closed() => {
                        self.onward_get(id, |o| o.rest.push_front(r));
                        return Added::Over;
                    }
                    // It wasn't even asked to add it, so it still can be.
                    Err(e) if e == NO_ANSWER => {}
                    Err(_) => break,
                }
            }
            if there {
                (added, missed) = (added + 1, 0);
                self.onward_get(id, |o| o.line.extend(r.path.last().map(|s| title(&s.t))));
                if added % 10 == 0 {
                    self.onward_changed();
                }
            } else {
                missed += 1;
            }
            if missed == LOST {
                self.onward_drop(|o| o.id == id);
                return Added::Over;
            }
        }
        if self.onward_get(id, |o| o.rest.is_empty()) == Some(true) {
            self.onward_drop(|o| o.id == id);
            return Added::Over;
        }
        self.onward_changed();
        Added::All
    }

    /// Keeps the queue filled until the list is through, something else is put on, or the connection
    /// goes. `new` ones have only their first song in the queue.
    async fn onward_run(self: Arc<Self>, conn: Arc<Conn>, id: u64, new: bool) {
        let Some(wake) = self.onward_get(id, |o| o.wake.clone()) else { return };
        if new {
            let Some((output, first)) = self.onward_get(id, |o| (o.output.clone(), o.line.first().cloned())) else { return };
            self.begun(&output, first.as_deref(), || self.onward_get(id, |_| ()).is_some()).await;
        }
        // Its queue was only just replaced, so there's nothing to know it by.
        let mut fresh = new;
        while !conn.is_closed() {
            let Some(output) = self.onward_get(id, |o| o.output.clone()) else { return };
            // Its speaker can be off for now.
            let Some(zone) = self.room_of(&output) else {
                tokio::select! { _ = wake.notified() => {}, _ = tokio::time::sleep(Duration::from_secs(5)) => {} }
                continue;
            };
            // Well away from those of the queue on screen.
            let key = 1_000_000_000 + self.watching.fetch_add(1, Ordering::SeqCst);
            let body = json!({ "zone_or_output_id": zone, "max_item_count": QUEUE_MAX, "subscription_key": key });
            let Ok((sub, rx)) = conn.subscribe(&format!("{TRANSPORT}/subscribe_queue"), body) else { return };
            let (mut line, mut was): (Line, Option<Vec<u64>>) = (Line { rx, q: vec![] }, None);
            loop {
                let mut heard = tokio::select! {
                    h = line.hear(Duration::from_secs(60)) => h,
                    _ = wake.notified() => break,
                };
                if let Heard::Quiet = heard {
                    if self.room_of(&output).as_ref() == Some(&zone) { continue }
                    break;
                }
                while let Heard::Change = heard {
                    heard = line.hear(MOMENT).await;
                }
                // The music has gone to another room, which is why this one is empty.
                if matches!(heard, Heard::Over) || self.onward_get(id, |o| o.output == output) != Some(true) {
                    break;
                }
                let (now, names) = (ids(&line.q), titles(&line.q));
                let Some(same) = self.onward_get(id, |o| was.as_ref().map_or_else(|| fresh || known(&o.line, &names), |w| goes_on(w, &now))) else { break };
                if !same {
                    self.onward_drop(|o| o.id == id);
                    break;
                }
                fresh = false;
                self.onward_get(id, |o| o.line = names);
                // The first one is playing.
                let short = (AHEAD + 1).saturating_sub(line.q.len());
                let mut now = now;
                if short > 0 && !matches!(self.onward_add(&conn, id, &output, &mut line, &mut now, short).await, Added::All) {
                    break;
                }
                was = Some(now);
            }
            conn.forget(sub);
            let _ = conn.ask(&format!("{TRANSPORT}/unsubscribe_queue"), Some(json!({ "subscription_key": key })), Some(Duration::from_secs(3))).await;
            // A room that was just grouped or given the music takes a moment.
            tokio::time::sleep(Duration::from_secs(1)).await;
        }
    }
}

enum Added {
    All,
    /// The room or its queue is another now, so it's looked at again.
    Again,
    Over,
}
enum Heard {
    Change,
    Quiet,
    Over,
}

/// A room's queue, as Roon keeps telling it.
struct Line {
    rx: tokio::sync::mpsc::UnboundedReceiver<crate::moo::Msg>,
    q: Vec<Value>,
}
impl Line {
    async fn hear(&mut self, wait: Duration) -> Heard {
        match tokio::time::timeout(wait, self.rx.recv()).await {
            Err(_) => return Heard::Quiet,
            Ok(Some(m)) if m.verb != "COMPLETE" => {
                if m.name == "Subscribed" {
                    self.q = m.body["items"].as_array().cloned().unwrap_or_default();
                } else {
                    apply_queue(&mut self.q, &m.body);
                }
            }
            Ok(_) => return Heard::Over,
        }
        Heard::Change
    }

    /// Whether anything comes in that wasn't there.
    async fn gains(&mut self, was: &[u64]) -> Heard {
        let until = Instant::now() + SHOWS_UP;
        loop {
            if ids(&self.q).iter().any(|i| !was.contains(i)) {
                return Heard::Change;
            }
            match self.hear(until.saturating_duration_since(Instant::now())).await {
                Heard::Change => {}
                h => return h,
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_same_queue_or_another() {
        assert!(goes_on(&[1, 2, 3], &[2, 3]) && goes_on(&[1, 2, 3], &[3]) && goes_on(&[1], &[1, 9]));
        // Something else, cleared but for the song that's playing, and empty.
        assert!(!goes_on(&[1, 2, 3], &[7]) && !goes_on(&[1, 2, 3], &[1]) && !goes_on(&[1, 2], &[]));
        let l = |s: &str| s.split(' ').map(str::to_string).collect::<Vec<_>>();
        assert!(known(&l("a b c d"), &l("c d")) && known(&l("a b c d"), &l("c x")));
        assert!(!known(&l("a b c d"), &l("c x y")) && !known(&l("a"), &[]));
    }

    #[test]
    fn a_title_without_its_number() {
        assert_eq!([title("3. Fuse"), title("1-12. Fuse"), title("Mr. Fuse"), title("99")], ["fuse", "fuse", "mr. fuse", "99"]);
    }
}
