//! Tauri commands that surface the browser-extension integration state.
//!
//! `extension_status` reports what the registration layer did and where the
//! unpacked extension folders live; `extension_self_test` launches this very
//! executable the way a browser would (stdio pipes + the extension origin as
//! the first argument) and pings the loopback bridge end to end. A green
//! self-test proves the registry, the relay and the queue agree without the
//! user having to open a browser.

use std::io::{Read, Write};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Manager as _};

use crate::core::paths::AppPaths;
use crate::features::ipc::{bridge, registration};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionStatus {
    pub host_name: String,
    pub chrome_id: String,
    pub firefox_id: String,
    pub manifest_path: String,
    pub registered_browsers: usize,
    pub bridge_port: Option<u16>,
    pub exe_path: String,
    pub chrome_folder: Option<String>,
    pub firefox_folder: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionSelfTest {
    pub ok: bool,
    pub detail: String,
}

#[tauri::command]
pub fn extension_status(app: AppHandle) -> ExtensionStatus {
    let paths = AppPaths::resolve(&app);
    let manifest = paths
        .data_dir
        .join("native-host")
        .join(format!("{}.json", registration::HOST_NAME));

    let (chrome_folder, firefox_folder) = unpacked_folders(&app);
    let exe = std::env::current_exe()
        .map(|p| friendly_path(&p))
        .unwrap_or_default();

    ExtensionStatus {
        host_name: registration::HOST_NAME.to_string(),
        chrome_id: registration::CHROME_EXTENSION_ID.to_string(),
        firefox_id: registration::FIREFOX_EXTENSION_ID.to_string(),
        manifest_path: friendly_path(&manifest),
        registered_browsers: registration::probe(&manifest),
        bridge_port: bridge::read_info(&paths).map(|info| info.port),
        exe_path: exe,
        chrome_folder,
        firefox_folder,
    }
}

/// Display a path without Windows' verbatim prefix.
///
/// The resource directory returns a verbatim path on Windows. It is useful for
/// the OS but noisy in the settings UI and awkward to paste into some file
/// pickers.
fn friendly_path(path: &std::path::Path) -> String {
    let text = path.to_string_lossy();
    if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{rest}")
    } else if let Some(rest) = text.strip_prefix(r"\\?\") {
        rest.to_string()
    } else {
        text.into_owned()
    }
}

#[tauri::command]
pub fn extension_self_test() -> ExtensionSelfTest {
    let Some(exe) = std::env::current_exe().ok() else {
        return ExtensionSelfTest {
            ok: false,
            detail: "could not locate this executable".into(),
        };
    };

    let child = Command::new(&exe)
        .arg(format!(
            "chrome-extension://{}/",
            registration::CHROME_EXTENSION_ID
        ))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn();

    let mut child = match child {
        Ok(child) => child,
        Err(e) => {
            return ExtensionSelfTest {
                ok: false,
                detail: format!("could not start the native host: {e}"),
            }
        }
    };

    let request = serde_json::json!({ "type": "ping", "requestId": 0 });
    let mut stdin = child.stdin.take().expect("stdin was piped");
    let mut stdout = child.stdout.take().expect("stdout was piped");

    // Do the framed write on a thread so a stuck host cannot hang the UI.
    let writer = std::thread::spawn(move || {
        let body = request.to_string().into_bytes();
        let mut framed = Vec::with_capacity(body.len() + 4);
        framed.extend_from_slice(&(body.len() as u32).to_le_bytes());
        framed.extend_from_slice(&body);
        let _ = stdin.write_all(&framed);
        let _ = stdin.flush();
    });

    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let mut header = [0u8; 4];
        if stdout.read_exact(&mut header).is_err() {
            let _ = tx.send(Err("the host closed the pipe".into()));
            return;
        }
        let length = u32::from_le_bytes(header) as usize;
        let mut body = vec![0u8; length];
        if stdout.read_exact(&mut body).is_err() {
            let _ = tx.send(Err("incomplete reply".into()));
            return;
        }
        let _ = tx.send(Ok(String::from_utf8_lossy(&body).into_owned()));
    });

    let outcome = rx
        .recv_timeout(Duration::from_secs(6))
        .unwrap_or_else(|_| Err("the native host did not answer in time".into()));

    writer.join().ok();
    let _ = child.kill();
    let _ = child.wait();

    match outcome {
        Ok(reply) => {
            let value: serde_json::Value = serde_json::from_str(&reply).unwrap_or_default();
            if value.get("type").and_then(|t| t.as_str()) == Some("pong") {
                ExtensionSelfTest {
                    ok: true,
                    detail: "ping round-trip succeeded".into(),
                }
            } else {
                ExtensionSelfTest {
                    ok: false,
                    detail: format!("unexpected reply: {reply}"),
                }
            }
        }
        Err(message) => ExtensionSelfTest {
            ok: false,
            detail: message,
        },
    }
}

/// Resource paths of the bundled unpacked extensions, when present.
fn unpacked_folders(app: &AppHandle) -> (Option<String>, Option<String>) {
    let mut roots = Vec::new();
    if let Ok(dir) = app.path().resource_dir() {
        roots.push(dir);
    }
    // The Alpine package installs into /usr/lib/vidaro. Keep the capitalized
    // form as a fallback for bundles that use the product name.
    #[cfg(target_os = "linux")]
    {
        roots.push(std::path::PathBuf::from("/usr/lib/vidaro"));
        roots.push(std::path::PathBuf::from("/usr/lib/Vidaro"));
    }

    let resolve = |name: &str| -> Option<String> {
        roots
            .iter()
            .map(|root| root.join("extensions").join(name))
            .find(|dir| dir.join("manifest.json").exists())
            .map(|dir| friendly_path(&dir))
    };
    (resolve("chrome"), resolve("firefox"))
}
