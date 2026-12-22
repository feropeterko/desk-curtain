// SPDX-License-Identifier: GPL-2.0-or-later
// Static blurred wallpaper for the fake lock.
//
// A live Shell.BlurEffect over a BackgroundActor (as in GNOME's own lock screen) can lose its
// picture during a session and leave the black colour beneath it. A picture blurred once in
// memory has nothing to lose: shrink the wallpaper to a few pixels, enlarge it smoothly.
import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import St from 'gi://St';

const SMALL = 24, LARGE = 480; // widths in px; SMALL controls the amount of blur

// Part of a w x h picture visible with picture-options "zoom" on a monitor of the given aspect.
export function zoomCrop(w, h, aspect) {
    const cw = Math.min(w, Math.round(h * aspect)), ch = Math.min(h, Math.round(w / aspect));
    return {x: Math.floor((w - cw) / 2), y: Math.floor((h - ch) / 2), width: cw, height: ch};
}

export function wallpaperPath() {
    const bg = new Gio.Settings({schema_id: 'org.gnome.desktop.background'});
    if (bg.get_string('picture-options') === 'none')
        return null;
    const dark = St.Settings.get().color_scheme === St.SystemColorScheme.PREFER_DARK;
    const uri = bg.get_string(dark ? 'picture-uri-dark' : 'picture-uri');
    return uri ? Gio.File.new_for_commandline_arg(uri).get_path() : null;
}

// Clutter.Content, or null if the wallpaper is not a plain picture (then use the live one).
export function createBackdrop(path, width, height) {
    const {BILINEAR} = GdkPixbuf.InterpType;
    // load small already: cheap even for an 8K wallpaper
    const [, w, h] = GdkPixbuf.Pixbuf.get_file_info(path);
    const k = Math.max(LARGE / w, LARGE / h);
    const src = GdkPixbuf.Pixbuf.new_from_file_at_scale(path, Math.ceil(w * k), Math.ceil(h * k), false);
    const c = zoomCrop(src.width, src.height, width / height);
    const lh = Math.max(1, Math.round(LARGE * height / width));
    const sh = Math.max(1, Math.round(SMALL * height / width));
    let p = src.new_subpixbuf(c.x, c.y, c.width, c.height).scale_simple(SMALL, sh, BILINEAR);
    // enlarge in steps: a single bilinear step would show the pixel grid
    for (let s = 2; SMALL * s < LARGE; s *= 2)
        p = p.scale_simple(SMALL * s, sh * s, BILINEAR);
    p = p.scale_simple(LARGE, lh, BILINEAR);
    const content = St.ImageContent.new_with_preferred_size(width, height);
    content.set_bytes(global.stage.context.get_backend().get_cogl_context(), p.read_pixel_bytes(),
        p.has_alpha ? Cogl.PixelFormat.RGBA_8888 : Cogl.PixelFormat.RGB_888, p.width, p.height, p.rowstride);
    return content;
}

export function backdropActor(content, brightness) {
    const actor = new Clutter.Actor({content, x_expand: true, y_expand: true, reactive: false,
        content_gravity: Clutter.ContentGravity.RESIZE_FILL});
    actor.set_content_scaling_filters(Clutter.ScalingFilter.LINEAR, Clutter.ScalingFilter.LINEAR);
    const box = new St.Widget({layout_manager: new Clutter.BinLayout(), x_expand: true, y_expand: true, reactive: false});
    box.add_child(actor);
    box.add_child(new St.Widget({style: `background-color: rgba(0,0,0,${1 - brightness});`,
        x_expand: true, y_expand: true, reactive: false}));
    return box;
}
