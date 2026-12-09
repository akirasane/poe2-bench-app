//! Localhost WebSocket bridge to the browser extension (extension/). Lets the app tell the
//! extension which URLs it opened and ask it to close them. Loopback only; a connection must
//! come from a browser-extension origin AND carry the secret token (copied once into the extension).
use serde::Serialize;
use serde_json::{Value, json};
use std::{
    io::ErrorKind,
    net::{TcpListener, TcpStream},
    sync::{Arc, Mutex, atomic::{AtomicU32, Ordering}, mpsc},
    time::Duration,
};
use tungstenite::{Message, handshake::server::{ErrorResponse, Request, Response}, http};

pub const PORT: u16 = 47219;

#[derive(Default)]
pub struct Bridge {
    pub token: String,
    tx: Mutex<Option<mpsc::Sender<String>>>,
    seen: AtomicU32,
    expected: AtomicU32,
    /// Called with each `{"type":"prices",...}` message from the extension.
    sink: Mutex<Option<Box<dyn Fn(Value) + Send + Sync>>>,
    /// Version from the connected extension's hello (empty = none yet, or a pre-0.2 extension).
    ext_version: Mutex<String>,
    /// Why the last connection attempt was refused ("origin"/"token"/handshake), for the UI.
    last_reject: Mutex<String>,
}

#[derive(Serialize)]
pub struct Info { pub port: u16, pub token: String, pub connected: bool, pub seen: u32, pub expected: u32, pub ext_version: String, pub last_reject: String }

impl Bridge {
    pub fn new(token: String) -> Arc<Self> { Arc::new(Bridge { token, ..Default::default() }) }
    pub fn set_sink(&self, f: impl Fn(Value) + Send + Sync + 'static) { *self.sink.lock().unwrap() = Some(Box::new(f)); }
    pub fn connected(&self) -> bool { self.tx.lock().unwrap().is_some() }
    fn send(&self, v: Value) -> bool {
        self.tx.lock().unwrap().as_ref().is_some_and(|t| t.send(v.to_string()).is_ok())
    }
    /// Called after the app opens a URL. No-op when no extension is connected.
    pub fn expect(&self, url: &str) {
        if self.send(json!({ "cmd": "expect", "url": url })) { self.expected.fetch_add(1, Ordering::SeqCst); }
    }
    /// Ask the extension to close the tabs it opened for this library URL.
    pub fn close_url(&self, url: &str) -> bool { self.send(json!({ "cmd": "close_url", "url": url })) }
    pub fn close_all(&self) -> Result<(), String> {
        if self.send(json!({ "cmd": "close_all" })) { Ok(()) } else { Err("ยังไม่ได้เชื่อมต่อ extension".into()) }
    }
    pub fn info(&self) -> Info {
        Info { port: PORT, token: self.token.clone(), connected: self.connected(), seen: self.seen.load(Ordering::SeqCst), expected: self.expected.load(Ordering::SeqCst), ext_version: self.ext_version.lock().unwrap().clone(), last_reject: self.last_reject.lock().unwrap().clone() }
    }
}

fn authorize(req: &Request, token: &str) -> Result<(), &'static str> {
    let origin = req.headers().get("origin").and_then(|v| v.to_str().ok()).unwrap_or("");
    if !(origin.starts_with("chrome-extension://") || origin.starts_with("moz-extension://")) { return Err("origin"); }
    let ok = req.uri().query().unwrap_or("").split('&').any(|p| p.strip_prefix("token=") == Some(token));
    if ok { Ok(()) } else { Err("token") }
}

fn handle(b: &Bridge, stream: TcpStream) {
    let cb = |req: &Request, resp: Response| -> Result<Response, ErrorResponse> {
        authorize(req, &b.token).map(|_| resp).map_err(|why| {
            let origin = req.headers().get("origin").and_then(|v| v.to_str().ok()).unwrap_or("(none)");
            *b.last_reject.lock().unwrap() = format!("{why} · origin {}", origin.chars().take(40).collect::<String>());
            http::Response::builder().status(403).body(Some(format!("forbidden: {why}"))).unwrap()
        })
    };
    let Ok(mut ws) = tungstenite::accept_hdr(stream, cb) else {
        let mut r = b.last_reject.lock().unwrap();
        if r.is_empty() { *r = "handshake ไม่สมบูรณ์".into(); }
        return;
    };
    b.last_reject.lock().unwrap().clear();
    let _ = ws.get_ref().set_read_timeout(Some(Duration::from_millis(200)));
    let (tx, rx) = mpsc::channel::<String>();
    *b.tx.lock().unwrap() = Some(tx);
    b.ext_version.lock().unwrap().clear();
    loop {
        while let Ok(m) = rx.try_recv() {
            if ws.send(Message::text(m)).is_err() { *b.tx.lock().unwrap() = None; return; }
        }
        match ws.read() {
            Ok(Message::Text(t)) => {
                if let Ok(v) = serde_json::from_str::<Value>(&t) {
                    if v["type"] == "tab" && v["event"] == "opened" { b.seen.fetch_add(1, Ordering::SeqCst); }
                    if v["type"] == "hello" {
                        *b.ext_version.lock().unwrap() = v["version"].as_str().unwrap_or("").to_string();
                    }
                    if v["type"] == "prices" || v["type"] == "active" {
                        if let Some(f) = b.sink.lock().unwrap().as_ref() { f(v); }
                    }
                }
            }
            Ok(Message::Close(_)) => break,
            Ok(_) => {}
            Err(tungstenite::Error::Io(e)) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {}
            Err(_) => break,
        }
    }
    *b.tx.lock().unwrap() = None;
}

