# Logn

A quiet room for writing. Logn is the Icelandic word for a windless calm.

Full-screen writing over still or slowly moving scenes, music composed live as it plays, typing that sounds like notes, a typewriter or water, and every draft saved as a plain text file on your disk.

## Run it

You need Node.js 20 or newer.

```bash
npm install
npm start
```

## Build an app you can install

```bash
npm run dist:mac     # on a Mac: release/Logn-1.0.0.dmg and a .zip
npm run dist:win     # on Windows: an installer in release/
npm run dist:linux   # on Linux: an AppImage and a .deb
```

The builds are not code-signed. On macOS, open Logn the first time with right-click › Open; on Windows, choose More info › Run anyway.

## Where things are saved

| What | Where |
|---|---|
| Your drafts | `~/Documents/Logn/`, one `.txt` file per draft. Change it from Drafts › Change folder… or File › Change Drafts Folder… |
| Word goals, the draft you had open, window size | `state.json` in the app data folder |
| Scene, music, keys, typeface and effects | `settings.json` in the app data folder |
| Your background image and audio file | `media/` in the app data folder (Logn keeps its own copy) |

The app data folder is `~/Library/Application Support/Logn` on macOS, `%APPDATA%\Logn` on Windows and `~/.config/Logn` on Linux.

How saving works:

- About half a second after you stop typing, the draft is written to disk. Writes go to a temporary file first and then replace the old one, so a crash never leaves half a file.
- A new draft gets a file the moment it has any text. Once you move past the first line, the file is renamed after it, so the folder reads like a list of titles. Two drafts with the same title become `Title.txt` and `Title 2.txt`.
- Edit a file in another editor, or let Dropbox or iCloud sync it in, and Logn picks up the change if you're not typing in it right then.
- Any `.txt` or `.md` file you drop in the folder shows up in Drafts.
- Deleting a draft moves its file to the Trash.
- Quitting saves whatever you typed last before the window closes.
- The welcome note is not written to disk unless you change it.

Save a copy (Shift+Cmd+S or Ctrl+Shift+S) writes an extra `.txt`, `.md` or PDF wherever you choose. The PDF is set in the typeface you're writing in.

## Keys

| | macOS | Windows and Linux |
|---|---|---|
| New draft | Cmd+N | Ctrl+N |
| Drafts | Cmd+O | Ctrl+O |
| Save now | Cmd+S | Ctrl+S |
| Save a copy | Shift+Cmd+S | Ctrl+Shift+S |
| Scene, Sound, Keys, Page | Cmd+1 to 4 | Ctrl+1 to 4 |
| Play or pause music | Shift+Cmd+M | Ctrl+Shift+M |
| Full screen | Ctrl+Cmd+F | F11 |
| Show or hide the controls | Esc | Esc |

## What's inside

```
main.js        window, menus, protocol, and everything that touches the disk
storage.js     drafts as files: naming, renaming, atomic writes, listing
preload.js     the small bridge the page uses to reach the disk
renderer/
  index.html   markup and styles
  app.js       editor, panels, saving, export
  engine.js    the sound engine: twenty generative pieces and four key sets, all Web Audio
  scenes.js    the procedural backdrops
  fonts/       Newsreader, EB Garamond, Hanken Grotesk, Courier Prime (SIL Open Font License, see fonts/licenses)
  vendor/      jsPDF for PDF export (MIT)
build/icon.png the app icon
```

The page runs with context isolation, a sandbox and a strict content security policy. It can only reach the disk through the functions in `preload.js`: your drafts folder, Logn's own app data folder, and files you pick in an open or save dialog.

All music, sounds, scenes and the icon are original to Logn.
