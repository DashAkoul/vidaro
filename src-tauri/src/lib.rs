//! Vidaro — application composition root.
//!
//! Everything here is wiring: build managed state, register plugins, map the
//! command surface, and decide whether the window starts visible. Feature logic
//! lives in `features/`, shared infrastructure in `core/`.

mod core;
mod features;

use std::sync::Arc;

use tauri::{Manager as _, WindowEvent};

use crate::core::config::ConfigStore;
use crate::core::paths::AppPaths;
use crate::core::plugin::{AppContext, Registry};
use crate::features::download::queue::{self, Manager};
use crate::features::tools::ToolManager;

/// True when the OS autostart entry launched us: stay in the tray.
fn launched_hidden() -> bool {
    std::env::args().any(|arg| arg == "--hidden" || arg == "--autostart")
}

/// True when a browser started this process as its native-messaging host.
pub fn is_native_host_invocation(args: &[String]) -> bool {
    features::ipc::host::is_host_invocation(args)
}

/// Run the headless relay instead of the GUI. Never returns.
pub fn run_native_host() -> ! {
    features::ipc::host::run()
}

/// Record how a browser launched us (see `host::log_launch`).
pub fn log_native_launch(kind: &str) {
    features::ipc::host::log_launch(kind)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let start_hidden = launched_hidden();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        // In-app updates are fetched from the latest GitHub release manifest.
        // The updater is signed with the key stored in GitHub Actions secrets.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            // A hidden launch (autostart, or the browser relay) must not pop
            // the window up over the user.
            if !args
                .iter()
                .any(|arg| arg == "--hidden" || arg == "--autostart")
            {
                crate::features::system::window::show_main_window(app);
            }
        }))
        .setup(move |app| {
            let handle = app.handle().clone();

            // ---- diagnostics ---------------------------------------------
            // A `windows_subsystem` app has no console: capture panics and
            // each startup step to <app data>/startup.log so a launch that
            // shows nothing can still be diagnosed.
            crate::core::logging::install_panic_hook();
            crate::core::logging::init(&handle);
            crate::core::logging::log_startup("setup", "begin");

            // ---- paths & configuration -----------------------------------
            let paths = AppPaths::resolve(&handle);
            paths
                .ensure_dirs()
                .map_err(|e| format!("could not create the application data directory: {e}"))?;

            let config = Arc::new(ConfigStore::load(paths.config_file.clone()));
            let settings = config.get();

            app.manage(paths.clone());
            // Registered as `Arc<ConfigStore>`: the same handle is shared with
            // the plugin context, and every consumer must ask for exactly this
            // type or Tauri will report "state not managed".
            app.manage(config.clone());

            // ---- queue ---------------------------------------------------
            let manager = Manager::new(settings.max_concurrent as usize);
            queue::load_from(&paths.queue_file, &manager.queue);
            app.manage(manager);

            // ---- helper binaries -----------------------------------------
            app.manage(ToolManager::new(&handle, paths.clone()));

            // ---- plugins -------------------------------------------------
            let registry = Registry::new()
                .register(features::tools::ToolsPlugin)
                .register(features::download::DownloadPlugin)
                .register(features::download::scheduler::SchedulerPlugin)
                .register(features::system::SystemPlugin)
                .register(features::ipc::IpcPlugin);

            let context = AppContext {
                app: handle.clone(),
                paths,
                config,
            };
            registry.startup(&context);
            crate::core::logging::log_startup("setup", "plugins started");

            // ---- window --------------------------------------------------
            // The window is created hidden (see tauri.conf.json) so a normal
            // launch does not flash a blank white frame before React mounts.
            if !start_hidden {
                crate::features::system::window::show_main_window(&handle);
            } else {
                crate::core::logging::log_startup("window", "started hidden (tray only)");
            }

            crate::core::logging::log_startup("setup", "complete");
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let close_to_tray = crate::core::state::config_opt(window.app_handle())
                    .map(|config| config.get().close_to_tray)
                    .unwrap_or(true);

                if close_to_tray {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            // tools
            features::tools::commands::binaries_status,
            features::tools::commands::ensure_binaries,
            features::tools::commands::update_ytdlp,
            features::tools::commands::open_tools_folder,
            features::tools::commands::test_connection,
            // metadata
            features::metadata::commands::fetch_info,
            features::metadata::commands::detect_url,
            features::metadata::commands::cancel_fetch,
            // download queue
            features::download::commands::enqueue_batch,
            features::download::commands::get_queue,
            features::download::commands::pause_item,
            features::download::commands::resume_item,
            features::download::commands::cancel_item,
            features::download::commands::retry_item,
            features::download::commands::remove_item,
            features::download::commands::pause_all,
            features::download::commands::resume_all,
            features::download::commands::retry_failed,
            features::download::commands::clear_finished,
            features::download::commands::clear_all,
            features::download::commands::open_download_folder,
            features::download::commands::update_item_schedule,
            // settings
            features::settings::app_info,
            features::settings::get_settings,
            features::settings::set_settings,
            features::settings::set_autostart,
            features::settings::export_data,
            features::settings::import_data,
            features::settings::session::import_browser_cookies,
            features::settings::session::save_cookies_text,
            features::settings::session::open_browser_login,
            features::settings::session_status,
            // history
            features::history::commands::get_history,
            features::history::commands::clear_history,
            features::history::commands::reveal_path,
            features::history::commands::open_file,
            // browser extension
            features::ipc::commands::extension_status,
            features::ipc::commands::extension_self_test,
        ])
        .run(tauri::generate_context!())
        .expect("error while running the Vidaro application");
}
