/**
 * Vidaro — content script for YouTube.
 *
 * Adds "Download with Vidaro" buttons to YouTube (video pages, playlist and
 * channel pages, and every video row). A click opens an in-page picker with
 * format and quality; confirming sends the request with a title to the app,
 * and the button then reflects the real queue state by polling.
 */

(() => {
  "use strict";

  const BUTTON_CLASS = "vidaro-download-btn";
  const STYLE_ID = "vidaro-injected-style";
  const POLL_MS = 1500;

  const QUALITIES = [
    ["best", "Best available"],
    ["4320", "8K (4320p)"],
    ["2160", "4K (2160p)"],
    ["1440", "2K (1440p)"],
    ["1080", "Full HD (1080p)"],
    ["720", "HD (720p)"],
    ["480", "SD (480p)"],
    ["360", "Low (360p)"],
  ];

  /** videoId -> { id, status, percent } so re-injection keeps the state. */
  const state = new Map();
  const watched = new Map(); // videoId -> interval id

  /* ------------------------------------------------------------- messaging -- */

  function call(payload, timeoutMs = 20000) {
    return new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve({ type: "error", message: "Vidaro is not responding" });
        }
      }, timeoutMs);

      try {
        chrome.runtime.sendMessage({ type: "vidaro:call", payload }, (reply) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (chrome.runtime.lastError) {
            resolve({ type: "error", message: chrome.runtime.lastError.message });
            return;
          }
          resolve(reply || { type: "error", message: "no reply" });
        });
      } catch (error) {
        settled = true;
        clearTimeout(timer);
        resolve({ type: "error", message: String(error) });
      }
    });
  }

  /* ------------------------------------------------------------ video ids -- */

  function currentVideoId() {
    try {
      const url = new URL(window.location.href);
      if (url.pathname === "/watch") return url.searchParams.get("v");
      if (url.pathname.startsWith("/shorts/")) return url.pathname.split("/")[2] || null;
    } catch {
      /* ignore */
    }
    return null;
  }

  function videoIdFromHref(href) {
    if (!href) return null;
    try {
      const url = new URL(href, window.location.origin);
      return url.searchParams.get("v");
    } catch {
      return null;
    }
  }

  /** The tab title without the site boilerplate. */
  function pageTitle() {
    return (document.title || "")
      .replace(/\s*[-–|]\s*YouTube( Music)?\s*$/i, "")
      .trim();
  }

  /* ----------------------------------------------------------------- style -- */

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      .${BUTTON_CLASS} {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        margin-inline-start: 8px;
        padding: 7px 14px;
        border: 1px solid rgba(0, 168, 255, 0.45);
        border-radius: 18px;
        background: rgba(0, 168, 255, 0.12);
        color: #0af;
        font: 500 13px/1.2 "Roboto", Arial, sans-serif;
        cursor: pointer;
        transition: background 0.15s ease, color 0.15s ease;
      }
      .${BUTTON_CLASS}:hover:not(:disabled) {
        background: rgba(0, 168, 255, 0.22);
      }
      .${BUTTON_CLASS}:disabled {
        cursor: default;
        opacity: 0.85;
      }
      .${BUTTON_CLASS}[data-state="done"] {
        border-color: rgba(34, 197, 94, 0.5);
        background: rgba(34, 197, 94, 0.14);
        color: #22c55e;
      }
      .${BUTTON_CLASS}[data-state="error"] {
        border-color: rgba(239, 68, 68, 0.5);
        background: rgba(239, 68, 68, 0.14);
        color: #ef4444;
      }
      .${BUTTON_CLASS}[data-state="busy"] {
        color: #8b93a7;
        border-color: rgba(139, 147, 167, 0.4);
        background: transparent;
      }

      /* Shorts action rail: a brand-blue circle with the label underneath.
         YouTube paints its own rail over the video, which can be almost white
         or almost black; a translucent circle and an emoji arrow disappear on
         one of them. Use a solid circle and an inline SVG so the button is
         always visible without hovering. */
      .${BUTTON_CLASS}.vidaro-shorts-btn {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 4px;
        width: 100%;
        margin: 0;
        padding: 0;
        border: none;
        background: transparent;
        color: #fff;
        font: 600 11px/1.2 "Roboto", Arial, sans-serif;
        cursor: pointer;
      }
      .vidaro-shorts-slot {
        display: flex;
        justify-content: center;
        width: 100%;
        margin-top: 8px;
      }
      .vidaro-shorts-icon {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 44px;
        height: 44px;
        border-radius: 50%;
        background: #0a84ff;
        color: #fff;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.45);
        transition: background 0.15s ease, transform 0.15s ease;
      }
      .vidaro-shorts-icon svg {
        display: block;
        width: 22px;
        height: 22px;
      }
      .${BUTTON_CLASS}.vidaro-shorts-btn:hover:not(:disabled) .vidaro-shorts-icon {
        background: #0071e3;
        transform: scale(1.04);
      }
      .${BUTTON_CLASS}.vidaro-shorts-btn[data-state="done"] .vidaro-shorts-icon {
        background: #16a34a;
      }
      .${BUTTON_CLASS}.vidaro-shorts-btn[data-state="error"] .vidaro-shorts-icon {
        background: #dc2626;
      }
      .${BUTTON_CLASS}.vidaro-shorts-btn[data-state="busy"] .vidaro-shorts-icon {
        background: rgba(0, 0, 0, 0.7);
      }
      .vidaro-shorts-label {
        max-width: 68px;
        padding: 2px 6px;
        border-radius: 8px;
        background: rgba(0, 0, 0, 0.62);
        color: #fff;
        font-size: 11px;
        line-height: 1.35;
        text-align: center;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      /* ---- in-page quality picker ---- */
      .vidaro-overlay {
        position: fixed;
        inset: 0;
        z-index: 2147483646;
        background: rgba(0, 0, 0, 0.55);
        display: flex;
        align-items: center;
        justify-content: center;
        font: 13px/1.45 "Roboto", Arial, sans-serif;
      }
      .vidaro-modal {
        width: 330px;
        max-width: calc(100vw - 40px);
        background: #16161a;
        color: #e8eaf0;
        border: 1px solid #2a2a31;
        border-radius: 12px;
        padding: 16px;
        box-shadow: 0 18px 60px rgba(0, 0, 0, 0.5);
      }
      .vidaro-modal h3 {
        margin: 0 0 12px;
        font-size: 14px;
        font-weight: 600;
        letter-spacing: 0.2px;
      }
      .vidaro-modal .vidaro-name {
        font-size: 12.5px;
        color: #9aa1ad;
        margin: 0 0 14px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        direction: ltr;
      }
      .vidaro-modal label {
        display: block;
        font-size: 11px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.6px;
        color: #9aa1ad;
        margin: 12px 0 6px;
      }
      .vidaro-modal select {
        width: 100%;
        box-sizing: border-box;
        background: #0f0f12;
        color: #e8eaf0;
        border: 1px solid #2a2a31;
        border-radius: 8px;
        padding: 8px 10px;
        font: inherit;
        outline: none;
      }
      .vidaro-modal select:focus {
        border-color: #0a84ff;
      }
      .vidaro-modal .vidaro-seg {
        display: flex;
        gap: 8px;
      }
      .vidaro-modal .vidaro-seg button {
        flex: 1;
        padding: 8px 10px;
        border-radius: 8px;
        border: 1px solid #2a2a31;
        background: transparent;
        color: #c7ccd6;
        font: inherit;
        cursor: pointer;
      }
      .vidaro-modal .vidaro-seg button.active {
        background: rgba(10, 132, 255, 0.16);
        border-color: rgba(10, 132, 255, 0.55);
        color: #4da3ff;
      }
      .vidaro-modal .vidaro-actions {
        display: flex;
        gap: 10px;
        margin-top: 18px;
      }
      .vidaro-modal .vidaro-actions button {
        flex: 1;
        padding: 9px 12px;
        border-radius: 8px;
        font: inherit;
        font-weight: 600;
        cursor: pointer;
      }
      .vidaro-modal .vidaro-add {
        border: none;
        background: #0a84ff;
        color: #fff;
      }
      .vidaro-modal .vidaro-add:hover {
        background: #2492ff;
      }
      .vidaro-modal .vidaro-cancel {
        border: 1px solid #2a2a31;
        background: transparent;
        color: #c7ccd6;
      }
      .vidaro-modal .vidaro-error {
        margin-top: 10px;
        font-size: 12px;
        color: #ef4444;
      }
    `;
    document.documentElement.appendChild(style);
  }

  /* ------------------------------------------------- in-page quality picker -- */

  let modal = null;

  function closeModal() {
    if (modal) {
      modal.overlay.remove();
      modal = null;
    }
  }

  /** Open the picker. `request` carries url/title/kind/onSent. */
  function openPicker(request) {
    closeModal();

    const overlay = document.createElement("div");
    overlay.className = "vidaro-overlay";
    const card = document.createElement("div");
    card.className = "vidaro-modal";

    card.innerHTML = `
      <h3>Download with Vidaro</h3>
      <div class="vidaro-name"></div>
      <label>Format</label>
      <div class="vidaro-seg">
        <button type="button" data-format="mp4" class="active">Video (MP4)</button>
        <button type="button" data-format="mp3">Audio (MP3)</button>
      </div>
      <label>Quality</label>
      <select class="vidaro-quality">
        ${QUALITIES.map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}
      </select>
      <div class="vidaro-actions">
        <button type="button" class="vidaro-cancel">Cancel</button>
        <button type="button" class="vidaro-add">Add to queue</button>
      </div>
      <div class="vidaro-error" hidden></div>
    `;

    const name = card.querySelector(".vidaro-name");
    name.textContent = request.title || request.url;
    name.title = request.title || request.url;

    let audioOnly = false;
    card.querySelectorAll(".vidaro-seg button").forEach((button) => {
      button.addEventListener("click", () => {
        card.querySelectorAll(".vidaro-seg button").forEach((b) => b.classList.remove("active"));
        button.classList.add("active");
        audioOnly = button.dataset.format === "mp3";
        const quality = card.querySelector(".vidaro-quality");
        quality.parentElement.style.display = audioOnly ? "none" : "";
      });
    });

    card.querySelector(".vidaro-cancel").addEventListener("click", closeModal);
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) closeModal();
    });
    document.addEventListener("keydown", function onKey(event) {
      if (event.key === "Escape") {
        closeModal();
        document.removeEventListener("keydown", onKey);
      }
    });

    card.querySelector(".vidaro-add").addEventListener("click", async () => {
      const add = card.querySelector(".vidaro-add");
      const errorBox = card.querySelector(".vidaro-error");
      add.disabled = true;
      add.textContent = "Sending…";
      errorBox.hidden = true;

      const reply = await call({
        type: "download",
        url: request.url,
        quality: card.querySelector(".vidaro-quality").value,
        audioOnly,
        title: request.title || "",
      });

      if (reply && reply.type === "error") {
        add.disabled = false;
        add.textContent = "Add to queue";
        errorBox.textContent = reply.message || "Vidaro is unavailable";
        errorBox.hidden = false;
        return;
      }

      closeModal();
      if (typeof request.onSent === "function") {
        request.onSent(reply && reply.data ? reply.data.id : null);
      }
    });

    overlay.appendChild(card);
    document.documentElement.appendChild(overlay);
    modal = { overlay, request };
  }

  /* ---------------------------------------------------------------- button -- */

  /** Inline SVG icons: emoji glyphs render differently per browser/OS and can
   *  turn into a coloured square or disappear entirely on the Shorts rail. */
  function shortsIconMarkup(name) {
    const paths = {
      download: '<path d="M12 3v11.5"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>',
      check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
      retry: '<path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/>',
      pause: '<path d="M9 6v12"/><path d="M15 6v12"/>',
      progress: '<path d="M12 3v11.5"/><path d="m7 10 5 5 5-5"/>',
    };
    return (
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
      'stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      (paths[name] || paths.download) +
      "</svg>"
    );
  }

  /** Update the round Shorts button, whose label lives in child spans. */
  function shortsLabel(button, videoId) {
    const current = state.get(videoId);
    let icon = "download";
    let label = "Vidaro";
    let visual = "idle";
    let disabled = false;

    if (current) {
      if (current.status === "completed") {
        icon = "check";
        label = "Saved";
        visual = "done";
        disabled = true;
      } else if (current.status === "error") {
        icon = "retry";
        label = "Retry";
        visual = "error";
      } else if (current.status === "cancelled") {
        label = "Download";
      } else if (current.status === "paused") {
        icon = "pause";
        label = `${Math.floor(current.percent || 0)}%`;
        visual = "busy";
      } else {
        icon = "progress";
        label = `${Math.floor(current.percent || 0)}%`;
        visual = "busy";
        disabled = true;
      }
    }

    button.disabled = disabled;
    button.dataset.state = visual;
    const iconElement = button.querySelector(".vidaro-shorts-icon");
    const labelElement = button.querySelector(".vidaro-shorts-label");
    if (iconElement) iconElement.innerHTML = shortsIconMarkup(icon);
    if (labelElement) labelElement.textContent = label;
    button.title = label === "Vidaro" ? "Download with Vidaro" : label;
  }

  /** Label text/state for a video button from the queue state. */
  function videoLabel(button, videoId) {
    if (button.dataset.variant === "shorts") {
      shortsLabel(button, videoId);
      return;
    }
    const current = state.get(videoId);
    if (!current) {
      button.textContent = button.dataset.compact ? "⬇ Vidaro" : "⬇ Download with Vidaro";
      button.disabled = false;
      button.dataset.state = "idle";
      return;
    }
    if (current.status === "completed") {
      button.textContent = "✓ Downloaded";
      button.disabled = true;
      button.dataset.state = "done";
    } else if (current.status === "error") {
      button.textContent = "↻ Retry";
      button.disabled = false;
      button.dataset.state = "error";
    } else if (current.status === "cancelled") {
      button.textContent = "⬇ Download again";
      button.disabled = false;
      button.dataset.state = "idle";
    } else if (current.status === "paused") {
      button.textContent = `❚❚ Paused ${Math.floor(current.percent || 0)}%`;
      button.disabled = false;
      button.dataset.state = "busy";
    } else {
      button.textContent = `↓ ${Math.floor(current.percent || 0)}%`;
      button.disabled = true;
      button.dataset.state = "busy";
    }
  }

  /** Shared click behaviour: resume a paused download, else open the picker. */
  function bindVideoAction(button, videoId) {
    button.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();

      const current = state.get(videoId);
      if (current && current.status === "paused") {
        await call({ type: "controlDownload", id: current.id, action: "resume" });
        return;
      }

      openPicker({
        url: `https://www.youtube.com/watch?v=${videoId}`,
        title: pageTitle(),
        kind: "video",
        onSent(id) {
          if (id) {
            state.set(videoId, { id, status: "queued", percent: 0 });
            watch(videoId, id);
          }
          videoLabel(button, videoId);
        },
      });
    });
  }

  /** A button that opens the picker for one video. */
  function makeButton(videoId, compact) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = BUTTON_CLASS;
    button.dataset.videoId = videoId;
    if (compact) {
      button.dataset.compact = "1";
      button.style.padding = "3px 10px";
      button.style.fontSize = "11px";
      button.style.marginInlineStart = "6px";
    }
    videoLabel(button, videoId);
    bindVideoAction(button, videoId);

    return button;
  }

  /** A round action-rail button, used on Shorts. */
  function makeShortsButton(videoId) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `${BUTTON_CLASS} vidaro-shorts-btn`;
    button.dataset.videoId = videoId;
    button.dataset.variant = "shorts";
    button.innerHTML =
      '<span class="vidaro-shorts-icon" aria-hidden="true"></span>' +
      '<span class="vidaro-shorts-label"></span>';
    videoLabel(button, videoId);
    bindVideoAction(button, videoId);
    return button;
  }

  /** A button that opens the picker for a whole playlist / channel page. */
  function makePageButton(url, kind) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = BUTTON_CLASS;
    button.dataset.vidaroPage = kind;
    const label = kind === "playlist" ? "⬇ Vidaro — playlist" : "⬇ Vidaro — channel";
    button.textContent = label;

    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();

      openPicker({
        url,
        title: pageTitle(),
        kind,
        onSent() {
          button.dataset.state = "done";
          button.textContent = "✓ Sent to Vidaro";
          setTimeout(() => {
            button.dataset.state = "idle";
            button.textContent = label;
          }, 2500);
        },
      });
    });

    return button;
  }

  /** Poll the queue until this item reaches a final state. */
  function watch(videoId, itemId) {
    if (watched.has(videoId)) return;
    const timer = setInterval(async () => {
      const reply = await call({ type: "getItemStatus", id: itemId }, 8000);
      const item = reply && reply.item;

      if (!item) {
        clearInterval(timer);
        watched.delete(videoId);
        state.delete(videoId);
        refresh(videoId);
        return;
      }

      state.set(videoId, { id: itemId, status: item.status, percent: item.percent });
      refresh(videoId);

      if (["completed", "error", "cancelled"].includes(item.status)) {
        clearInterval(timer);
        watched.delete(videoId);
      }
    }, POLL_MS);
    watched.set(videoId, timer);
  }

  function refresh(videoId) {
    document.querySelectorAll(`.${BUTTON_CLASS}`).forEach((button) => {
      if (button.dataset.videoId !== videoId) return;
      const current = state.get(videoId);
      if (!current) return;
      videoLabel(button, videoId);
    });
  }

  /* ------------------------------------------------------- page-level urls -- */

  /** The playlist this page is browsing, or null. Mixes have no queue page. */
  function playlistUrl() {
    try {
      const url = new URL(window.location.href);
      const list = url.searchParams.get("list");
      if (!list || /^(RD|UL|LM)/.test(list)) return null;
      return `https://www.youtube.com/playlist?list=${list}`;
    } catch {
      return null;
    }
  }

  /** The channel this page belongs to, or null. */
  function channelUrl() {
    try {
      const url = new URL(window.location.href);
      const match = url.pathname.match(/\/@([%\w.-]+)/);
      if (match) return `https://www.youtube.com/@${match[1]}`;
      const legacy = url.pathname.match(/^\/(channel|c|user)\/([\w-]+)/);
      if (legacy) return `https://www.youtube.com/${legacy[1]}/${legacy[2]}`;
    } catch {
      /* ignore */
    }
    return null;
  }

  /* ------------------------------------------------------------- injection -- */

  function findTitleBar() {
    const selectors = [
      "ytd-watch-metadata #title",
      "#title h1",
      "h1.ytd-watch-metadata",
      "#above-the-fold #title",
    ];
    for (const selector of selectors) {
      const element = document.querySelector(selector);
      if (element) return element;
    }
    return null;
  }

  function injectWatchButton() {
    const videoId = currentVideoId();
    if (!videoId) return;
    if (document.querySelector(`.${BUTTON_CLASS}[data-video-id="${videoId}"]`)) return;

    const anchor = findTitleBar();
    if (!anchor) return;

    const holder = document.createElement("span");
    holder.style.display = "inline-flex";
    holder.style.verticalAlign = "middle";
    holder.appendChild(makeButton(videoId, false));

    // On a watch page that browses a playlist, offer the whole list too.
    const playlist = playlistUrl();
    if (playlist) {
      holder.appendChild(makePageButton(playlist, "playlist"));
    }

    // Place it after the title text so it never covers YouTube's own controls.
    anchor.appendChild(holder);
  }

  /** The visible action rail on the active Short, across YouTube layouts. */
  function findShortsActions() {
    const selectors = [
      ".ytReelPlayerOverlayViewModelActionsContainer reel-action-bar-view-model",
      "yt-reel-player-overlay-view-model reel-action-bar-view-model",
      "reel-action-bar-view-model.ytwReelActionBarViewModelHost",
      ".ytReelPlayerOverlayViewModelActionsContainer",
      "ytd-reel-player-overlay-renderer #actions",
      "ytd-reel-video-renderer #actions",
      "#actions.ytd-reel-player-overlay-renderer",
    ];
    const active = document.querySelector(
      "ytd-reel-video-renderer[is-active], yt-reel-video-renderer[is-active]",
    );
    const scopes = active ? [active, document] : [document];
    const seen = new Set();

    for (const scope of scopes) {
      for (const selector of selectors) {
        for (const node of scope.querySelectorAll(selector)) {
          if (seen.has(node)) continue;
          seen.add(node);
          const rect = node.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) continue;
          if (rect.bottom < 0 || rect.top > window.innerHeight) continue;
          return node;
        }
      }
    }
    return null;
  }

  function injectShortsButton() {
    const videoId = currentVideoId();
    if (!videoId) return;

    const selector = `.${BUTTON_CLASS}[data-variant="shorts"][data-video-id="${videoId}"]`;
    const existing = document.querySelector(selector);
    if (existing) {
      if (existing.getBoundingClientRect().width > 0) return;
      const slot = existing.closest(".vidaro-shorts-slot");
      (slot || existing).remove();
    }

    const actions = findShortsActions();
    if (!actions) return;

    const slot = document.createElement("div");
    slot.className = "vidaro-shorts-slot";
    slot.appendChild(makeShortsButton(videoId));

    // YouTube's native Download button (Premium) sits at the bottom of the
    // rail and is itself hidden until hovered. Appending after it pushes our
    // button under the viewport, leaving only the label visible, so go just
    // above the last action instead of becoming the last action.
    const rail = actions.matches(
      "reel-action-bar-view-model, .ytwReelActionBarViewModelHost",
    );
    if (rail && actions.lastElementChild) {
      actions.insertBefore(slot, actions.lastElementChild);
    } else {
      actions.appendChild(slot);
    }
  }

  function injectListButtons() {
    const rows = document.querySelectorAll(
      "ytd-playlist-video-renderer, ytd-playlist-panel-video-renderer, ytd-rich-item-renderer, ytd-grid-video-renderer, ytd-video-renderer",
    );

    for (const row of rows) {
      if (row.querySelector(`.${BUTTON_CLASS}`)) continue;

      const link = row.querySelector('a#video-title, a#thumbnail, a#video-title-link, a#wtvideo-title');
      const videoId = videoIdFromHref(link && link.href);
      if (!videoId) continue;

      const button = makeButton(videoId, true);
      const holder = document.createElement("span");
      holder.style.display = "inline-flex";
      holder.appendChild(button);

      const target = row.querySelector("#metadata-line, #metadata, .inline-metadata-item");
      if (target && target.parentNode) {
        target.parentNode.insertBefore(holder, target.nextSibling);
      } else if (link && link.parentNode) {
        link.parentNode.insertBefore(holder, link.nextSibling);
      }
    }
  }

  function pageHolder(button, marginInlineStart) {
    const holder = document.createElement("span");
    holder.style.display = "inline-flex";
    holder.style.marginInlineStart = marginInlineStart;
    holder.style.alignItems = "center";
    holder.appendChild(button);
    return holder;
  }

  /** Place the playlist button in whichever header YouTube is rendering today. */
  function injectPlaylistButton(playlist) {
    const existing = document.querySelector('[data-vidaro-page="playlist"]');
    if (existing) {
      if (existing.getBoundingClientRect().width > 0) return;
      // A previous layout left the button inside a hidden header node; move it
      // instead of refusing to inject again.
      const holder = existing.parentElement;
      (holder || existing).remove();
    }

    // The 2026 playlist page replaced ytd-playlist-header-renderer with lit
    // components; the old element still exists but is empty and hidden.
    const placements = [
      () => {
        const row = document.querySelector(".ytFlexibleActionsViewModelActionRow");
        if (!row) return null;
        const holder = pageHolder(makePageButton(playlist, "playlist"), "12px");
        holder.style.marginTop = "10px";
        row.insertAdjacentElement("afterend", holder);
        return holder;
      },
      () => {
        const target = document.querySelector(
          "ytd-playlist-header-renderer:not([hidden]) #actions, ytd-playlist-header-renderer:not([hidden]) yt-flexible-actions-renderer #actions",
        );
        if (!target) return null;
        const holder = pageHolder(makePageButton(playlist, "playlist"), "12px");
        target.appendChild(holder);
        return holder;
      },
      () => {
        const target = document.querySelector(".ytPageHeaderViewModelContent");
        if (!target) return null;
        const holder = pageHolder(makePageButton(playlist, "playlist"), "0");
        holder.style.marginTop = "10px";
        target.appendChild(holder);
        return holder;
      },
      () => {
        const target = document.querySelector("#page-header");
        if (!target) return null;
        const holder = pageHolder(makePageButton(playlist, "playlist"), "12px");
        target.appendChild(holder);
        return holder;
      },
    ];

    for (const place of placements) {
      const holder = place();
      if (!holder) continue;
      // Appending to a hidden remnant still yields a zero-width button; if
      // that happens, try the next anchor rather than shipping an invisible UI.
      if (holder.getBoundingClientRect().width > 0) return;
      holder.remove();
    }
  }

  function injectPageButtons() {
    // Playlist pages: near the header (title / actions row).
    const playlist = playlistUrl();
    const onPlaylistPage = /\/playlist/.test(window.location.pathname);
    if (playlist && onPlaylistPage) {
      injectPlaylistButton(playlist);
    }

    // Channel pages: inside the tab bar row so it survives layout shifts.
    const channel = channelUrl();
    if (channel && !document.querySelector('[data-vidaro-page="channel"]')) {
      const tabs = document.querySelector(
        "yt-tab-shape-tabs, yt-tab-shape-tabs--small, ytd-c4-tabbed-header-renderer #tabs, #tabs",
      );
      if (tabs) {
        const holder = document.createElement("span");
        holder.style.display = "inline-flex";
        holder.style.marginInlineStart = "16px";
        holder.style.alignSelf = "center";
        holder.appendChild(makePageButton(channel, "channel"));
        tabs.appendChild(holder);
      }
    }
  }

  function injectAll() {
    injectStyle();
    try {
      injectWatchButton();
      injectShortsButton();
      injectListButtons();
      injectPageButtons();
    } catch (error) {
      console.warn("[Vidaro] injection failed", error);
    }
  }

  /* ------------------------------------------------------------------- spa -- */

  let pending = null;
  function scheduleInject() {
    if (pending) clearTimeout(pending);
    pending = setTimeout(injectAll, 400);
  }

  function start() {
    injectAll();

    // YouTube is a single-page app: navigation replaces the DOM without a load
    // event, so re-run on any mutation batch (debounced).
    const observer = new MutationObserver(scheduleInject);
    observer.observe(document.body, { childList: true, subtree: true });

    window.addEventListener("yt-navigate-finish", scheduleInject);
    window.addEventListener("beforeunload", () => {
      observer.disconnect();
      for (const timer of watched.values()) clearInterval(timer);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
