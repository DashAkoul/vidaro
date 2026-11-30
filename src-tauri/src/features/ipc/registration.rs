//! Registers the native-messaging host with every browser that supports it.
//!
//! Browsers find a host through a JSON manifest whose location is fixed per
//! browser: a registry key on Windows, a well-known directory elsewhere. The
//! manifest points at this executable; Chrome launches it with the extension
//! origin as its first argument, which is how `main` knows to run in relay mode.
//!
//! Registration is idempotent and runs on every start, so moving the app or
//! updating the extension id never leaves a stale entry behind.

use std::path::{Path, PathBuf};

use crate::core::paths::AppPaths;

/// Must match `EXTENSION_HOST` in the extension's background script.
pub const HOST_NAME: &str = "com.vidaro.downloader";

/// Fixed by the `key` field in the Chrome manifest, so the id is stable no
/// matter where the unpacked extension lives.
pub const CHROME_EXTENSION_ID: &str = "noaejgifefjnfjjedhghmejpnfmmmkfb";

/// Every Chromium origin allowed to launch the native host. The fixed id above
/// covers Load unpacked and enterprise installs. The Chrome Web Store rejects
/// that development `key` and assigns its own item id: add it here after the
/// first upload, then rebuild the app.
pub const CHROME_EXTENSION_IDS: &[&str] = &[CHROME_EXTENSION_ID];

/// Firefox identifies extensions by the id in `browser_specific_settings`.
pub const FIREFOX_EXTENSION_ID: &str = "vidaro@dashakoul.dev";

/// Browsers that read the Chromium registry layout / directories.
const CHROMIUM_VENDORS: &[&str] = &[
    r"Google\Chrome",
    "Chromium",
    r"Microsoft\Edge",
    r"BraveSoftware\Brave-Browser",
    "Vivaldi",
    r"Opera Software\Opera Stable",
];

/// Count the browsers currently pointing at the manifest, without writing.
/// Used by the settings UI to report the integration state.
pub fn probe(manifest: &Path) -> usize {
    if !manifest.exists() {
        return 0;
    }
    #[cfg(windows)]
    {
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;

        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let mut count = 0;
        for vendor in CHROMIUM_VENDORS {
            let key_path = format!(r"Software\{vendor}\NativeMessagingHosts\{HOST_NAME}");
            if hkcu
                .open_subkey(&key_path)
                .and_then(|key| key.get_value::<String, _>(""))
                .map(|value| value == manifest.to_string_lossy())
                .unwrap_or(false)
            {
                count += 1;
            }
        }
        let firefox = firefox_manifest_path(manifest);
        if hkcu
            .open_subkey(format!(
                r"Software\Mozilla\NativeMessagingHosts\{HOST_NAME}"
            ))
            .and_then(|key| key.get_value::<String, _>(""))
            .map(|value| value == firefox.to_string_lossy())
            .unwrap_or(false)
        {
            count += 1;
        }
        return count;
    }

    #[cfg(not(windows))]
    {
        // Elsewhere the manifest is copied into per-browser directories, so a
        // directory probe mirrors what `register` wrote.
        let Some(parent) = manifest.parent() else {
            return 0;
        };
        let _ = parent;
        let firefox = firefox_manifest_path(manifest);
        let mut count = 0;
        let dirs = [
            ".config/google-chrome/NativeMessagingHosts",
            ".config/chromium/NativeMessagingHosts",
            ".config/microsoft-edge/NativeMessagingHosts",
            ".config/BraveSoftware/Brave-Browser/NativeMessagingHosts",
        ];
        let Some(home) = std::env::var_os("HOME") else {
            return 0;
        };
        for dir in dirs {
            let candidate = PathBuf::from(&home)
                .join(dir)
                .join(format!("{HOST_NAME}.json"));
            if candidate == manifest || candidate.exists() {
                count += 1;
            }
        }
        let mozilla = PathBuf::from(home)
            .join(".mozilla/native-messaging-hosts")
            .join(format!("{HOST_NAME}.firefox.json"));
        if mozilla == firefox || mozilla.exists() {
            count += 1;
        }
        count
    }
}

/// Firefox's manifest validator is narrower than Chromium's: keep its file
/// free of `allowed_origins` so an extra key can never fail the lookup.
fn firefox_manifest_path(manifest: &Path) -> PathBuf {
    manifest.with_file_name(format!("{HOST_NAME}.firefox.json"))
}

/// Write the manifest and point every installed browser at it.
pub fn ensure(paths: &AppPaths) {
    let Some(exe) = std::env::current_exe().ok() else {
        return;
    };

    let manifest_dir = paths.data_dir.join("native-host");
    if std::fs::create_dir_all(&manifest_dir).is_err() {
        return;
    }
    let manifest_path = manifest_dir.join(format!("{HOST_NAME}.json"));
    let firefox_path = firefox_manifest_path(&manifest_path);

    let chromium = serde_json::json!({
        "name": HOST_NAME,
        "description": "Vidaro native messaging host",
        "path": exe.to_string_lossy(),
        "type": "stdio",
        "allowed_origins": CHROME_EXTENSION_IDS
            .iter()
            .map(|id| format!("chrome-extension://{id}/"))
            .collect::<Vec<_>>(),
    });
    let firefox = serde_json::json!({
        "name": HOST_NAME,
        "description": "Vidaro native messaging host",
        "path": exe.to_string_lossy(),
        "type": "stdio",
        "allowed_extensions": [FIREFOX_EXTENSION_ID],
    });

    for (path, manifest) in [(&manifest_path, &chromium), (&firefox_path, &firefox)] {
        let Ok(json) = serde_json::to_string_pretty(manifest) else {
            return;
        };
        if std::fs::write(path, json).is_err() {
            crate::core::logging::log_startup("native-host", "could not write the host manifest");
            return;
        }
    }

    let registered = register(&manifest_path);
    crate::core::logging::log_startup(
        "native-host",
        &format!(
            "registered for {registered} browser(s) at {}",
            manifest_path.display()
        ),
    );
}

