// SPDX-License-Identifier: GPL-2.0-or-later
// Preferences opened from the Extensions app. The application menu uses app/desk-curtain-settings.
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {buildPreferences} from './lib/prefsWindow.js';

export default class DeskCurtainPrefs extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        buildPreferences(window, {
            settings: this.getSettings(), uuid: this.uuid, _: this.gettext.bind(this),
        });
    }
}
