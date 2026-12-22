// SPDX-License-Identifier: GPL-2.0-or-later
// Small async D-Bus helpers (never call the Shell's own services synchronously: it deadlocks).
import Gio from 'gi://Gio';
import GioUnix from 'gi://GioUnix';

Gio._promisify(Gio.DBusConnection.prototype, 'call');
Gio._promisify(Gio.DBusConnection.prototype, 'call_with_unix_fd_list');

export function call(bus, dest, path, iface, method, params = null, replyType = null) {
    return bus.call(dest, path, iface, method, params, replyType, Gio.DBusCallFlags.NONE, -1, null);
}

// Calls a method returning one fd; resolves to a GioUnix.InputStream owning that fd.
export async function callForFd(bus, dest, path, iface, method, params, replyType) {
    const [, fdList] = await bus.call_with_unix_fd_list(dest, path, iface, method, params, replyType,
        Gio.DBusCallFlags.NONE, -1, null, null);
    const [fd] = fdList.steal_fds();
    return new GioUnix.InputStream({fd, close_fd: true});
}
