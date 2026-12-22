# SPDX-License-Identifier: GPL-2.0-or-later
EXT := extension/desk-curtain@feropeterko.github.io
UUID := desk-curtain@feropeterko.github.io
VERSION := $(shell sed -n 's/.*"version-name": *"\([^"]*\)".*/\1/p' $(EXT)/metadata.json)
PKG := build/pkg
DEB := build/desk-curtain_$(VERSION)_all.deb

.PHONY: test schemas locale deb clean
test:
	gjs -m tests/gjs/run.js
	python3 -I -m unittest discover -s tests/py -t . -q; rc=$$?; [ $$rc -eq 0 ] || [ $$rc -eq 5 ]

schemas:
	glib-compile-schemas --strict $(EXT)/schemas

# po/<language>.po -> locale/<language>/LC_MESSAGES/desk-curtain.mo, where GNOME Shell looks for it
locale: $(patsubst po/%.po,$(EXT)/locale/%/LC_MESSAGES/desk-curtain.mo,$(wildcard po/*.po))

$(EXT)/locale/%/LC_MESSAGES/desk-curtain.mo: po/%.po
	mkdir -p $(@D)
	python3 -I -m babel.messages.frontend --quiet compile -i $< -o $@

deb: test schemas locale
	rm -rf $(PKG)
	install -d $(PKG)/DEBIAN $(PKG)/usr/share/gnome-shell/extensions/$(UUID)
	cp -r $(EXT)/metadata.json $(EXT)/extension.js $(EXT)/prefs.js $(EXT)/lib $(EXT)/schemas $(EXT)/locale \
		$(PKG)/usr/share/gnome-shell/extensions/$(UUID)/
	install -D -m644 cli/args.js $(PKG)/usr/share/gnome-shell/extensions/$(UUID)/cli/args.js
	install -D -m644 $(EXT)/schemas/org.gnome.shell.extensions.desk-curtain.gschema.xml \
		$(PKG)/usr/share/glib-2.0/schemas/org.gnome.shell.extensions.desk-curtain.gschema.xml
	install -D -m755 inputd/desk-curtain-inputd $(PKG)/usr/libexec/desk-curtain-inputd
	install -D -m755 helper/desk-curtain-helper $(PKG)/usr/libexec/desk-curtain-helper
	install -d $(PKG)/usr/lib/desk-curtain
	install -m644 inputd/caller.py inputd/devices.py inputd/protocol.py inputd/translate.py inputd/xkb.py helper/gdmconf.py \
		$(PKG)/usr/lib/desk-curtain/
	install -D -m644 inputd/io.github.feropeterko.DeskCurtain.Input.conf $(PKG)/usr/share/dbus-1/system.d/io.github.feropeterko.DeskCurtain.Input.conf
	install -D -m644 inputd/io.github.feropeterko.DeskCurtain.Input.service $(PKG)/usr/share/dbus-1/system-services/io.github.feropeterko.DeskCurtain.Input.service
	install -D -m644 inputd/desk-curtain-inputd.service $(PKG)/usr/lib/systemd/system/desk-curtain-inputd.service
	install -D -m644 helper/io.github.feropeterko.desk-curtain.policy $(PKG)/usr/share/polkit-1/actions/io.github.feropeterko.desk-curtain.policy
	install -D -m644 debian/files/50-desk-curtain.conf $(PKG)/usr/lib/systemd/logind.conf.d/50-desk-curtain.conf
	install -D -m644 debian/files/io.github.feropeterko.DeskCurtain.desktop $(PKG)/usr/share/applications/io.github.feropeterko.DeskCurtain.desktop
	install -D -m644 debian/files/io.github.feropeterko.DeskCurtain.svg $(PKG)/usr/share/icons/hicolor/scalable/apps/io.github.feropeterko.DeskCurtain.svg
	install -D -m755 app/desk-curtain-settings $(PKG)/usr/libexec/desk-curtain-settings
	install -D -m755 cli/desk-curtain-ctl $(PKG)/usr/bin/desk-curtain-ctl
	install -D -m644 debian/copyright $(PKG)/usr/share/doc/desk-curtain/copyright
	install -D -m644 README.md $(PKG)/usr/share/doc/desk-curtain/README.md
	chmod -R u=rwX,go=rX $(PKG)/usr/share/gnome-shell
	rm -f $(PKG)/usr/share/gnome-shell/extensions/$(UUID)/schemas/gschemas.compiled
	glib-compile-schemas $(PKG)/usr/share/gnome-shell/extensions/$(UUID)/schemas
	find $(PKG)/usr -name '__pycache__' -prune -exec rm -rf {} +
	sed 's/@VERSION@/$(VERSION)/' debian/control.in > $(PKG)/DEBIAN/control
	install -m755 debian/postinst debian/prerm debian/postrm $(PKG)/DEBIAN/
	chmod -R go-w $(PKG)
	dpkg-deb --root-owner-group --build $(PKG) $(DEB)
	@echo built $(DEB)

clean:
	rm -rf build

# Shell-side checks in an isolated headless GNOME Shell (needs gnome-shell 50; ~10 s each)
.PHONY: test-shell
test-shell: schemas locale
	for t in remote_cursor fake_lock session windows prefs settings_app; do tests/headless.sh tests/shell/$$t.js || exit 1; done
	LC_ALL=cs_CZ.UTF-8 tests/headless.sh tests/shell/prefs.js # needs the Czech locale
