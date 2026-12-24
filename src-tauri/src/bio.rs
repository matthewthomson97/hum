//! Who an artist is: where they're from and since when, from MusicBrainz, and what Wikipedia says
//! about them. The only thing sent is the artist's name, and then the ids and the page these give for
//! it. Which albums are there helps to tell people with the same name apart, and that happens here.

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// What's kept of an article. The rest is a click away.
const LONG: usize = 7000;

#[derive(Clone, Default, Serialize, Deserialize, PartialEq, Debug)]
pub struct Bio {
    /// "From Paris, France" and "1993 to 2021".
    pub facts: Vec<String>,
    pub text: Vec<Part>,
    /// The article, to read on and because its licence asks for it.
    pub url: String,
    /// There's more in the article.
    pub more: bool,
}
#[derive(Clone, Default, Serialize, Deserialize, PartialEq, Debug)]
pub struct Part {
    /// The heading; the beginning has none.
    pub h: String,
    pub p: Vec<String>,
}

/// Where someone's from and since when, from an artist at MusicBrainz.
pub fn facts(a: &Value) -> Vec<String> {
    let name = |k: &str| a[k]["name"].as_str().filter(|n| !n.is_empty());
    let year = |k: &str| a["life-span"][k].as_str().and_then(|d| d.get(..4)).filter(|y| y.bytes().all(|b| b.is_ascii_digit()));
    let (from, area, begin, end) = (name("begin-area"), name("area"), year("begin"), year("end"));
    let ended = a["life-span"]["ended"] == true;
    let place = match (from, area) {
        (Some(f), Some(c)) if f != c => Some(format!("{f}, {c}")),
        (Some(x), _) | (None, Some(x)) => Some(the(x)),
        _ => None,
    };
    let mut out = Vec::new();
    if a["type"] == "Person" {
        // Where somebody was born needn't be in the country they're counted under.
        match (begin, from) {
            (Some(y), Some(f)) => out.push(format!("Born {y} in {}", the(f))),
            (Some(y), None) => out.push(format!("Born {y}")),
            (None, Some(f)) => out.push(format!("Born in {}", the(f))),
            _ => {}
        }
        if from.is_none() {
            out.extend(area.map(|c| format!("From {}", the(c))));
        }
        out.extend(end.map(|y| format!("Died {y}")));
    } else {
        out.extend(place.map(|p| format!("From {p}")));
        match (begin, end) {
            (Some(b), Some(e)) if b == e => out.push(b.into()),
            (Some(b), Some(e)) => out.push(format!("{b} to {e}")),
            (Some(b), None) if !ended => out.push(format!("Since {b}")),
            (Some(b), None) => out.push(format!("Began in {b}")),
            (None, Some(e)) => out.push(format!("Until {e}")),
            _ => {}
        }
    }
    out
}
fn the(place: &str) -> String {
    if place.starts_with("United ") || matches!(place, "Netherlands" | "Philippines" | "Bahamas" | "Dominican Republic" | "Czech Republic") { format!("the {place}") } else { place.into() }
}

/// Their number at Wikidata, "Q185828", which knows the article about them.
pub fn wikidata(a: &Value) -> Option<String> {
    let l = a["relations"].as_array()?;
    let url = l.iter().find(|r| r["type"] == "wikidata" && r["ended"] != true)?["url"]["resource"].as_str()?;
    let q = url.rsplit('/').next()?;
    (q.starts_with('Q') && q.len() > 1 && q[1..].bytes().all(|b| b.is_ascii_digit())).then(|| q.into())
}
pub fn article(r: &Value, q: &str) -> Option<String> {
    r["entities"][q]["sitelinks"]["enwiki"]["title"].as_str().map(str::to_string)
}
/// Where that article is, for a browser.
pub fn address(title: &str) -> String {
    let mut u = reqwest::Url::parse("https://en.wikipedia.org/wiki/").expect("a plain address");
    if let Ok(mut p) = u.path_segments_mut() {
        p.pop().push(&title.replace(' ', "_"));
    }
    u.into()
}

/// Sections that are lists or for scholars. Without their tables, there's nothing left of them to read.
const DULL: [&str; 32] = [
    "discography", "references", "external links", "see also", "notes", "further reading", "awards", "awards and nominations", "accolades", "filmography", "band members", "members", "personnel", "bibliography", "videography", "sources", "citations", "footnotes", "tours", "concert tours",
    "works", "selected discography", "singles", "albums", "studio albums", "awards and honors", "awards and honours", "notes and references", "list of works", "timeline", "line-up", "lineup",
];

