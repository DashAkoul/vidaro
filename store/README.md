# Store listing screenshots

These are the upload-ready images for the browser-store listings. They are
not used by the app or the README.

| Store | Size | Files |
| --- | --- | --- |
| Chrome Web Store | 1280 × 800 | `chrome/screenshot-1-picker.jpg`, `chrome/screenshot-2-button.jpg`, `chrome/screenshot-3-popup.jpg` |
| Firefox AMO | 1200 × 900 (4:3) | `firefox/screenshot-1-picker.jpg`, `firefox/screenshot-2-button.jpg`, `firefox/screenshot-3-popup.jpg` |

Upload order: in-page quality picker, the button under a video, then the
toolbar popup. Chrome accepts 1280 × 800 or 640 × 400; Firefox wants 4:3,
at least 1000 × 750.

For the Chrome Web Store use `vidaro-extension-chrome-store-<v>.zip` from the
release (no development `key`); the keyed `chromium` zip is for Load unpacked.
The Store assigns the item id, which must be added to the app's native-host
allow-list after the first upload.

The Firefox package declares `data_collection_permissions` for
`browsingActivity` and `websiteContent`; AMO shows those in the install
prompt because the URL/title is handed to the local Vidaro app. It targets
Firefox 140+ so that consent prompt is available.
