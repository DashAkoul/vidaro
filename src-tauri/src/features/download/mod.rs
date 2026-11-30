//! The download queue feature.

pub mod args;
pub mod commands;
pub mod control;
pub mod model;
pub mod parser;
pub mod queue;
pub mod retry;
pub mod runner;
pub mod scheduler;

pub use queue::Manager;

use std::path::PathBuf;

use tauri::Manager as _;

use crate::core::config::SINGLE_VIDEOS_DIR;
use crate::core::error::{AppError, AppResult};
use crate::core::events;
use crate::core::filename::{is_plausible_dir, safe_join, sanitize_name};
use crate::core::plugin::{AppContext, Plugin};
use crate::features::download::model::{Item, ItemStatus, Stage};
use crate::features::download::queue::ItemInner;

/// Load the persisted queue into memory.
pub struct DownloadPlugin;

impl Plugin for DownloadPlugin {
    fn name(&self) -> &'static str {
        "download"
    }

    fn startup(&self, ctx: &AppContext) -> AppResult<()> {
        let manager = ctx.app.state::<Manager>();
        queue::load_from(&ctx.paths.queue_file, &manager.queue);
        Ok(())
    }
}

/// Add one video to the queue. Used by the browser-extension bridge.
pub fn enqueue_single(
    app: &tauri::AppHandle,
    url: &str,
    title: &str,
    quality: &str,
    audio_only: bool,
) -> AppResult<Item> {
    // The URL can come from the browser extension, so validate before it
    // reaches the yt-dlp command line.
    let Some(url) = crate::features::metadata::url::normalize_url(url) else {
        return Err(AppError::Invalid(format!("not a valid URL: {url}")));
    };

    let manager = app
        .try_state::<Manager>()
        .ok_or_else(|| AppError::Tool("queue not initialised".into()))?;
    let settings = crate::core::state::config(app).get();

    let root = if settings.default_dir.trim().is_empty() {
        crate::core::config::default_download_root(app)
            .map(PathBuf::from)
            .ok_or_else(|| AppError::Invalid("no download folder configured".into()))?
    } else {
        PathBuf::from(&settings.default_dir)
    };
    let root_str = root.to_string_lossy().to_string();
    if !is_plausible_dir(&root_str) {
        return Err(AppError::Invalid("no valid download folder".into()));
    }

    let destination = root.join(sanitize_name(SINGLE_VIDEOS_DIR));
    std::fs::create_dir_all(&destination)?;
    let destination_str = destination.to_string_lossy().to_string();

    let video_id = extract_video_id(&url);
    let duplicate = manager.queue.all().iter().any(|inner| {
        inner.with_item(|item| {
            item.video_id == video_id
                && item.dir == destination_str
                && !matches!(item.status, ItemStatus::Error | ItemStatus::Cancelled)
        })
    });
    if duplicate {
        return Err(AppError::Invalid("already in the queue".into()));
    }

    let item = Item {
        id: uuid::Uuid::new_v4().to_string(),
        url,
        video_id,
        title: if title.trim().is_empty() {
            "Untitled".to_string()
        } else {
            title.to_string()
        },
        index: None,
        dir: destination_str,
        prefix: String::new(),
        quality: quality.to_string(),
        audio_only,
        batch_name: String::new(),
        status: ItemStatus::Queued,
        percent: 0.0,
        speed_bps: 0.0,
        eta_secs: 0.0,
        total_bytes: 0,
        downloaded_bytes: 0,
        stage: Stage::Download,
        error: None,
        output_path: None,
        created_at: chrono::Utc::now().timestamp_millis(),
        schedule_start: None,
        schedule_end: None,
        paused_by: None,
        attempts: 0,
        retry_at: None,
    };

    let inner = ItemInner::new(item.clone());
    manager.queue.insert(inner.clone());
    control::spawn_run(app, manager.queue.clone(), inner);

    queue::persist(app, &manager.queue);
    events::emit_empty(app, events::QUEUE_CHANGED);
    Ok(item)
}