/// An article as plain text, cut into its sections, and whether there's more of it.
pub fn parts(text: &str) -> (Vec<Part>, bool) {
    let mut out = vec![Part::default()];
    // How deep the section is that's being left out.
    let (mut dull, mut n, mut more) = (0, 0, false);
    for line in text.lines().map(str::trim).filter(|l| !l.is_empty()) {
        let deep = line.bytes().take_while(|b| *b == b'=').count();
        if deep >= 2 && line.ends_with("==") && line.len() > deep * 2 {
            if dull > 0 && deep > dull {
                continue;
            }
            let h = line.trim_matches('=').trim();
            dull = if DULL.contains(&h.to_lowercase().as_str()) { deep } else { 0 };
            if dull == 0 {
                out.push(Part { h: h.into(), p: vec![] });
            }
            continue;
        }
        if dull > 0 {
            continue;
        }
        if n >= LONG {
            more = true;
            break;
        }
        let p = tidy(line);
        n += p.len();
        out.last_mut().expect("there's one from the start").p.push(p);
    }
    out.retain(|x| !x.p.is_empty());
    (out, more)
}
/// Taking out how a name is pronounced leaves "( ; born 1975)" or "()" behind.
fn tidy(s: &str) -> String {
    let mut s = s.split_whitespace().collect::<Vec<_>>().join(" ");
    loop {
        let was = s.len();
        for (a, b) in [("( ", "("), ("(;", "("), ("(,", "("), (" )", ")"), (" ()", ""), ("()", ""), (" ,", ",")] {
            s = s.replace(a, b);
        }
        if s.len() == was {
            return s;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn where_from_and_since_when() {
        let a = |kind: &str, from: &str, area: &str, begin: Option<&str>, end: Option<&str>| facts(&json!({ "type": kind, "begin-area": { "name": from }, "area": { "name": area }, "life-span": { "begin": begin, "end": end, "ended": end.is_some() } }));
        assert_eq!(a("Group", "Paris", "France", Some("1993"), Some("2021-02-22")), ["From Paris, France", "1993 to 2021"]);
        assert_eq!(a("Group", "", "United States", Some("2015-06"), None), ["From the United States", "Since 2015"]);
        assert_eq!(a("Person", "London", "Sri Lanka", Some("1975-07-18"), None), ["Born 1975 in London"]);
        assert_eq!(a("Person", "", "Iceland", None, None), ["From Iceland"]);
        assert_eq!(a("Person", "Hawthorne", "United States", Some("1942-06-20"), Some("2025-06-11")), ["Born 1942 in Hawthorne", "Died 2025"]);
        assert!(facts(&json!({ "begin-area": null, "life-span": { "begin": null } })).is_empty());
    }

    #[test]
    fn the_way_to_the_article() {
        let a = json!({ "relations": [{ "type": "discogs", "url": { "resource": "https://www.discogs.com/artist/1" } }, { "type": "wikidata", "url": { "resource": "https://www.wikidata.org/wiki/Q185828" } }] });
        assert_eq!(wikidata(&a).as_deref(), Some("Q185828"));
        assert_eq!(wikidata(&json!({ "relations": [{ "type": "wikidata", "url": { "resource": "https://x/Q1&ids=2" } }] })), None);
        assert_eq!(article(&json!({ "entities": { "Q1": { "sitelinks": { "enwiki": { "title": "Low (band)" } } } } }), "Q1").as_deref(), Some("Low (band)"));
        assert_eq!(article(&json!({ "entities": { "Q1": { "sitelinks": {} } } }), "Q1"), None);
        assert_eq!(address("AC/DC"), "https://en.wikipedia.org/wiki/AC%2FDC");
        assert_eq!(address("Low (band)"), "https://en.wikipedia.org/wiki/Low_(band)");
    }

    #[test]
    fn an_article_without_its_lists() {
        let (l, more) = parts("Low ( ; formed 1993) were a band.\n\n\n== History ==\n\n=== 1993 ===\nThey began.\n\n== Discography ==\nStudio albums\n=== Live ===\nOne Night\n\n== Legacy ==\nMany.\n== References ==\n");
        assert!(!more);
        assert_eq!(l.iter().map(|x| (x.h.as_str(), x.p.join("|"))).collect::<Vec<_>>(), [("", "Low (formed 1993) were a band.".into()), ("1993", "They began.".into()), ("Legacy", "Many.".to_string())]);
        assert_eq!(tidy("Björk () sings, ( , ) and a = b"), "Björk sings, and a = b");
        let long = format!("{}\n", "word ".repeat(300)).repeat(20);
        let (l, more) = parts(&long);
        assert!(more && l[0].p.len() < 8);
        assert_eq!(parts(""), (vec![], false));
    }
}