#[cfg(windows)]
fn register(manifest: &Path) -> usize {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    let value = manifest.to_string_lossy().to_string();
    let mut count = 0;

    for vendor in CHROMIUM_VENDORS {
        let key_path = format!(r"Software\{vendor}\NativeMessagingHosts\{HOST_NAME}");
        if let Ok(key) = RegKey::predef(HKEY_CURRENT_USER).create_subkey(&key_path) {
            if key.0.set_value("", &value).is_ok() {
                count += 1;
            }
        }
    }

    // Firefox uses its own root, not a Chromium vendor path.
    let firefox_key = format!(r"Software\Mozilla\NativeMessagingHosts\{HOST_NAME}");
    let firefox_value = firefox_manifest_path(manifest)
        .to_string_lossy()
        .to_string();
    if let Ok(key) = RegKey::predef(HKEY_CURRENT_USER).create_subkey(&firefox_key) {
        if key.0.set_value("", &firefox_value).is_ok() {
            count += 1;
        }
    }

    count
}

#[cfg(target_os = "macos")]
fn register(manifest: &Path) -> usize {
    let Some(home) = std::env::var_os("HOME") else {
        return 0;
    };
    let base = PathBuf::from(home).join("Library/Application Support");
    let dirs = [
        base.join("Google/Chrome/NativeMessagingHosts"),
        base.join("Chromium/NativeMessagingHosts"),
        base.join("Microsoft Edge/NativeMessagingHosts"),
        base.join("BraveSoftware/Brave-Browser/NativeMessagingHosts"),
    ];
    let chrome = link_into(&dirs, manifest);
    let mozilla = base.join("Mozilla/NativeMessagingHosts");
    chrome + link_into(&[mozilla], &firefox_manifest_path(manifest))
}

#[cfg(all(unix, not(target_os = "macos")))]
fn register(manifest: &Path) -> usize {
    let Some(home) = std::env::var_os("HOME") else {
        return 0;
    };
    let home = PathBuf::from(home);
    let dirs = [
        home.join(".config/google-chrome/NativeMessagingHosts"),
        home.join(".config/chromium/NativeMessagingHosts"),
        home.join(".config/microsoft-edge/NativeMessagingHosts"),
        home.join(".config/BraveSoftware/Brave-Browser/NativeMessagingHosts"),
    ];
    let chrome = link_into(&dirs, manifest);
    let mozilla = home.join(".mozilla/native-messaging-hosts");
    chrome + link_into(&[mozilla], &firefox_manifest_path(manifest))
}

/// Copy the manifest into each browser directory that already exists.
#[cfg(not(windows))]
fn link_into(dirs: &[PathBuf], manifest: &Path) -> usize {
    let Ok(contents) = std::fs::read(manifest) else {
        return 0;
    };
    let file_name = manifest
        .file_name()
        .map(|n| n.to_owned())
        .unwrap_or_else(|| std::ffi::OsString::from(format!("{HOST_NAME}.json")));

    let mut count = 0;
    for dir in dirs {
        // Only register for browsers the user actually has.
        let Some(parent) = dir.parent() else { continue };
        if !parent.exists() {
            continue;
        }
        if std::fs::create_dir_all(dir).is_err() {
            continue;
        }
        if std::fs::write(dir.join(&file_name), &contents).is_ok() {
            count += 1;
        }
    }
    count
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_browser_gets_only_its_permission_model() {
        let chrome = serde_json::json!({
            "name": HOST_NAME,
            "path": "/tmp/vidaro",
            "type": "stdio",
            "allowed_origins": CHROME_EXTENSION_IDS
            .iter()
            .map(|id| format!("chrome-extension://{id}/"))
            .collect::<Vec<_>>(),
        });
        let firefox = serde_json::json!({
            "name": HOST_NAME,
            "path": "/tmp/vidaro",
            "type": "stdio",
            "allowed_extensions": [FIREFOX_EXTENSION_ID],
        });

        // Chromium rejects a host whose origin list does not contain the
        // calling extension.
        let origins = chrome["allowed_origins"].as_array().unwrap();
        assert_eq!(origins.len(), CHROME_EXTENSION_IDS.len());
        assert!(origins.iter().any(|origin| {
            origin
                .as_str()
                .is_some_and(|value| value.ends_with(&format!("{CHROME_EXTENSION_ID}/")))
        }));
        assert!(chrome.get("allowed_extensions").is_none());

        // Firefox's manifest is kept narrow so its schema cannot reject it.
        let extensions = firefox["allowed_extensions"].as_array().unwrap();
        assert_eq!(extensions[0].as_str(), Some(FIREFOX_EXTENSION_ID));
        assert!(firefox.get("allowed_origins").is_none());
    }

    #[test]
    fn chrome_extension_id_is_a_valid_id() {
        // Chrome ids are 32 characters from a-p.
        assert_eq!(CHROME_EXTENSION_ID.len(), 32);
        assert!(CHROME_EXTENSION_ID
            .chars()
            .all(|c| ('a'..='p').contains(&c)));
    }
}
