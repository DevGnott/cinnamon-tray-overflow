# cinnamon-tray-overflow

A Windows-style tray overflow applet for the Cinnamon desktop (Linux Mint).
A slim arrow in the panel opens a small popup holding the tray icons and
applets you chose to tuck away.

- **Pick what goes in:** "Symbole verwalten" in the popup lists every tray
  icon (Discord, Steam, VPN, Bluetooth, ...) and every applet in the panel's
  right/bottom zone, each with a switch. On = in the overflow, off = stays in
  the panel. Applies at once and is remembered.
- **Real icons, not copies:** the items keep working as usual; click one in
  the overflow and its own menu opens.
- **New icons are handled:** apps that start later show up in the list, and
  an icon you tucked away goes straight back into the overflow.
- The arrow points to where the popup opens, so it suits horizontal and
  vertical panels.

The UI text is German.

## Install

```bash
git clone https://github.com/DevGnott/cinnamon-tray-overflow.git
ln -s "$PWD/cinnamon-tray-overflow" ~/.local/share/cinnamon/applets/tray-overflow@andre
```

Then right-click the panel → Applets → add "Tray-Überlauf", and move it
next to your tray icons.

Tested on Cinnamon 6.6. Tray icons are taken from the built-in "XApp Status
Applet", which has to be in the same panel.

## License

MIT
