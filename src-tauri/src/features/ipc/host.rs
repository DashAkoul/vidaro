//! Headless native-messaging relay.
//!
//! Browsers launch the native host themselves and speak the stdio protocol with
//! it. Vidaro is a single-instance GUI app, so a second process would either
//! open a second window or be terminated by the single-instance guard. This
//! module runs *before* Tauri is initialised: it creates no window, and simply
//! forwards each message to the running GUI process over the loopback bridge.
//!
//! When the GUI is not running the relay answers with a clear error, which the
//! extension surfaces as "open Vidaro".

use std::io::{Read, Write};
use std::net::TcpStream;
use std::path::PathBuf;

use crate::core::paths::AppPaths;
use crate::features::ipc::{bridge, registration};

/// Chrome's own limit is 1 MiB.
const MAX_MESSAGE_BYTES: usize = 1024 * 1024;

/// True when the process was started by a browser as its native host.
///
/// Chrome passes `chrome-extension://<id>/` as the first argument. Firefox is
/// different: it passes the path of the host manifest as the first argument
/// and the add-on id as the second one (see its `NativeMessaging` launcher).
/// Treating a Firefox launch as a normal start opened the GUI instead of the
/// relay, so the browser saw EOF immediately and reported "Vidaro closed the
/// connection".
pub fn is_host_invocation(args: &[String]) -> bool {
    if args.iter().any(|a| a == "--native-messaging") {
        return true;
    }
    let Some(first) = args.get(1) else {
        return false;
    };
    if first.starts_with("chrome-extension://") || first.starts_with("moz-extension://") {
        return true;
    }
    // Firefox: <path to com.vidaro.downloader.json> <add-on id>. Accept
    // either half on its own as well: browser versions and launch shapes have
    // varied, and misreading a host launch opens the GUI instead of relaying,
    // which the browser reports as a dropped connection.
    if first.to_ascii_lowercase().ends_with(".json") {
        return true;
    }
    args.iter()
        .skip(1)
        .any(|arg| arg == registration::FIREFOX_EXTENSION_ID)
}

/// Append one line for every browser-launched process.
///
/// A host that is not recognised falls through to the GUI and is terminated
/// by the single-instance guard, so the browser only sees EOF. This log keeps
/// the actual argv available when that happens again.
pub fn log_launch(kind: &str) {
    let Some(appdata) = std::env::var_os("APPDATA") else {
        return;
    };
    let dir = PathBuf::from(appdata).join(crate::core::paths::APP_ID);
    let path = dir.join("native-host.log");
    if std::fs::metadata(&path)
        .map(|meta| meta.len() > 128 * 1024)
        .unwrap_or(false)
    {
        let _ = std::fs::remove_file(&path);
    }
    let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
    else {
        return;
    };
    let args: Vec<String> = std::env::args().skip(1).collect();
    let cwd = std::env::current_dir().unwrap_or_default();
    let _ = writeln!(
        file,
        "{kind} pid={} args={args:?} cwd={}",
        std::process::id(),
        cwd.display()
    );
}

/// Read messages from the browser, relay them, write the answers back.
pub fn run() -> ! {
    let paths = AppPaths::standalone();
    let mut stdin = std::io::stdin().lock();
    let mut stdout = std::io::stdout().lock();

    loop {
        let mut length_buffer = [0u8; 4];
        if stdin.read_exact(&mut length_buffer).is_err() {
            break;
        }

        let length = u32::from_le_bytes(length_buffer) as usize;
        if length == 0 || length > MAX_MESSAGE_BYTES {
            break;
        }

        let mut payload = vec![0u8; length];
        if stdin.read_exact(&mut payload).is_err() {
            break;
        }

        let request = match String::from_utf8(payload) {
            Ok(text) => text,
            Err(_) => {
                write_message(&mut stdout, &error("message was not valid UTF-8"));
                continue;
            }
        };

        let response = forward(&paths, &request);
        write_message(&mut stdout, &response);
    }

    std::process::exit(0);
}

/// Send one request to the GUI and return its reply as raw JSON.
///
/// When the GUI is not reachable, the relay starts it (the relay *is* the app
/// executable) and waits for the fresh bridge file, so a download clicked in
/// the browser works even when the app was closed.
fn forward(paths: &AppPaths, request: &str) -> String {
    let parsed: serde_json::Value = match serde_json::from_str(request) {
        Ok(value) => value,
        Err(e) => return error(&format!("invalid message: {e}")),
    };

    if let Some(info) = bridge::read_info(paths) {
        if let Some(reply) = try_bridge(&info, &parsed) {
            return reply;
        }
    }

    // A ping comes on every browser start and popup open. It must never start
    // the app: the extension just shows "not running" instead.
    if !wakes_gui(&parsed) {
        return error("Vidaro is not running");
    }

    // The bridge file was stale or unreachable: start the GUI in the tray and
    // wait for it to publish new coordinates.
    let started_at = std::time::SystemTime::now();
    if spawn_gui() {
        if let Some(info) = wait_fresh_bridge(paths, started_at, std::time::Duration::from_secs(15))
        {
            if let Some(reply) = try_bridge(&info, &parsed) {
                return reply;
            }
        }
        return error(
            "Vidaro was just started but did not answer yet — try again in a few seconds.",
        );
    }
    error("Vidaro is not running and could not be started automatically.")
}

