# Privacy Policy

**Last updated:** 1 December 2026

**Applies to:** the Vidaro desktop app and the Vidaro browser extension for
Chrome, Edge, Brave, Vivaldi, Opera and Firefox.

Vidaro is a desktop downloader. It has no Vidaro account, no cloud service,
no analytics and no advertising. The developer does not receive your
downloads, history, settings, cookies or browsing data.

## Short version

- Downloads and metadata requests go from your computer to YouTube.
- The browser extension sends the current YouTube page address and title only
  to the Vidaro app installed on the same computer, over the browser's native
  messaging channel.
- Imported YouTube cookies stay on your computer and are used only to make
  YouTube requests on your behalf.
- The developer operates no server that collects personal data.
- Update checks go directly to GitHub Releases and carry no account or device
  identifier.

## What stays on your device

Vidaro stores the following locally in its application-data folder:

- download queue, history and the paths of downloaded files;
- settings, including the download folder, proxy configuration and theme;
- an optional YouTube session or `cookies.txt` that you import;
- a startup log with technical details such as local paths and error messages.

Downloaded media is written to the folder you choose. None of this local data
is uploaded to the developer.

## Browser extension

The extension runs only on YouTube pages. It reads the page address and title
so it can show the Vidaro button and the in-page picker. When you click a
Vidaro button, use the popup, or choose a format and quality, the extension
sends that information to the Vidaro app on the same computer. It does not
send it to the developer or to any third party.

The extension does not read other websites, your browsing history, your
passwords, or the content of your downloads. Its small preferences are stored
locally by the browser.

## YouTube cookies and sessions

Some videos need a signed-in YouTube session. If you import cookies or a
`cookies.txt`, Vidaro stores that session locally and sends it only to YouTube
as part of the requests it makes for you. The session is not sent to the
developer. You can remove it in Settings, or by deleting Vidaro's application
data.

## Network connections

Vidaro connects to YouTube (directly or through the proxy you configure) to
fetch video information and media. It may also contact the release hosts for
yt-dlp, ffmpeg and Deno when it installs or updates those tools. If you use the
desktop app's updater, it requests the latest release manifest from GitHub and
may download the installer from GitHub Releases; these requests include ordinary
network information such as your IP address, user agent and requested URL.
Vidaro verifies the update signature locally. These services handle data under
their own privacy policies.

Vidaro adds no analytics, advertising identifiers, tracking pixels or
telemetry to these requests.

## What Vidaro does not do

- It does not sell or rent personal data.
- It does not use data for advertising or profiling.
- It does not collect a list of the videos you download.
- It does not receive your cookies or downloaded files.

## Retention and deletion

All data described above is kept on your computer until you delete it.
Uninstalling the app may leave its application-data folder and your downloaded
files in place, so remove those folders yourself if you want a complete
deletion. Removing the browser extension clears its local preferences.

## Third-party services

Vidaro interacts with YouTube and with the projects that provide its download
tools. Their privacy practices are their own. If you configure a proxy, that
proxy operator can see the traffic it carries.

## Children

Vidaro is not directed to children under 13, and the developer does not
knowingly collect data from children.

## Changes

If this policy changes, the updated version will be published in this
repository and on the GitHub Pages privacy page, with a new date.

## Contact

Questions about this policy: [akouldash@outlook.com](mailto:akouldash@outlook.com)
