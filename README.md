# HASEEB UASSETGUI (Android)

An Android port of the **UAssetGUI** workflow — open, browse, search and edit Unreal
Engine `.uasset` / `.uexp` files. Plain Java + XML, so it imports cleanly into **AIDE**
(and Android Studio).

Package: `com.haseeb.uassetgui`  ·  App name: **HASEEB UASSETGUI**

## UI

Dark theme, matching the reference UAssetGUI app:

- **Toolbar** — `☰` menu and `⚙` settings on the left; **↶ Undo** / **↷ Redo** in the
  middle; **Open / Save** on the right (the button reads **Open** until a file is
  loaded, then turns green and reads **Save**).
- **Column header** — `#`, `Name`, `Type`, `Variant`, `Value` (Value in orange), exactly
  like the reference table.
- **Rows** — tree rows show a **`+` / `-`** expander, a coloured type icon
  (blue = struct/object, red = array/map) and the name; leaf rows show
  `#`, `Name`, `Type`, `Variant`, `Value`.
- **Empty state** — with no file open you just see the toolbar, the column header and an
  empty list.
- `☰` shows the **data** — a list of the asset's entries; tap one to open it in the
  `+` / `-` tree (no options here).
- `⚙` holds the options: **Search**, **Name Map**, **Expand All**, **Collapse All**, **Info**.

## Editing

Tap any value row and the inline editor opens in the toolbar area (outside the menu):
property name, input box, **Set** and **X**. Edits are written in place, so file size and
structure stay intact. **Undo / Redo** step back and forward through your edits.

## Opening

Tapping **Open** lets you select the `.uasset` **and** its `.uexp` together (multi-select).
Both are required and must share the same base name:

- only one file selected -> "Select both .uasset and .uexp" (the app then asks for the
  missing one)
- different base names -> "File name mismatch please load file with same name"

## Saving

Pressing **Save** writes the edited file straight to:

```
/storage/emulated/0/Download/HASEEB/
```

- On Android 10+ the app asks for **All files access** once; if it isn't granted it falls
  back to the system Downloads provider, which still lands the file in
  `Download/HASEEB/`.
- On Android 9 and below it uses the normal storage permission.

## Limitations

- **Split assets are handled.** The `.uexp` is concatenated onto the `.uasset`, because
  the export/property offsets in a cooked asset run past the end of the `.uasset` and
  continue into the `.uexp`. Both files are required.
- **Unversioned packages** (no object version stored in the file - common in UE 4.25+ /
  UE 5 game builds) are supported: the engine version is auto-detected. Only assets that
  store properties *without tags* (the `PKG_UnversionedProperties` flag) still need a
  `.usmap` mappings file.
- UE5.1+ property-tag format is not decoded yet.
- Edits are in-place (strings must keep their original length).

Verified against UE 4.18, 4.20, UE 5.7 and a real UE 4.26 cooked game asset.

## Project layout (AIDE-friendly)

```
AndroidManifest.xml
src/com/haseeb/uassetgui/MainActivity.java     <- toolbar, tree/table, editing
src/com/haseeb/uassetgui/UEParser.java         <- the asset format reader
res/layout/activity_main.xml
res/layout/row.xml
res/values/colors.xml
res/values/styles.xml
res/values/strings.xml
res/mipmap-*/ic_launcher.png
build.gradle
```

## Opening it in AIDE

1. Copy this folder onto the device (or unzip it there).
2. In AIDE: **Open** → navigate to the folder → it detects an Android project.
3. Press **Run**.

## Notes

`UEParser` is pure Java with no Android dependencies, so you can also compile and test it
on a desktop JVM.


## Signing / installing (important)

- If a previous build of this app is already installed, Android refuses to install a new
  build signed with a different key ("App not installed"). Uninstall the old one first.
- AIDE signs with its own debug key, so an AIDE-built APK will NOT install over the one
  built here. Uninstall first, then install.
- Do NOT use MT Manager's "APK optimization" - it re-compresses resources and can make
  the app crash. If you must sign with MT Manager, use plain signing (v1+v2+v3), no optimize.
- The included `debug.keystore` (store/key password: android, alias: androiddebugkey) is the
  key this project is signed with. Point AIDE at it if you want matching signatures.

## If the app crashes

A crash handler is installed. After a crash look for:
    /storage/emulated/0/Download/HASEEB/crash.txt
Also saved to Android/data/com.haseeb.uassetgui/files/crash.txt
Send that file and the reason will be fixed.
