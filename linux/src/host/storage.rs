//! JSON key-value persistence backing `Storage.get/set/remove`.
//! Stored at `$XDG_CONFIG_HOME/phoenix-river/storage.json` (fallback
//! `~/.config/phoenix-river/storage.json`) using atomic `.tmp` write-and-rename.

use serde_json::Value;
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug)]
pub struct StorageService {
    path: PathBuf,
    data: BTreeMap<String, Value>,
}

impl StorageService {
    pub fn default_path() -> PathBuf {
        if let Ok(xdg) = std::env::var("XDG_CONFIG_HOME")
            && !xdg.trim().is_empty()
        {
            return PathBuf::from(xdg)
                .join("phoenix-river")
                .join("storage.json");
        }
        if let Ok(home) = std::env::var("HOME")
            && !home.trim().is_empty()
        {
            return PathBuf::from(home)
                .join(".config")
                .join("phoenix-river")
                .join("storage.json");
        }
        PathBuf::from("storage.json")
    }

    pub fn open(path: PathBuf) -> Self {
        let data = match fs::read_to_string(&path) {
            Ok(raw) => serde_json::from_str::<BTreeMap<String, Value>>(&raw).unwrap_or_default(),
            Err(_) => BTreeMap::new(),
        };
        Self { path, data }
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn get_json(&self, key: &str) -> Option<String> {
        self.data
            .get(key)
            .and_then(|v| serde_json::to_string(v).ok())
    }

    pub fn set_json(&mut self, key: &str, json_raw: &str) -> Result<(), String> {
        let value: Value =
            serde_json::from_str(json_raw).map_err(|e| format!("invalid json: {e}"))?;
        self.data.insert(key.to_string(), value);
        self.flush()
    }

    pub fn remove(&mut self, key: &str) -> Result<(), String> {
        if self.data.remove(key).is_some() {
            self.flush()?;
        }
        Ok(())
    }

    fn flush(&self) -> Result<(), String> {
        if let Some(parent) = self.path.parent()
            && !parent.as_os_str().is_empty()
        {
            fs::create_dir_all(parent).map_err(|e| format!("create_dir_all failed: {e}"))?;
        }
        let tmp_path = self.path.with_extension("json.tmp");
        let serialized =
            serde_json::to_string_pretty(&self.data).map_err(|e| format!("serialize failed: {e}"))?;
        fs::write(&tmp_path, serialized).map_err(|e| format!("write tmp failed: {e}"))?;
        fs::rename(&tmp_path, &self.path).map_err(|e| format!("rename tmp failed: {e}"))?;
        Ok(())
    }
}
