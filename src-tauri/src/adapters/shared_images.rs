use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use crate::domain::HostError;

/// Guards the inbox directory so the webview's [`take_inbox`] and a native background send
/// (which must peek the images, try to deliver them, and only then remove them) never run at
/// the same time and race over the same manifest and files.
pub static INBOX_LOCK: Mutex<()> = Mutex::new(());

pub fn take_inbox(inbox: &Path) -> Result<Vec<Vec<u8>>, HostError> {
    let _guard = INBOX_LOCK.lock().unwrap_or_else(|poison| poison.into_inner());
    let images = peek_inbox_locked(inbox)?;
    remove_inbox_locked(inbox);
    Ok(images)
}

/// Reads the inbox's images without removing them, so a failed send leaves them for the user
/// to open in the editor instead. Call [`remove_inbox`] once delivery actually succeeds.
///
/// Only the Android JNI bridge calls this directly today; everything else goes through
/// [`take_inbox`].
#[cfg(target_os = "android")]
pub fn peek_inbox(inbox: &Path) -> Result<Vec<Vec<u8>>, HostError> {
    let _guard = INBOX_LOCK.lock().unwrap_or_else(|poison| poison.into_inner());
    peek_inbox_locked(inbox)
}

#[cfg(target_os = "android")]
pub fn remove_inbox(inbox: &Path) {
    let _guard = INBOX_LOCK.lock().unwrap_or_else(|poison| poison.into_inner());
    remove_inbox_locked(inbox);
}

fn peek_inbox_locked(inbox: &Path) -> Result<Vec<Vec<u8>>, HostError> {
    let manifest_path = inbox.join("manifest.json");
    if !manifest_path.exists() {
        return Ok(Vec::new());
    }
    let text = fs::read_to_string(&manifest_path)
        .map_err(|error| HostError::Storage(error.to_string()))?;
    let Ok(manifest) = serde_json::from_str::<Manifest>(&text) else {
        return Ok(Vec::new());
    };
    let mut images = Vec::new();
    for name in manifest.images {
        let Ok(path) = inbox_file(inbox, &name) else {
            continue;
        };
        let Ok(bytes) = fs::read(&path) else {
            continue;
        };
        images.push(bytes);
    }
    Ok(images)
}

fn remove_inbox_locked(inbox: &Path) {
    let manifest_path = inbox.join("manifest.json");
    if let Ok(text) = fs::read_to_string(&manifest_path) {
        if let Ok(manifest) = serde_json::from_str::<Manifest>(&text) {
            for name in manifest.images {
                if let Ok(path) = inbox_file(inbox, &name) {
                    let _ = fs::remove_file(path);
                }
            }
        }
    }
    let _ = fs::remove_file(manifest_path);
}

#[cfg(target_os = "ios")]
pub fn ios_app_group(group: &str) -> Option<PathBuf> {
    use objc2::MainThreadMarker;
    use objc2_foundation::{NSFileManager, NSString};

    let _ = MainThreadMarker::new();
    let manager = NSFileManager::defaultManager();
    let identifier = NSString::from_str(group);
    let url = manager.containerURLForSecurityApplicationGroupIdentifier(&identifier)?;
    let path = url.path()?.to_string();
    Some(PathBuf::from(path))
}

#[cfg(not(target_os = "ios"))]
pub fn ios_app_group(_group: &str) -> Option<PathBuf> {
    None
}

#[derive(serde::Deserialize)]
struct Manifest {
    images: Vec<String>,
}

fn inbox_file(inbox: &Path, name: &str) -> Result<PathBuf, HostError> {
    if name.is_empty()
        || name.contains(['/', '\\'])
        || name.contains("..")
        || !name.rsplit_once('.').is_some_and(|(_, ext)| {
            matches!(
                ext.to_ascii_lowercase().as_str(),
                "png" | "jpg" | "jpeg" | "gif" | "webp"
            )
        })
    {
        return Err(HostError::Storage("rejected shared image name".into()));
    }
    let path = inbox.join(name);
    let inbox_root = inbox
        .canonicalize()
        .map_err(|error| HostError::Storage(error.to_string()))?;
    let file = path
        .canonicalize()
        .map_err(|error| HostError::Storage(error.to_string()))?;
    if !file.starts_with(&inbox_root) {
        return Err(HostError::Storage("rejected shared image path".into()));
    }
    Ok(file)
}

#[cfg(test)]
mod tests {
    use super::{inbox_file, take_inbox};

    #[test]
    fn shared_names_cannot_escape_the_inbox_and_valid_files_survive() {
        let dir = std::env::temp_dir().join(format!("fast-share-inbox-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let outside = dir.parent().unwrap().join("outside-secret.png");
        std::fs::write(&outside, b"secret").unwrap();
        std::fs::write(dir.join("shared-0.jpg"), b"valid-jpeg").unwrap();
        std::fs::write(
            dir.join("manifest.json"),
            r#"{"images":["../outside-secret.png","shared-1.heic","shared-0.jpg"]}"#,
        )
        .unwrap();
        assert!(inbox_file(&dir, "../outside-secret.png").is_err());
        assert!(inbox_file(&dir, "shared-1.heic").is_err());
        let images = take_inbox(&dir).unwrap();
        assert_eq!(images, vec![b"valid-jpeg".to_vec()]);
        assert!(outside.exists());
        assert!(!dir.join("manifest.json").exists());
        let _ = std::fs::remove_file(outside);
        let _ = std::fs::remove_dir_all(dir);
    }
}
