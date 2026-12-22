//! SOOD: how Roon apps find the Roon Server on the local network (UDP 9003).

use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::time::Duration;

use tokio::net::UdpSocket;
use tokio::sync::mpsc;

const SERVICE: &str = "00720724-5143-4a9b-abac-0e50cba674bb";
const MULTICAST: Ipv4Addr = Ipv4Addr::new(239, 255, 90, 90);
const PORT: u16 = 9003;

#[derive(Debug, Clone, PartialEq)]
pub struct Found {
    pub id: String,
    pub host: String,
    pub port: u16,
    pub name: String,
}

fn query() -> Vec<u8> {
    let mut b = b"SOOD\x02Q".to_vec();
    for (k, v) in [("query_service_id", SERVICE.to_string()), ("_tid", uuid::Uuid::new_v4().to_string())] {
        b.push(k.len() as u8);
        b.extend_from_slice(k.as_bytes());
        b.extend_from_slice(&(v.len() as u16).to_be_bytes());
        b.extend_from_slice(v.as_bytes());
    }
    b
}

fn reply(b: &[u8], from: IpAddr) -> Option<Found> {
    if b.get(..5)? != b"SOOD\x02" {
        return None;
    }
    let mut props = HashMap::new();
    let mut i = 6;
    while i < b.len() {
        let n = b[i] as usize;
        let key = std::str::from_utf8(b.get(i + 1..i + 1 + n)?).ok()?;
        i += 1 + n;
        let len = u16::from_be_bytes([*b.get(i)?, *b.get(i + 1)?]) as usize;
        i += 2;
        if len == 0xffff {
            continue;
        }
        props.insert(key, std::str::from_utf8(b.get(i..i + len)?).ok()?);
        i += len;
    }
    if props.get("service_id") != Some(&SERVICE) {
        return None;
    }
    Some(Found {
        id: props.get("unique_id")?.to_string(),
        host: props.get("_replyaddr").map_or(from.to_string(), |s| s.to_string()),
        port: props.get("http_port").and_then(|p| p.parse().ok()).unwrap_or(9330),
        name: props.get("name").unwrap_or(&"Roon Server").to_string(),
    })
}

/// Asks on every network adapter (a PC with a VPN, Hyper-V or WSL has several) and collects
/// the answers for `wait`.
pub async fn find(wait: Duration) -> Vec<Found> {
    let mut nets: Vec<(Ipv4Addr, Ipv4Addr)> = vec![(Ipv4Addr::UNSPECIFIED, Ipv4Addr::BROADCAST)];
    for i in if_addrs::get_if_addrs().unwrap_or_default() {
        if let if_addrs::IfAddr::V4(a) = i.addr {
            nets.push((a.ip, a.broadcast.unwrap_or(Ipv4Addr::BROADCAST)));
        }
    }
    let (tx, mut rx) = mpsc::unbounded_channel();
    let mut tasks = Vec::new();
    for (ip, broadcast) in nets {
        let tx = tx.clone();
        tasks.push(tokio::spawn(async move {
            let Ok(s) = UdpSocket::bind(SocketAddr::from((ip, 0))).await else { return };
            let _ = s.set_broadcast(true);
            let q = query();
            for to in [MULTICAST, broadcast] {
                let _ = s.send_to(&q, (to, PORT)).await;
            }
            let mut buf = [0u8; 4096];
            loop {
                // Windows reports an unreachable port as an error here; keep listening.
                match s.recv_from(&mut buf).await {
                    Ok((n, from)) => {
                        if let Some(f) = reply(&buf[..n], from.ip()) {
                            let _ = tx.send(f);
                        }
                    }
                    Err(_) => tokio::time::sleep(Duration::from_millis(50)).await,
                }
            }
        }));
    }
    let mut found: Vec<Found> = Vec::new();
    let end = tokio::time::sleep(wait);
    tokio::pin!(end);
    loop {
        tokio::select! {
            f = rx.recv() => if let Some(f) = f && !found.iter().any(|x| x.id == f.id) {
                found.push(f);
                // One is nearly always all there is: wait only a moment for others.
                end.as_mut().reset(tokio::time::Instant::now() + Duration::from_millis(300));
            },
            _ = &mut end => break,
        }
    }
    tasks.iter().for_each(|t| t.abort());
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    fn prop(b: &mut Vec<u8>, k: &str, v: &str) {
        b.push(k.len() as u8);
        b.extend_from_slice(k.as_bytes());
        b.extend_from_slice(&(v.len() as u16).to_be_bytes());
        b.extend_from_slice(v.as_bytes());
    }

    #[test]
    fn reads_a_reply() {
        let mut b = b"SOOD\x02R".to_vec();
        for (k, v) in [("service_id", SERVICE), ("unique_id", "abc"), ("http_port", "9331"), ("name", "Rock")] {
            prop(&mut b, k, v);
        }
        let ip = IpAddr::from([10, 0, 0, 9]);
        let f = reply(&b, ip).unwrap();
        assert_eq!(f, Found { id: "abc".into(), host: "10.0.0.9".into(), port: 9331, name: "Rock".into() });
        for cut in 0..b.len() {
            let _ = reply(&b[..cut], ip); // never panics
        }
        assert!(reply(&query(), ip).is_none());
    }
}
