// SPDX-License-Identifier: GPL-2.0-or-later
export class FakeSettings {
    constructor(values) {
        this.values = {...values};
    }

    get(key) {
        if (!(key in this.values))
            throw new Error(`unknown key ${key}`);
        return this.values[key];
    }

    set(key, value) {
        if (!(key in this.values))
            throw new Error(`unknown key ${key}`);
        this.values[key] = value;
    }
}
