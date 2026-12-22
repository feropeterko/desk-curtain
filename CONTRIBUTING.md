# Contributing

Bug reports and pull requests are welcome. For anything security related see [SECURITY.md](SECURITY.md).

## Layout

| Path | Contents |
|---|---|
| `extension/desk-curtain@feropeterko.github.io/` | GNOME Shell extension (GJS): `extension.js`, `prefs.js`, modules in `lib/` |
| `inputd/` | `desk-curtain-inputd`, the root service that grabs local input (Python) |
| `helper/` | polkit-protected helper that turns GDM automatic login on and off |
| `app/` | the settings window as an application of its own |
| `po/` | translations |
| `cli/` | `desk-curtain-ctl` |
| `debian/` | package metadata and maintainer scripts, used by `make deb` |
| `tests/gjs/`, `tests/py/` | unit tests |
| `tests/shell/` | checks that run inside an isolated headless GNOME Shell |
| `docs/` | [architecture](docs/ARCHITECTURE.md) and [manual tests](docs/MANUAL_TESTS.md) |

## Testing

```bash
make test        # fast, no session needed
make test-shell  # headless GNOME Shell with its own home, D-Bus and in-memory settings
```

Write a failing test first where you can. Modules without GNOME Shell imports (`stateMachine.js`, `cursorPlacement.js`,
`windowSnapshot.js` and others) are kept pure so that they can be unit-tested.

Changes to the lock screen, the pointer or the session flow also need `make test-shell`, and then a live test with a real RDP client.

### Live tests can lock you out

A mistake can leave you with a covered screen and a dead keyboard. Before connecting, start a timer that stops the input service:

```bash
sudo systemd-run --collect --on-active=600 --unit=desk-curtain-failsafe \
    sh -c 'systemctl mask --runtime desk-curtain-inputd.service; systemctl stop desk-curtain-inputd.service'
```

Afterwards, and before the next test:

```bash
sudo systemctl stop desk-curtain-failsafe.timer
sudo systemctl unmask --runtime desk-curtain-inputd.service
```

GNOME Shell loads extension code only at login, so log out and back in after installing a new build.

## Code style

- English only, in code, comments, messages and documentation. Other languages belong in translations.
- 4 spaces, single quotes and semicolons in JavaScript; PEP 8 with lines up to 120 characters in Python.
- Comments explain why, not what.
- User-visible strings go through `_()`, as plain strings outside template literals. Update every file in `po/` with
  them; `make test` fails if a translation is incomplete.
- Every source file starts with an SPDX license line. By contributing you agree to license your work under GPL-2.0-or-later.

## Translations

Copy `po/cs.po` to `po/<language>.po`, change the `Language` and `Plural-Forms` headers and translate the `msgstr` lines. An
underscore marks the letter used with Alt. The application menu entry and the administrator password dialog have their
translations in `debian/files/*.desktop` and `helper/*.policy`. `make deb` picks up everything in `po/`.

## Releasing

1. Raise `version-name` in `extension/desk-curtain@feropeterko.github.io/metadata.json` and update [CHANGELOG.md](CHANGELOG.md).
2. Run `make test test-shell deb`, install the package and go through [docs/MANUAL_TESTS.md](docs/MANUAL_TESTS.md).
3. Tag the commit `v<version>` and push the tag. The release workflow builds the package and attaches it to a GitHub release.

### Supporting a new GNOME version

The extension uses private GNOME Shell modules (`AuthPrompt`, `ScreenShield`, layout manager), so every new GNOME version
has to be checked. Run all tests on it, then update `shell-version` in `metadata.json` and the `gnome-shell` range in `debian/control.in`.
