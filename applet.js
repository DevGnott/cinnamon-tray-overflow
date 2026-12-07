// tray-overflow@andre — Windows-style tray overflow for Cinnamon 6.x
// Shows a "^" icon; clicking opens a popup with the overflowed items as a grid
// (5 per row) plus a "Symbole verwalten" submenu with switches per item.

const Applet = imports.ui.applet;
const PopupMenu = imports.ui.popupMenu;
const Settings = imports.ui.settings;
const AppletManager = imports.ui.appletManager;
const Mainloop = imports.mainloop;
const St = imports.gi.St;
const Clutter = imports.gi.Clutter;

const COLUMNS = 5;
const XAPP_UUID = "xapp-status@cinnamon.org";
const SKIP_APPLET_UUIDS = ["xapp-status@cinnamon.org", "systray@cinnamon.org"];

class TrayOverflowApplet extends Applet.IconApplet {
    constructor(metadata, orientation, panelHeight, instanceId) {
        super(orientation, panelHeight, instanceId);
        this._dir = metadata.path;
        this._setArrow(orientation);
        this.set_applet_tooltip("Ausgeblendete Symbole");
        this.settings = new Settings.AppletSettings(this, metadata.uuid, instanceId);
        this.settings.bind("hidden-items", "hiddenItems", () => this._scheduleRefresh());

        this.menuManager = new PopupMenu.PopupMenuManager(this);
        this.menu = new Applet.AppletPopupMenu(this, orientation);
        this.menuManager.addMenu(this.menu);

        // Overflow grid: St.Widget with a Clutter.GridLayout.
        this.layout = new Clutter.GridLayout({ column_spacing: 2, row_spacing: 2 });
        this.grid = new St.Widget({ layout_manager: this.layout });
        // Close the overflow right after a click on one of its items, so the item's own
        // menu (Cinnamon popup or the app's GTK menu) gets the pointer grab.
        this.grid.connect("captured-event", (actor, event) => {
            if (event.type() === Clutter.EventType.BUTTON_PRESS)
                Mainloop.idle_add(() => { this.menu.close(); return false; });
            return Clutter.EVENT_PROPAGATE;
        });
        this.emptyLabel = new St.Label({ text: "Keine ausgeblendeten Symbole" });
        this.grid.add_child(this.emptyLabel);
        const gridItem = new PopupMenu.PopupBaseMenuItem({ reactive: false });
        gridItem.addActor(this.grid);
        this.menu.addMenuItem(gridItem);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        // Submenu for managing items.
        this._manage = new PopupMenu.PopupSubMenuMenuItem("Symbole verwalten");
        this.menu.addMenuItem(this._manage);

        this.moved = new Map(); // id -> {actor, parent, sibling, kind}
        this.xapp = null;
        this.mc = null;
        this._idlePending = false;
        this._appletAdded = false;
        this._signals = []; // [object, id]
    }

    on_applet_added_to_panel() {
        if (this._appletAdded) return;
        this._appletAdded = true;
        try {
            // xapp-status may load after us: _refresh attaches to it once it shows up here
            const box = this.panel._rightBox;
            this._signals.push([box, box.connect("actor-added", () => this._scheduleRefresh())]);
            this._refresh();
        } catch (e) {
            global.logError("tray-overflow: " + e);
        }
    }

    // arrow points to where the overflow opens
    _setArrow(orientation) {
        const dirs = { [St.Side.BOTTOM]: "up", [St.Side.TOP]: "down",
                       [St.Side.LEFT]: "end", [St.Side.RIGHT]: "start" };
        this.set_applet_icon_symbolic_path(this._dir + "/chevron-" + (dirs[orientation] || "up") + "-symbolic.svg");
    }

    on_orientation_changed(orientation) {
        this._setArrow(orientation);
    }

    on_applet_clicked(event) {
        this.menu.toggle();
    }

    on_applet_removed_from_panel() {
        try {
            for (const id of this.moved.keys()) {
                this._moveToPanel(this.moved.get(id));
            }
            this.moved.clear();
            this._detachXapp();
            for (const [obj, id] of this._signals) obj.disconnect(id);
            this._signals = [];
            this.menu.destroy();
        } catch (e) {
            global.logError("tray-overflow: " + e);
        }
        this.settings.finalize();
    }

    // Idempotent: (re)attach to the current xapp-status instance, if any.
    _attachXapp() {
        const instances = AppletManager.getRunningInstancesForUuid(XAPP_UUID);
        const xapp = instances && instances.length ? instances[0] : null;
        if (xapp === this.xapp) return;
        this._detachXapp();
        if (!xapp || !xapp.manager_container) return;
        this.xapp = xapp;
        const mc = this.mc = xapp.manager_container;
        this._mcSignal = mc.connect("actor-added", () => this._scheduleRefresh());
        const proto = Object.getPrototypeOf(mc);
        mc.set_child_at_index = function (a, i) {
            if (a.get_parent() === mc) proto.set_child_at_index.call(mc, a, i);
        };
        mc.remove_child = function (a) {
            const p = a.get_parent(); // icon may sit in our grid instead
            if (p) Object.getPrototypeOf(p).remove_child.call(p, a);
        };
    }

    _detachXapp() {
        if (this.mc) {
            this.mc.disconnect(this._mcSignal);
            delete this.mc.set_child_at_index;
            delete this.mc.remove_child;
        }
        this.mc = null;
        this.xapp = null;
    }