/// Add a whole playlist or channel to the queue, one item per video.
///
/// Sending the collection URL to yt-dlp as a single job downloaded everything
/// but showed up as one anonymous queue row ("Digiato, 0%, 0 B/s"), which
/// looked exactly like a one-video download. Instead we place a lightweight
/// placeholder immediately, resolve the collection in the background with the
/// same metadata pass the desktop screen uses, then replace the placeholder
/// with one numbered item per entry.
///
/// The reply to the browser is instant; a channel with hundreds of videos may
/// take a few seconds to fill in, and the queue simply grows.
pub fn enqueue_collection(
    app: &tauri::AppHandle,
    url: &str,
    title: &str,
    quality: &str,
    audio_only: bool,
) -> AppResult<Item> {
    let Some(url) = crate::features::metadata::url::normalize_url(url) else {
        return Err(AppError::Invalid(format!("not a valid URL: {url}")));
    };
    // A channel link must point at its "Videos" tab, never Shorts or streams.
    let url = crate::features::metadata::url::normalize_channel_url(&url);

    let manager = app
        .try_state::<Manager>()
        .ok_or_else(|| AppError::Tool("queue not initialised".into()))?;
    let settings = crate::core::state::config(app).get();

    let root = if settings.default_dir.trim().is_empty() {
        crate::core::config::default_download_root(app)
            .map(PathBuf::from)
            .ok_or_else(|| AppError::Invalid("no download folder configured".into()))?
    } else {
        PathBuf::from(&settings.default_dir)
    };
    let root_str = root.to_string_lossy().to_string();
    if !is_plausible_dir(&root_str) {
        return Err(AppError::Invalid("no valid download folder".into()));
    }
    std::fs::create_dir_all(&root)?;

    let label = {
        let trimmed = title.trim();
        if trimmed.is_empty() {
            "Playlist".to_string()
        } else {
            trimmed.to_string()
        }
    };
    // Same folder the expanded items will use, so the placeholder already
    // sits in the group it is about to fill.
    let batch = sanitize_name(&label);
    let destination = safe_join(&root, &batch)
        .ok_or_else(|| AppError::Invalid("invalid collection folder name".into()))?;
    let destination_str = destination.to_string_lossy().to_string();

    // Duplicate check covers both the unresolved URL and an expansion that is
    // already in flight for the same channel/playlist.
    let duplicate = manager.queue.all().iter().any(|inner| {
        inner.with_item(|item| {
            (item.url == url || (item.batch_name == label && item.dir == destination_str))
                && !matches!(item.status, ItemStatus::Error | ItemStatus::Cancelled)
        })
    });
    if duplicate {
        return Err(AppError::Invalid("already in the queue".into()));
    }

    let item = Item {
        id: uuid::Uuid::new_v4().to_string(),
        url: url.clone(),
        video_id: String::new(),
        title: label.clone(),
        index: None,
        dir: destination_str,
        prefix: String::new(),
        quality: quality.to_string(),
        audio_only,
        batch_name: label.clone(),
        status: ItemStatus::Queued,
        percent: 0.0,
        speed_bps: 0.0,
        eta_secs: 0.0,
        total_bytes: 0,
        downloaded_bytes: 0,
        stage: Stage::Download,
        error: None,
        output_path: None,
        created_at: chrono::Utc::now().timestamp_millis(),
        schedule_start: None,
        schedule_end: None,
        paused_by: None,
        attempts: 0,
        retry_at: None,
    };

    let inner = ItemInner::new(item.clone());
    manager.queue.insert(inner);
    queue::persist(app, &manager.queue);
    events::emit_empty(app, events::QUEUE_CHANGED);

    // The bridge handler is synchronous and the extension gives up after 20 s,
    // so the slow yt-dlp metadata pass must not block the reply.
    let placeholder_id = item.id.clone();
    let app = app.clone();
    let quality = quality.to_string();
    tauri::async_runtime::spawn(async move {
        expand_collection(app, placeholder_id, url, label, root, quality, audio_only).await;
    });

    Ok(item)
}