/// One request/response round over the loopback bridge.
/// `None` means the transport failed (stale port, dead process, bad token).
fn try_bridge(info: &bridge::BridgeInfo, parsed: &serde_json::Value) -> Option<String> {
    let envelope = serde_json::json!({
        "token": info.token,
        "requestId": parsed.get("requestId").cloned(),
        "message": parsed,
    });

    let mut stream = TcpStream::connect(("127.0.0.1", info.port)).ok()?;
    let _ = stream.set_read_timeout(Some(std::time::Duration::from_secs(120)));
    let _ = stream.set_write_timeout(Some(std::time::Duration::from_secs(10)));

    let line = serde_json::to_string(&envelope).ok()?;
    writeln!(stream, "{line}").ok()?;

    let mut reader = std::io::BufReader::new(stream);
    let mut reply = String::new();
    if std::io::BufRead::read_line(&mut reader, &mut reply).is_err() || reply.trim().is_empty() {
        return None;
    }
    let reply = reply.trim().to_string();
    if reply.contains("invalid bridge token") {
        // The coordinates belong to a previous, dead run.
        return None;
    }
    Some(reply)
}

/// Whether a request is allowed to start the GUI when it is not running.
/// Only real actions do; a ping or a status check must stay silent.
fn wakes_gui(message: &serde_json::Value) -> bool {
    message.get("type").and_then(|v| v.as_str()) != Some("ping")
}

/// Launch the GUI process hidden (tray only), detached from this relay's
/// process group.
fn spawn_gui() -> bool {
    let Ok(exe) = std::env::current_exe() else {
        return false;
    };

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_BREAKAWAY_FROM_JOB: u32 = 0x0100_0000;
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        std::process::Command::new(&exe)
            .arg("--hidden")
            .creation_flags(CREATE_BREAKAWAY_FROM_JOB | DETACHED_PROCESS)
            .spawn()
            .is_ok()
    }

    #[cfg(not(windows))]
    {
        use std::os::unix::process::CommandExt;
        std::process::Command::new(&exe)
            .arg("--hidden")
            .process_group(0)
            .spawn()
            .is_ok()
    }
}

/// Poll the bridge file until it is newer than `since` (the fresh GUI rewrote
/// it) or the budget runs out.
fn wait_fresh_bridge(
    paths: &AppPaths,
    since: std::time::SystemTime,
    budget: std::time::Duration,
) -> Option<bridge::BridgeInfo> {
    let file = paths.data_dir.join(bridge::BRIDGE_FILE);
    let deadline = std::time::Instant::now() + budget;
    loop {
        if std::time::Instant::now() >= deadline {
            return None;
        }
        let fresh = std::fs::metadata(&file)
            .and_then(|meta| meta.modified())
            .map(|modified| modified > since)
            .unwrap_or(false);
        if fresh {
            if let Some(info) = bridge::read_info(paths) {
                return Some(info);
            }
        }
        std::thread::sleep(std::time::Duration::from_millis(300));
    }
}

fn error(message: &str) -> String {
    serde_json::json!({ "type": "error", "message": message }).to_string()
}

/// Chrome's framing: a 4-byte little-endian length followed by the JSON body.
fn write_message(stdout: &mut impl Write, json: &str) {
    let bytes = json.as_bytes();
    if bytes.len() > MAX_MESSAGE_BYTES {
        return;
    }
    let _ = stdout.write_all(&(bytes.len() as u32).to_le_bytes());
    let _ = stdout.write_all(bytes);
    let _ = stdout.flush();
}

#[cfg(test)]
mod tests {
    use super::is_host_invocation;

    fn args(values: &[&str]) -> Vec<String> {
        values.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn recognizes_chrome_launch() {
        assert!(is_host_invocation(&args(&[
            r"C:\Apps\vidaro.exe",
            "chrome-extension://noaejgifefjnfjjedhghmejpnfmmmkfb/",
            "--parent-window=0",
        ])));
    }

    #[test]
    fn recognizes_firefox_launch() {
        assert!(is_host_invocation(&args(&[
            r"C:\Apps\vidaro.exe",
            r"C:\Users\me\AppData\Roaming\com.akoul.yt-downloader\native-host\com.vidaro.downloader.json",
            "vidaro@dashakoul.dev",
        ])));
    }

    #[test]
    fn recognizes_firefox_variants() {
        assert!(is_host_invocation(&args(&[
            r"C:\Apps\vidaro.exe",
            r"C:\Users\me\AppData\Roaming\com.akoul.yt-downloader\native-host\com.vidaro.downloader.firefox.json",
        ])));
        assert!(is_host_invocation(&args(&[
            r"C:\Apps\vidaro.exe",
            "vidaro@dashakoul.dev",
        ])));
    }

    #[test]
    fn pings_never_wake_the_gui() {
        assert!(!super::wakes_gui(&serde_json::json!({ "type": "ping" })));
        assert!(super::wakes_gui(&serde_json::json!({ "type": "show" })));
        assert!(super::wakes_gui(&serde_json::json!({ "type": "download" })));
    }

    #[test]
    fn normal_starts_are_not_hosts() {
        assert!(!is_host_invocation(&args(&[r"C:\Apps\vidaro.exe"])));
        assert!(!is_host_invocation(&args(&[
            r"C:\Apps\vidaro.exe",
            "--hidden",
        ])));
    }
}