pub fn serve(listener: TcpListener, b: Arc<Bridge>) {
    for s in listener.incoming().flatten() {
        let b = b.clone();
        std::thread::spawn(move || handle(&b, s));
    }
}

/// Bind loopback only. Returns None when the port is taken (bridge then stays disconnected).
pub fn start(b: Arc<Bridge>) -> Option<()> {
    let l = TcpListener::bind(("127.0.0.1", PORT)).ok()?;
    std::thread::spawn(move || serve(l, b));
    Some(())
}

pub fn load_token(path: &std::path::Path) -> String {
    if let Ok(t) = std::fs::read_to_string(path) { if t.trim().len() >= 32 { return t.trim().into(); } }
    let mut raw = [0u8; 16];
    getrandom::fill(&mut raw).expect("os rng");
    let t: String = raw.iter().map(|x| format!("{x:02x}")).collect();
    let _ = std::fs::write(path, &t);
    t
}

#[cfg(test)]
mod tests {
    use super::*;
    use tungstenite::client::IntoClientRequest;

    fn client(port: u16, token: &str, origin: &str) -> Result<tungstenite::WebSocket<tungstenite::stream::MaybeTlsStream<TcpStream>>, tungstenite::Error> {
        let mut r = format!("ws://127.0.0.1:{port}/?token={token}").into_client_request().unwrap();
        r.headers_mut().insert("origin", origin.parse().unwrap());
        tungstenite::connect(r).map(|(w, _)| w)
    }
    fn wait(f: impl Fn() -> bool) -> bool {
        for _ in 0..100 { if f() { return true; } std::thread::sleep(Duration::from_millis(50)); }
        false
    }

    #[test]
    fn auth_and_message_flow() {
        let b = Bridge::new("t0k".into());
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        let b2 = b.clone();
        std::thread::spawn(move || serve(l, b2));

        assert!(client(port, "bad", "chrome-extension://abc").is_err(), "wrong token rejected");
        assert!(client(port, "t0k", "https://evil.example").is_err(), "web page origin rejected");
        assert!(wait(|| b.info().last_reject.starts_with("origin")), "reason shown: {}", b.info().last_reject);
        assert!(!b.connected());
        assert!(b.close_all().is_err());

        let mut ws = client(port, "t0k", "moz-extension://abc").expect("good client");
        assert!(wait(|| b.connected()));
        assert_eq!(b.info().last_reject, "", "cleared after a good connection");
        b.expect("https://www.pathofexile.com/trade2/search/poe2/Standard/x");
        match ws.read().unwrap() {
            Message::Text(t) => assert_eq!(serde_json::from_str::<Value>(&t).unwrap()["cmd"], "expect"),
            m => panic!("{m:?}"),
        }
        ws.send(Message::text(r#"{"type":"tab","event":"opened","url":"u"}"#)).unwrap();
        assert!(wait(|| b.info().seen == 1));
        assert_eq!(b.info().ext_version, "", "no version before hello");
        ws.send(Message::text(r#"{"type":"hello","browser":"t","version":"0.2.0"}"#)).unwrap();
        assert!(wait(|| b.info().ext_version == "0.2.0"));
        let got = Arc::new(Mutex::new(Vec::<Value>::new()));
        let g2 = got.clone();
        b.set_sink(move |v| g2.lock().unwrap().push(v));
        ws.send(Message::text(r#"{"type":"prices","url":"u","prices":[{"amount":1.0,"currency":"Exalted Orb"}]}"#)).unwrap();
        assert!(wait(|| got.lock().unwrap().len() == 1));
        assert_eq!(got.lock().unwrap()[0]["prices"][0]["currency"], "Exalted Orb");
        ws.send(Message::text(r#"{"type":"active","url":"u"}"#)).unwrap();
        assert!(wait(|| got.lock().unwrap().len() == 2));
        assert_eq!(got.lock().unwrap()[1]["type"], "active");
        assert_eq!(b.info().expected, 1);
        b.close_all().unwrap();
        match ws.read().unwrap() {
            Message::Text(t) => assert_eq!(serde_json::from_str::<Value>(&t).unwrap()["cmd"], "close_all"),
            m => panic!("{m:?}"),
        }
        drop(ws);
        assert!(wait(|| !b.connected()));
    }
}
