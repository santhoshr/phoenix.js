//! `KeyService` — single keybinding registry & dispatcher shared between
//! `river_xkb_bindings_v1` and exclusive-focus `ModalSurface` `wl_keyboard` events.

use crate::host::keysyms::{parse_modifiers_csv, parse_phoenix_key};
use std::collections::BTreeMap;

#[derive(Debug, Clone)]
pub struct KeyBindingSpec {
    pub id: u32,
    pub key_name: String,
    pub keysym: u32,
    pub modifiers: u32,
    pub enabled: bool,
    pub needs_sync: bool,
}

#[derive(Debug, Default)]
pub struct KeyService {
    next_id: u32,
    bindings: BTreeMap<u32, KeyBindingSpec>,
    /// Removed binding IDs whose River objects should be destroyed on the next manage pass.
    removed_ids: Vec<u32>,
    /// Deduplication guard for `(binding_id, serial)` across xkb + modal keyboard paths.
    last_dispatched: Option<(u32, u32)>,
}

impl KeyService {
    pub fn new() -> Self {
        Self {
            next_id: 1,
            ..Self::default()
        }
    }

    /// Register a new Phoenix keybinding. Returns `0` (invalid) if the key name or
    /// modifier list is unrecognized (matches Phoenix: never throws, `enable()` returns false).
    pub fn register(&mut self, key_name: &str, mods_csv: &str) -> u32 {
        let Some(keysym) = parse_phoenix_key(key_name) else {
            return 0;
        };
        let Ok(modifiers) = parse_modifiers_csv(mods_csv) else {
            return 0;
        };
        let id = self.next_id;
        self.next_id += 1;
        self.bindings.insert(
            id,
            KeyBindingSpec {
                id,
                key_name: key_name.to_string(),
                keysym,
                modifiers,
                enabled: true,
                needs_sync: true,
            },
        );
        id
    }

    pub fn enable(&mut self, id: u32) -> bool {
        let Some(b) = self.bindings.get_mut(&id) else {
            return false;
        };
        if !b.enabled {
            b.enabled = true;
            b.needs_sync = true;
        }
        true
    }

    pub fn disable(&mut self, id: u32) -> bool {
        let Some(b) = self.bindings.get_mut(&id) else {
            return false;
        };
        if b.enabled {
            b.enabled = false;
            b.needs_sync = true;
        }
        true
    }

    pub fn is_enabled(&self, id: u32) -> bool {
        self.bindings.get(&id).map(|b| b.enabled).unwrap_or(false)
    }

    pub fn unregister(&mut self, id: u32) {
        if self.bindings.remove(&id).is_some() {
            self.removed_ids.push(id);
        }
    }

    pub fn clear_all(&mut self) {
        for id in self.bindings.keys().copied() {
            self.removed_ids.push(id);
        }
        self.bindings.clear();
        self.last_dispatched = None;
    }

    pub fn bindings(&self) -> &BTreeMap<u32, KeyBindingSpec> {
        &self.bindings
    }

    pub fn bindings_mut(&mut self) -> &mut BTreeMap<u32, KeyBindingSpec> {
        &mut self.bindings
    }

    pub fn take_removed(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.removed_ids)
    }

    /// Match a `(keysym, modifiers)` pair from an input modal's `wl_keyboard` handler
    /// against currently enabled bindings. Returns the matching binding ID if not already
    /// dispatched for `serial`.
    pub fn match_modal_key(&mut self, keysym: u32, modifiers: u32, serial: u32) -> Option<u32> {
        let matched = self
            .bindings
            .values()
            .find(|b| b.enabled && b.keysym == keysym && b.modifiers == modifiers)
            .map(|b| b.id)?;
        if self.should_dispatch(matched, serial) {
            Some(matched)
        } else {
            None
        }
    }

    /// Deduplicate a dispatch for `(binding_id, serial)` across xkb & modal sources.
    pub fn should_dispatch(&mut self, binding_id: u32, serial: u32) -> bool {
        if !self.is_enabled(binding_id) {
            return false;
        }
        if serial != 0 && self.last_dispatched == Some((binding_id, serial)) {
            return false;
        }
        if serial != 0 {
            self.last_dispatched = Some((binding_id, serial));
        }
        true
    }
}
