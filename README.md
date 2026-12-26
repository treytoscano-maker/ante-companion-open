# Ante Design Companion

**Make one precise change to an AI-made design without losing the rest of the image.**

Companion is a small Mac editor from Ante Design. Click a detail in a screenshot, move it or change its text, and check the result. When you press Done you get two files: the **edited PNG** and **instructions.txt**. You choose where to paste them. Companion never sends a chat for you.

Editing is manual and works offline. No account or API key is needed.

![The built-in sample opened in the editor](docs/editor.png)

## Try it in a browser

This runs the editor without building the Mac app. You need Node 24 and npm.

```bash
npm ci
mkdir -p dist evidence
node work/build.cjs
```

Open `dist/Quick-Edit.html`, then choose **Try the class sample** or your own screenshot.

## Build the Mac app

You need an Apple silicon Mac on macOS 15.2 or later, Xcode command line tools and an Apple Development signing certificate.

```bash
npm ci
bash work/build.sh
open "evidence/staged/Ante Companion.app"
```

If you have more than one certificate, set `KODO_SIGNING_IDENTITY` to the 40-character ID of the one to use. Capturing part of another app needs Screen Recording permission. Opening a saved screenshot does not.

## Using it

- **Click** selects. **Drag** moves.
- **Double-click** edits text.
- **Word, Line and Group** set how much a click picks up.
- **Scroll** zooms around the pointer.
- **Edge handles** resize a button and keep its label.
- **⌥⌘K** starts a session on the Mac. **⌥⌘J** shows or hides the edit.

## Limits

- The area behind a moved item is an estimate, especially over a photo. Companion warns you when a repair is risky.
- Companion cannot always name the exact font in a screenshot.
- It cannot guarantee that another AI tool will follow the instructions.
- The optional local AI check, which suggests which design issue to look at first, expects a specific model server at `127.0.0.1:54974`. No model or server is included. Everything else works without it.

## What is in here

This repository contains the Companion editor and its tools. Studio is a separate paid product from Ante Design. Its source code is not included here.

| Folder | Contents |
|---|---|
| `app/` | The editor: selection, text, repair and export |
| `native/` | The Mac app, in Swift |
| `adapters/connect/` | Links the editor to the Mac app and to chat apps |
| `adapters/chatgpt/` | An experimental chat plugin and local rehearsal page |
| `tests/`, `work/` | Tests and build scripts |

Some file names and identifiers still say "Kodo", the project's earlier name. They stay so older saved files keep opening.

See [Testing](docs/TESTING.md), [Contributing](CONTRIBUTING.md) and [Security](SECURITY.md).

## License

The Companion code and tools in this repository are licensed under [Apache 2.0](LICENSE). You can use, modify and distribute the code, including commercially, subject to the license terms.

The code license does not cover the Ante Design logo or samurai artwork. If you distribute a modified app, use your own branding unless you have separate permission. Keep the required attribution notices.

The bundled fonts use the SIL Open Font License 1.1. See [NOTICE](NOTICE) for the artwork files and each font’s license.
