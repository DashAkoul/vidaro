//! Building the yt-dlp command line for one queue item.

use std::path::Path;

use crate::core::config::Settings;
use crate::features::download::model::Item;
use crate::features::tools::paths::ToolPaths;

/// Maximum filename length yt-dlp may produce. Windows still caps the full
/// path at 260 characters on older builds, so leave headroom.
const MAX_FILENAME_LEN: u32 = 150;

/// Build the yt-dlp argv for one item.
///
/// `result_file` receives the final path through `--print-to-file`. Parsing the
/// path out of the human-readable log line was the old approach and it broke
/// for every non-ASCII title on Windows (see `core::process::force_utf8`).
pub fn build(
    item: &Item,
    settings: &Settings,
    tools: &ToolPaths,
    result_file: &Path,
) -> Vec<String> {
    let mut args: Vec<String> = [
        "--newline",
        // Resume from the `.part` file. A download paused today can be
        // continued next week: yt-dlp re-extracts fresh URLs and seeks to the
        // byte offset already on disk.
        "--continue",
        "--no-overwrites",
        "--no-colors",
        // Generous retries: a long download crossing a flaky connection should
        // not fail the whole item over a few dropped fragments.
        "--retries",
        "10",
        "--fragment-retries",
        "10",
        "--socket-timeout",
        "30",
        // Fragmented formats download in parallel: the same file in a fraction
        // of the wall-clock time, which is what a slow link needs most.
        "--concurrent-fragments",
        "4",
    ]
    .iter()
    .map(|s| s.to_string())
    .collect();

    // A playlist/channel URL must be walked whole: `--no-playlist` would make
    // yt-dlp download only the first entry. Single videos keep it so a link
    // with an unrelated `&list=` parameter downloads just the video.
    let is_collection = crate::features::metadata::url::classify_url(&item.url)
        != crate::features::metadata::url::UrlKind::Video;
    if !is_collection {
        args.push("--no-playlist".into());
    }

    args.push("--trim-filenames".into());
    args.push(MAX_FILENAME_LEN.to_string());

    if cfg!(windows) {
        // Strips characters Windows rejects and avoids reserved device names.
        args.push("--windows-filenames".into());
    }

    args.push("--ffmpeg-location".into());
    args.push(tools.ffmpeg_dir().to_string_lossy().to_string());

    match settings.proxy_setting() {
        crate::core::config::ProxySetting::Url(proxy) => {
            args.push("--proxy".into());
            args.push(proxy);
        }
        crate::core::config::ProxySetting::Direct => {
            args.push("--proxy".into());
            args.push(String::new());
        }
        crate::core::config::ProxySetting::Inherit => {}
    }

    if item.audio_only {
        // Ask for the best audio stream directly instead of downloading video
        // and throwing the video track away afterwards.
        args.push("-f".into());
        args.push("ba/b".into());

        // Conversion and tagging are ffmpeg's job. Without it the audio is kept
        // in its native container (m4a/webm) rather than failing the download.
        if tools.ffmpeg.is_file() {
            args.push("-x".into());
            args.push("--audio-format".into());
            args.push("mp3".into());
            args.push("--audio-quality".into());
            args.push("0".into());
            if settings.embed_thumbnail {
                args.push("--embed-thumbnail".into());
            }
            if settings.embed_metadata {
                args.push("--add-metadata".into());
            }
        }
    } else {
        // Without ffmpeg there is no muxer, so ask for a single progressive
        // stream instead of a video-only + audio-only pair that would need one.
        let has_ffmpeg = tools.ffmpeg.is_file();
        let selector = match (item.quality.parse::<u32>(), has_ffmpeg) {
            (Ok(height), true) if item.quality != "best" => {
                // Final `/b` fallback keeps the download working when a video
                // has no separate streams at that resolution.
                format!("bv*[height<={height}]+ba/b[height<={height}]/b")
            }
            (Ok(height), false) if item.quality != "best" => {
                format!("b[height<={height}]/b")
            }
            (_, true) => "bv*+ba/b".to_string(),
            (_, false) => "b".to_string(),
        };
        args.push("-f".into());
        args.push(selector);
        if has_ffmpeg {
            args.push("--merge-output-format".into());
            args.push("mp4".into());
        }

        if settings.write_subs {
            args.push("--write-subs".into());
            args.push("--write-auto-subs".into());
            args.push("--sub-langs".into());
            args.push(settings.sub_langs.clone());
            args.push("--convert-subs".into());
            args.push("srt".into());
        }
    }

    let rate_limit = settings.rate_limit.trim();
    if !rate_limit.is_empty() {
        args.push("--limit-rate".into());
        args.push(rate_limit.to_string());
    }

    // A signed-in session is the only dependable way past YouTube's bot check.
    args.extend(crate::features::ytdlp::cookie_args(settings));

    // YouTube's player challenge (`n`/`sig`) is JavaScript; without a runtime
    // yt-dlp drops every format and reports "No video formats found".
    if let Some(runtime) = tools.javascript() {
        args.push("--js-runtimes".into());
        args.push(format!(
            "{}:{}",
            runtime.name,
            runtime.path.to_string_lossy()
        ));
    }

    // A retry rotates the player client: YouTube throttles one client at a
    // time, and a different one often succeeds immediately.
    if let Some(client) = crate::features::ytdlp::alternate_client(item.attempts) {
        args.push("--extractor-args".into());
        args.push(format!("youtube:player_client={client}"));
    }

    // `<dir>/<prefix>%(title)s.%(ext)s` — the prefix already carries "003 - ".
    // Collections go one level deeper: a folder named after the playlist or
    // channel (carried in `batch_name`), with numbered files.
    let template = if is_collection {
        let folder = if item.batch_name.trim().is_empty() {
            "%(playlist_title)s".to_string()
        } else {
            crate::core::filename::sanitize_name(&item.batch_name)
        };
        Path::new(&item.dir)
            .join(folder)
            .join("%(playlist_index)03d - %(title)s.%(ext)s")
    } else {
        Path::new(&item.dir).join(format!("{}%(title)s.%(ext)s", item.prefix))
    };
    args.push("-o".into());
    args.push(template.to_string_lossy().to_string());

    // Authoritative final path (after any merge). Written to a file in UTF-8,
    // so it is immune to console code pages.
    args.push("--print-to-file".into());
    args.push("after_move:filepath".into());
    args.push(result_file.to_string_lossy().to_string());

    args.push(item.url.clone());
    args
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::features::download::model::{Item, ItemStatus, Stage};

    fn sample(audio_only: bool, quality: &str) -> Item {
        Item {
            id: "1".into(),
            url: "https://youtu.be/x".into(),
            video_id: "x".into(),
            title: "T".into(),
            index: Some(3),
            dir: "/tmp/out".into(),
            prefix: "003 - ".into(),
            quality: quality.into(),
            audio_only,
            batch_name: "b".into(),
            status: ItemStatus::Queued,
            percent: 0.0,
            speed_bps: 0.0,
            eta_secs: 0.0,
            total_bytes: 0,
            downloaded_bytes: 0,
            stage: Stage::Download,
            error: None,
            output_path: None,
            created_at: 0,
            schedule_start: None,
            schedule_end: None,
            paused_by: None,
            attempts: 0,
            retry_at: None,
        }
    }

    fn tools() -> ToolPaths {
        // `ffmpeg` must exist for the merge path: the argument builder checks
        // the real file before choosing mergeable streams.
        let dir = std::env::temp_dir().join("vidaro-args-test");
        let _ = std::fs::create_dir_all(&dir);
        let ffmpeg = dir.join("ffmpeg");
        let _ = std::fs::write(&ffmpeg, b"");

        ToolPaths {
            ytdlp: "/tmp/yt-dlp".into(),
            ffmpeg,
            ffprobe: "/tmp/ffprobe".into(),
            javascript_runtime: None,
        }
    }

    #[test]
    fn video_quality_has_fallback() {
        let args = build(
            &sample(false, "1080"),
            &Settings::default(),
            &tools(),
            Path::new("/tmp/result"),
        );
        let selector = args
            .iter()
            .position(|a| a == "-f")
            .map(|i| args[i + 1].clone());
        assert_eq!(
            selector.as_deref(),
            Some("bv*[height<=1080]+ba/b[height<=1080]/b")
        );
    }

    #[test]
    fn audio_prefers_best_audio() {
        let args = build(
            &sample(true, "best"),
            &Settings::default(),
            &tools(),
            Path::new("/tmp/result"),
        );
        assert!(args.iter().any(|a| a == "-x"));
        assert!(args
            .windows(2)
            .any(|w| w[0] == "--audio-format" && w[1] == "mp3"));
    }

    /// A retry must not repeat the exact request that just failed.
    #[test]
    fn retries_rotate_the_player_client() {
        let mut item = sample(false, "best");
        item.attempts = 0;
        let first = build(&item, &Settings::default(), &tools(), Path::new("/tmp/r"));
        assert!(!first.iter().any(|a| a == "--extractor-args"));

        item.attempts = 1;
        let second = build(&item, &Settings::default(), &tools(), Path::new("/tmp/r"));
        let position = second
            .iter()
            .position(|a| a == "--extractor-args")
            .expect("a retry must switch the player client");
        assert_eq!(second[position + 1], "youtube:player_client=web_safari");
    }

    #[test]
    fn cookies_are_passed_when_configured() {
        let dir = std::env::temp_dir().join("vidaro-cookie-test");
        std::fs::create_dir_all(&dir).unwrap();
        let cookies = dir.join("cookies.txt");
        std::fs::write(&cookies, "# Netscape HTTP Cookie File\n").unwrap();

        let mut settings = Settings::default();
        settings.cookies_mode = "file".into();
        settings.cookies_file = cookies.to_string_lossy().to_string();

        let args = build(
            &sample(false, "best"),
            &settings,
            &tools(),
            Path::new("/tmp/r"),
        );
        assert!(args
            .windows(2)
            .any(|w| w[0] == "--cookies" && w[1] == cookies.to_string_lossy()));
        let _ = std::fs::remove_file(&cookies);
    }

    #[test]
    fn output_template_keeps_prefix() {
        let args = build(
            &sample(false, "best"),
            &Settings::default(),
            &tools(),
            Path::new("/tmp/result"),
        );
        let template = args
            .iter()
            .position(|a| a == "-o")
            .map(|i| args[i + 1].clone());
        assert!(template.unwrap().contains("003 - %(title)s.%(ext)s"));
    }

    /// Without ffmpeg a merge is impossible, so a progressive stream is asked
    /// for instead of failing at the mux step.
    #[test]
    fn missing_ffmpeg_falls_back_to_a_progressive_stream() {
        let mut tool_paths = tools();
        tool_paths.ffmpeg = "/nonexistent/ffmpeg".into();

        let args = build(
            &sample(false, "1080"),
            &Settings::default(),
            &tool_paths,
            Path::new("/tmp/r"),
        );
        let selector = args
            .iter()
            .position(|a| a == "-f")
            .map(|i| args[i + 1].clone());
        assert_eq!(selector.as_deref(), Some("b[height<=1080]/b"));
        assert!(!args.iter().any(|a| a == "--merge-output-format"));
    }

    /// Audio conversion is ffmpeg-only: without it the native container stays.
    #[test]
    fn missing_ffmpeg_skips_mp3_conversion() {
        let mut tool_paths = tools();
        tool_paths.ffmpeg = "/nonexistent/ffmpeg".into();

        let args = build(
            &sample(true, "best"),
            &Settings::default(),
            &tool_paths,
            Path::new("/tmp/r"),
        );
        assert!(!args.iter().any(|a| a == "-x"));
        assert!(!args.iter().any(|a| a == "--audio-format"));
    }

    /// Fragmented formats are downloaded in parallel.
    #[test]
    fn fragments_are_downloaded_concurrently() {
        let args = build(
            &sample(false, "best"),
            &Settings::default(),
            &tools(),
            Path::new("/tmp/r"),
        );
        assert!(args
            .windows(2)
            .any(|w| w[0] == "--concurrent-fragments" && w[1] == "4"));
    }

    /// Without this flag yt-dlp cannot solve YouTube's player challenge.
    #[test]
    fn javascript_runtime_is_passed_to_ytdlp() {
        let mut tool_paths = tools();
        tool_paths.javascript_runtime = Some(crate::features::tools::paths::JsRuntime {
            name: "deno".into(),
            path: "/tmp/deno".into(),
        });
        let args = build(
            &sample(false, "best"),
            &Settings::default(),
            &tool_paths,
            Path::new("/tmp/r"),
        );
        let position = args
            .iter()
            .position(|a| a == "--js-runtimes")
            .expect("the JS runtime must reach yt-dlp");
        assert_eq!(args[position + 1], "deno:/tmp/deno");
    }

    /// The final path must never be inferred from log text again.
    #[test]
    fn result_path_is_requested_from_ytdlp() {
        let args = build(
            &sample(false, "best"),
            &Settings::default(),
            &tools(),
            Path::new("/tmp/result.txt"),
        );
        let position = args
            .iter()
            .position(|a| a == "--print-to-file")
            .expect("--print-to-file must be present");
        assert_eq!(args[position + 1], "after_move:filepath");
        assert_eq!(args[position + 2], "/tmp/result.txt");
    }
}
