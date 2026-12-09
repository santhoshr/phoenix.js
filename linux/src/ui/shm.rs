//! Anonymous shared-memory file helper for `wl_shm` buffers.

use std::fs::{File, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};

static SHM_COUNTER: AtomicU64 = AtomicU64::new(1);

/// Create an unlinked anonymous shared-memory file containing `bytes`.
/// Safe to pass via `file.as_fd()` to `wl_shm::create_pool`.
pub fn create_shm_file_with_bytes(bytes: &[u8]) -> std::io::Result<File> {
    let base = std::env::var("XDG_RUNTIME_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("/dev/shm"));
    let pid = std::process::id();
    let seq = SHM_COUNTER.fetch_add(1, Ordering::Relaxed);
    let path = base.join(format!("phoenix-river-shm-{pid}-{seq}"));

    let mut file = OpenOptions::new()
        .read(true)
        .write(true)
        .create_new(true)
        .open(&path)?;
    // Unlink immediately so the file is cleaned up automatically when the FD closes.
    let _ = std::fs::remove_file(&path);
    file.write_all(bytes)?;
    file.flush()?;
    Ok(file)
}