/// Resolve a collection and swap its placeholder for one item per video.
async fn expand_collection(
    app: tauri::AppHandle,
    placeholder_id: String,
    url: String,
    label: String,
    root: PathBuf,
    quality: String,
    audio_only: bool,
) {
    use crate::features::download::model::{EnqueuePayload, NewItem};
    use crate::features::metadata::model::InfoResult;
    use crate::features::metadata::url::{classify_url, UrlKind};

    let kind = match classify_url(&url) {
        UrlKind::Video => UrlKind::Playlist,
        other => other,
    };

    // Metadata fetches are serialised app-wide. If the user has the "New
    // download" screen open (or clicks two collections at once), wait for the
    // other pass instead of failing this one after a single second.
    let mut waited = 0;
    let result = loop {
        let attempt = crate::features::metadata::commands::fetch_info_core(
            app.clone(),
            url.clone(),
            Some(kind.as_str().to_string()),
        )
        .await;
        match attempt {
            Err(error)
                if error
                    .to_string()
                    .contains("another fetch is already running")
                    && waited < 60 =>
            {
                waited += 1;
                tokio::time::sleep(std::time::Duration::from_secs(1)).await;
            }
            other => break other,
        }
    };

    let entries = match result {
        Ok(InfoResult::Collection { entries, .. }) if !entries.is_empty() => entries,
        Ok(InfoResult::Collection { .. }) => {
            fail_collection(&app, &placeholder_id, "this playlist has no videos");
            return;
        }
        Ok(_) => {
            fail_collection(&app, &placeholder_id, "could not read this playlist");
            return;
        }
        Err(error) => {
            fail_collection(&app, &placeholder_id, &error.to_string());
            return;
        }
    };

    // The placeholder is what the user sees while this runs. If it was removed
    // or cancelled in the meantime, do not flood the queue with its videos.
    let still_wanted = app
        .try_state::<Manager>()
        .and_then(|manager| manager.queue.get(&placeholder_id))
        .map(|inner| inner.with_item(|item| item.status != ItemStatus::Cancelled))
        .unwrap_or(false);
    if !still_wanted {
        return;
    }

    let items = entries
        .into_iter()
        .map(|entry| NewItem {
            video_id: entry.id.clone(),
            title: entry.title,
            url: if entry.url.trim().is_empty() {
                format!("https://www.youtube.com/watch?v={}", entry.id)
            } else {
                entry.url
            },
            index: Some(entry.index),
        })
        .collect();

    let payload = EnqueuePayload {
        items,
        dir: root.to_string_lossy().to_string(),
        batch_name: label,
        quality,
        audio_only,
        numbering: true,
        schedule_start: None,
        schedule_end: None,
    };

    match crate::features::download::commands::enqueue_items(&app, payload) {
        Ok(created) if !created.is_empty() => {
            let Some(manager) = app.try_state::<Manager>() else {
                return;
            };
            manager.queue.remove(&placeholder_id);
            queue::persist(&app, &manager.queue);
            events::emit_empty(&app, events::QUEUE_CHANGED);
        }
        Ok(_) => fail_collection(
            &app,
            &placeholder_id,
            "every video in this collection is already in the queue",
        ),
        Err(error) => fail_collection(&app, &placeholder_id, &error.to_string()),
    }
}

/// Turn the placeholder into a failed row with a readable reason.
fn fail_collection(app: &tauri::AppHandle, id: &str, message: &str) {
    let Some(manager) = app.try_state::<Manager>() else {
        return;
    };
    let Some(inner) = manager.queue.get(id) else {
        return;
    };
    let snapshot = inner.with_item(|item| {
        item.status = ItemStatus::Error;
        item.error = Some(message.to_string());
        item.clone()
    });
    events::emit(app, events::ITEM_UPDATED, &snapshot);
    queue::persist(app, &manager.queue);
}

/// Best-effort extraction of the YouTube video id from any URL shape.
fn extract_video_id(url: &str) -> String {
    if let Some(rest) = url.split("v=").nth(1) {
        return rest.split(['&', '#']).next().unwrap_or(rest).to_string();
    }
    if let Some(rest) = url.split("youtu.be/").nth(1) {
        return rest
            .split(['?', '&', '#'])
            .next()
            .unwrap_or(rest)
            .to_string();
    }
    url.to_string()
}