    _scheduleRefresh() {
        if (this._idlePending) return;
        this._idlePending = true;
        Mainloop.idle_add(() => {
            this._idlePending = false;
            this._refresh();
            return false;
        });
    }

    _collectAppletItems() {
        const items = [];
        const children = this.panel._rightBox.get_children().concat(this.grid.get_children());
        for (const c of children) {
            const a = c._applet;
            if (!a || a === this || SKIP_APPLET_UUIDS.indexOf(a._uuid) >= 0) continue;
            items.push({
                id: "applet:" + a._uuid + ":" + a.instance_id,
                label: a._meta.name,
                actor: c,
                kind: "applet"
            });
        }
        return items;
    }

    _collectIconItems() {
        const items = [];
        if (!this.xapp || !this.xapp.statusIcons) return items;
        for (const key in this.xapp.statusIcons) {
            const icon = this.xapp.statusIcons[key];
            const actor = icon && icon.actor;
            if (!actor) continue;
            const proxy = icon.proxy;
            const name = proxy && proxy.name ? proxy.name : "";
            const tooltip = proxy && proxy.tooltip_text ? proxy.tooltip_text : "";
            const firstLine = tooltip ? tooltip.split("\n")[0] : "";
            const idName = name.startsWith(":") ? (firstLine || name) : name;
            items.push({
                id: "icon:" + idName,
                label: firstLine || name,
                actor: actor,
                visible: actor.visible,
                kind: "icon"
            });
        }
        return items;
    }

    _moveIntoGrid(item) {
        const actor = item.actor;
        const inMap = this.moved.has(item.id);
        if (inMap && actor.get_parent() === this.grid) return;
        const parent = actor.get_parent();
        let sibling = null;
        if (parent) {
            const children = parent.get_children();
            const idx = children.indexOf(actor);
            if (idx >= 0 && idx + 1 < children.length) sibling = children[idx + 1];
            parent.remove_child(actor);
        }
        this.grid.add_child(actor);
        this.moved.set(item.id, { id: item.id, actor: actor, parent: parent, sibling: sibling, kind: item.kind });
        if (!inMap) {
            // app quit / applet removed while overflowed
            actor.connect("destroy", () => this._onIconDestroyed(item.id, actor));
        }
    }

    _moveToPanel(item) {
        const entry = this.moved.get(item.id);
        if (!entry) return;
        const actor = item.actor || entry.actor;
        const cur = actor.get_parent();
        if (cur && cur !== entry.parent) cur.remove_child(actor);
        const parent = entry.parent;
        const sibling = entry.sibling;
        if (parent && sibling && parent.get_children().indexOf(sibling) >= 0) {
            parent.insert_child_below(actor, sibling);
        } else if (parent && actor.get_parent() !== parent) {
            parent.add_child(actor);
        }
        this.moved.delete(item.id);
    }

    _onIconDestroyed(id, actor) {
        const entry = this.moved.get(id);
        if (!entry || entry.actor !== actor) return;
        this.moved.delete(id);
        if (this.grid.get_children().indexOf(actor) >= 0) {
            this.grid.remove_child(actor);
        }
        this._relayoutGrid();
        this._rebuildSwitchSubmenu();
    }

    _relayoutGrid() {
        this.grid.remove_all_children(); // refs are kept in this.moved / this.emptyLabel
        if (this.moved.size === 0) {
            this.layout.attach(this.emptyLabel, 0, 0, 1, 1);
            return;
        }
        let n = 0;
        for (const entry of this.moved.values()) {
            this.layout.attach(entry.actor, n % COLUMNS, Math.floor(n / COLUMNS), 1, 1);
            n++;
        }
    }

    _rebuildSwitchSubmenu() {
        const menu = this._manage.menu;
        menu.removeAll();
        const items = this._collectAppletItems().concat(
            this._collectIconItems().filter((it) => it.visible)
        );
        for (const item of items) {
            const on = (this.hiddenItems || []).indexOf(item.id) >= 0;
            const sw = new PopupMenu.PopupSwitchMenuItem(item.label, on);
            sw.id = item.id;
            sw.connect("toggled", (s, state) => {
                const list = (this.hiddenItems || []).slice();
                const idx = list.indexOf(s.id);
                if (state) {
                    if (idx < 0) list.push(s.id);
                } else if (idx >= 0) {
                    list.splice(idx, 1);
                }
                this.hiddenItems = list;
                this._scheduleRefresh(); // not inline: _refresh destroys this very switch
            });
            menu.addMenuItem(sw);
        }
    }

    _refresh() {
        try {
            this._attachXapp();
            const hidden = new Set(this.hiddenItems || []);
            const appletItems = this._collectAppletItems();
            const iconItems = this._collectIconItems();
            for (const it of appletItems) {
                if (hidden.has(it.id)) this._moveIntoGrid(it);
                else this._moveToPanel(it);
            }
            for (const it of iconItems) {
                if (hidden.has(it.id)) this._moveIntoGrid(it);
                else this._moveToPanel(it);
            }
            this._relayoutGrid();
            this._rebuildSwitchSubmenu();
        } catch (e) {
            global.logError("tray-overflow: " + e);
        }
    }
}

function main(metadata, orientation, panelHeight, instanceId) {
    return new TrayOverflowApplet(metadata, orientation, panelHeight, instanceId);
}
