# Hidden Bar preferences

`preferences/` holds one plain-text file per managed setting. The filename is
Hidden Bar’s preference key, and the file contains only the value. For example,
`isAutoStart` contains `true` or `false`, and `numberOfSecondForAutoHide`
contains a number of seconds. Edit these files directly to set what the next
install will apply.

## Export settings from Hidden Bar

1. Set the options in Hidden Bar’s preferences window.
2. Run this command in Terminal from any directory:

   ```sh
   ~/.dotfiles/packages/hiddenbar/.config/hiddenbar/export.sh
   ```

   The script reads Hidden Bar’s live settings (`com.dwarvesv.minimalbar`) and
   saves the managed values in `~/.dotfiles/packages/hiddenbar/.config/hiddenbar/preferences/`.
   It does not change the app’s settings. It overwrites edits to the saved files.
3. Review the changes before committing them:

   ```sh
   git -C ~/.dotfiles status --short -- packages/hiddenbar/.config/hiddenbar/preferences/
   git -C ~/.dotfiles diff -- packages/hiddenbar/.config/hiddenbar/preferences/
   ```

## Apply the saved settings

Quit Hidden Bar, run `./install.sh hiddenbar` from the dotfiles repo root, then
reopen the app. To preview the install without writing preferences, run
`./install.sh -n hiddenbar`.

The hook writes only the allowlisted keys that have a file. A missing file
leaves that preference alone on the current Mac. To stop managing a key across
future exports, remove it from the allowlist in `schema.sh` and delete its file.

The `isAutoStart` file tracks Hidden Bar’s launch-at-login preference. Hidden
Bar manages the actual login item in macOS. Menu bar positions and app
bookkeeping are not managed. Removing the Stow package removes the links but
does not undo applied settings.
