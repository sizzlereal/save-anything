# Save Anything

<p align="center"><img src="site/img/icon.png" width="128" alt="Save Anything icon"></p>

A Safari extension for Mac, iPhone and iPad from [Euro Digital Partners](https://www.eurodigitalpartners.com/apps/saveeverything/) that brings back right-click and lets you save videos and images from sites that block it. You choose the file name and, on the Mac, the folder.

- Re-enables right-click, selection, drag and copy on pages that block them
- Save video at the quality you pick; streams delivered in pieces are joined into one file
- Save images, even under an overlay
- Toolbar button for iPhone and iPad, where there is no right-click
- No account, no analytics, no servers

Product page: https://www.eurodigitalpartners.com/apps/saveeverything/

**Requires:** Safari 16+, macOS 13+ or iOS/iPadOS 16+. DRM-protected video can't be saved. Use it only for content you have the right to keep.

## Build

Open `Save Anything/Save Anything.xcodeproj` (Mac) or `iOS/` (iPhone and iPad) in Xcode and run. Then enable the extension in Safari ▸ Settings ▸ Extensions.

## Layout

- `ext/` — extension source (JavaScript)
- `Save Anything/`, `iOS/` — Xcode projects wrapping the extension
- `site/` — the product page; `deploy.sh` uploads it

## License

All rights reserved. The source is published for reference only; see [LICENSE](LICENSE).
