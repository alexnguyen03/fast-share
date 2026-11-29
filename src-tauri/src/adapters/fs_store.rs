use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

use crate::domain::{DeviceId, HostError, ImageId, PhoneRecord, Settings};
use crate::ports::{HistoryBatch, Store};

pub struct FsStore {
    root: PathBuf,
    settings: Settings,
    phones: Vec<PhoneRecord>,
    batches: Vec<HistoryBatch>,
}

impl FsStore {
    pub fn open(root: impl Into<PathBuf>) -> Result<Self, HostError> {
        Self::open_at(root, chrono::Utc::now())
    }

    pub fn open_at(
        root: impl Into<PathBuf>,
        now: chrono::DateTime<chrono::Utc>,
    ) -> Result<Self, HostError> {
        let root = root.into();
        fs::create_dir_all(root.join("images"))
            .map_err(|error| HostError::Storage(error.to_string()))?;
        fs::create_dir_all(root.join("thumbs"))
            .map_err(|error| HostError::Storage(error.to_string()))?;
        let settings = load_settings_from_disk(&root.join("settings.json"))?;
        let phones = read_json_or_empty(&root.join("phones.json"))?;
        let batches = read_json_or_empty(&root.join("history.json"))?;
        let mut store = Self {
            root,
            settings: settings.clone(),
            phones,
            batches,
        };
        crate::use_cases::purge_expired(&mut store, now, settings.history_retention_days)?;
        store.sweep_orphan_thumbs();
        Ok(store)
    }

    pub fn thumbs_dir(&self) -> PathBuf {
        self.root.join("thumbs")
    }

    pub fn images_dir(&self) -> PathBuf {
        self.root.join("images")
    }

    /// Fast O(N) lookup over cached metadata without cloning batches or inline text payloads.
    pub fn image_file_by_id(&self, id: &ImageId) -> Option<PathBuf> {
        let file_name = self
            .batches
            .iter()
            .flat_map(|batch| batch.images.iter())
            .find(|image| &image.id == id)
            .map(|image| image.file_name.as_str())?;
        self.image_path(file_name).ok()
    }

    fn sweep_orphan_thumbs(&self) {
        let keep: HashSet<String> = self
            .batches
            .iter()
            .flat_map(|batch| {
                batch
                    .images
                    .iter()
                    .map(|img| format!("{}.jpg", img.id.as_str()))
            })
            .collect();
        let Ok(entries) = fs::read_dir(self.thumbs_dir()) else {
            return;
        };
        for entry in entries.flatten() {
            let name = entry.file_name();
            if !keep.contains(&name.to_string_lossy().into_owned()) {
                let _ = fs::remove_file(entry.path());
            }
        }
    }

    fn settings_path(&self) -> PathBuf {
        self.root.join("settings.json")
    }

    fn phones_path(&self) -> PathBuf {
        self.root.join("phones.json")
    }

    fn history_path(&self) -> PathBuf {
        self.root.join("history.json")
    }

    fn image_path(&self, file_name: &str) -> Result<PathBuf, HostError> {
        if !is_generated_name(file_name) {
            return Err(HostError::Storage("rejected image file name".into()));
        }
        Ok(self.root.join("images").join(file_name))
    }

    pub fn image_file(&self, file_name: &str) -> Result<PathBuf, HostError> {
        self.image_path(file_name)
    }
}

pub fn write_image_to_dir(images_dir: &Path, file_name: &str, png: &[u8]) -> Result<(), HostError> {
    if !is_generated_name(file_name) {
        return Err(HostError::Storage("rejected image file name".into()));
    }
    atomic_write(&images_dir.join(file_name), png)
}

fn load_settings_from_disk(path: &Path) -> Result<Settings, HostError> {
    if !path.exists() {
        return Ok(Settings::default());
    }
    let text = fs::read_to_string(path).map_err(|error| HostError::Storage(error.to_string()))?;
    let raw: serde_json::Value =
        serde_json::from_str(&text).map_err(|error| HostError::Storage(error.to_string()))?;
    let settings = crate::domain::settings_from_json(&text)?;
    let raw_days = raw
        .get("historyRetentionDays")
        .and_then(serde_json::Value::as_u64);
    if raw_days != Some(u64::from(settings.history_retention_days)) {
        if let Ok(rewritten) = serde_json::to_string_pretty(&settings) {
            let _ = atomic_write(path, rewritten.as_bytes());
        }
    }
    Ok(settings)
}

fn is_generated_name(file_name: &str) -> bool {
    if file_name.contains(['/', '\\']) || file_name.matches('.').count() != 1 {
        return false;
    }
    let Some(stem) = file_name
        .strip_prefix("image-")
        .and_then(|value| value.strip_suffix(".png"))
    else {
        return false;
    };
    ImageId::parse(stem).is_ok()
}

impl Store for FsStore {
    fn load_settings(&self) -> Result<Settings, HostError> {
        Ok(self.settings.clone())
    }

    fn save_settings(&mut self, settings: &Settings) -> Result<(), HostError> {
        write_json(&self.settings_path(), settings)?;
        self.settings = settings.clone();
        Ok(())
    }

    fn get_phone(&self, id: &DeviceId) -> Result<Option<PhoneRecord>, HostError> {
        Ok(self.phones.iter().find(|phone| &phone.id == id).cloned())
    }

    fn upsert_phone(&mut self, phone: PhoneRecord) -> Result<(), HostError> {
        let mut next = self.phones.clone();
        if let Some(existing) = next.iter_mut().find(|item| item.id == phone.id) {
            *existing = phone;
        } else {
            next.push(phone);
        }
        write_private_json(&self.phones_path(), &next)?;
        self.phones = next;
        Ok(())
    }

    fn list_phones(&self) -> Result<Vec<PhoneRecord>, HostError> {
        Ok(self.phones.clone())
    }

    fn put_image(&mut self, file_name: &str, png: &[u8]) -> Result<(), HostError> {
        let path = self.image_path(file_name)?;
        atomic_write(&path, png)
    }

    fn read_image(&self, file_name: &str) -> Result<Vec<u8>, HostError> {
        let path = self.image_path(file_name)?;
        fs::read(path).map_err(|error| HostError::Storage(error.to_string()))
    }

    fn remove_image_file(&mut self, file_name: &str) -> Result<(), HostError> {
        let path = self.image_path(file_name)?;
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        crate::adapters::evict_drag_thumbnail(&path);
        if path.exists() {
            fs::remove_file(path).map_err(|error| HostError::Storage(error.to_string()))?;
        }
        if let Some(stem) = file_name
            .strip_prefix("image-")
            .and_then(|value| value.strip_suffix(".png"))
        {
            let _ = fs::remove_file(self.thumbs_dir().join(format!("{stem}.jpg")));
        }
        Ok(())
    }

    fn insert_batch(&mut self, batch: HistoryBatch) -> Result<(), HostError> {
        let mut next = self.batches.clone();
        next.push(batch);
        write_json(&self.history_path(), &next)?;
        self.batches = next;
        Ok(())
    }

    fn list_batches(&self) -> Result<Vec<HistoryBatch>, HostError> {
        Ok(self.batches.clone())
    }

    fn save_batches(&mut self, batches: Vec<HistoryBatch>) -> Result<(), HostError> {
        write_json(&self.history_path(), &batches)?;
        self.batches = batches;
        Ok(())
    }
}

fn read_json_or_empty<T: serde::de::DeserializeOwned>(path: &Path) -> Result<Vec<T>, HostError> {
    if !path.exists() {
        return Ok(Vec::new());
    }
    let text = fs::read_to_string(path).map_err(|error| HostError::Storage(error.to_string()))?;
    serde_json::from_str(&text).map_err(|error| HostError::Storage(error.to_string()))
}

fn temp_path_for(path: &Path) -> PathBuf {
    let mut name = path
        .file_name()
        .map(|os| os.to_os_string())
        .unwrap_or_default();
    name.push(".tmp");
    path.with_file_name(name)
}

fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), HostError> {
    let tmp = temp_path_for(path);
    fs::write(&tmp, bytes).map_err(|error| HostError::Storage(error.to_string()))?;
    if let Err(error) = fs::rename(&tmp, path) {
        let _ = fs::remove_file(&tmp);
        return Err(HostError::Storage(error.to_string()));
    }
    Ok(())
}

fn write_json<T: serde::Serialize>(path: &Path, value: &T) -> Result<(), HostError> {
    let text = serde_json::to_string_pretty(value)
        .map_err(|error| HostError::Storage(error.to_string()))?;
    atomic_write(path, text.as_bytes())
}

fn write_private_json<T: serde::Serialize>(path: &Path, value: &T) -> Result<(), HostError> {
    let text = serde_json::to_string_pretty(value)
        .map_err(|error| HostError::Storage(error.to_string()))?;
    let tmp = temp_path_for(path);
    super::write_private_bytes(&tmp, text.as_bytes())?;
    if let Err(error) = fs::rename(&tmp, path) {
        let _ = fs::remove_file(&tmp);
        return Err(HostError::Storage(error.to_string()));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use chrono::TimeZone;

    use super::FsStore;
    use crate::domain::{BatchId, DeviceId, ImageId};
    use crate::ports::{HistoryBatch, ImageRecord, Store};

    #[test]
    fn client_filenames_never_become_paths() {
        let dir = std::env::temp_dir().join(format!("fast-share-{}", uuid::Uuid::new_v4()));
        let mut store = FsStore::open(&dir).unwrap();
        let error = store.put_image("../secret.png", b"nope").unwrap_err();
        assert!(matches!(error, crate::domain::HostError::Storage(_)));
        assert!(!dir.join("secret.png").exists());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn opening_store_clamps_invalid_retention_and_purges_expired_batches() {
        let dir = std::env::temp_dir().join(format!("fast-share-open-{}", uuid::Uuid::new_v4()));
        let now = chrono::Utc
            .with_ymd_and_hms(2026, 10, 10, 12, 0, 0)
            .unwrap();
        let mut store = FsStore::open_at(&dir, now).unwrap();
        let image_id = ImageId::generate();
        let file_name = format!("image-{}.png", image_id.as_str());
        store.put_image(&file_name, b"png").unwrap();
        store
            .insert_batch(HistoryBatch {
                id: BatchId::generate(),
                phone_id: DeviceId::generate(),
                phone_name: "Phone".into(),
                received_at: now - chrono::Duration::days(8),
                images: vec![ImageRecord {
                    id: image_id,
                    file_name: file_name.clone(),
                    pinned: false,
                }],
                texts: Vec::new(),
            })
            .unwrap();
        std::fs::write(
            dir.join("settings.json"),
            r#"{"historyRetentionDays":999,"pcDisplayName":"Office"}"#,
        )
        .unwrap();

        let reopened = FsStore::open_at(&dir, now).unwrap();
        let settings = reopened.load_settings().unwrap();
        assert_eq!(settings.history_retention_days, 7);
        assert!(reopened.list_batches().unwrap().is_empty());
        assert!(!dir.join("images").join(file_name).exists());
        let on_disk = std::fs::read_to_string(dir.join("settings.json")).unwrap();
        assert!(on_disk.contains("\"historyRetentionDays\": 7"));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn purging_and_reopening_remove_cached_thumbnails_for_deleted_images() {
        let dir = std::env::temp_dir().join(format!("fast-share-thumbs-{}", uuid::Uuid::new_v4()));
        let now = chrono::Utc
            .with_ymd_and_hms(2026, 10, 10, 12, 0, 0)
            .unwrap();
        let mut store = FsStore::open_at(&dir, now).unwrap();
        let image_id = ImageId::generate();
        let file_name = format!("image-{}.png", image_id.as_str());
        let thumb_path = store.thumbs_dir().join(format!("{}.jpg", image_id.as_str()));
        let stale_thumb = store.thumbs_dir().join("stale-orphan.jpg");
        store.put_image(&file_name, b"png").unwrap();
        std::fs::write(&thumb_path, b"jpg").unwrap();
        std::fs::write(&stale_thumb, b"jpg").unwrap();
        store
            .insert_batch(HistoryBatch {
                id: BatchId::generate(),
                phone_id: DeviceId::generate(),
                phone_name: "Phone".into(),
                received_at: now - chrono::Duration::days(10),
                images: vec![ImageRecord {
                    id: image_id,
                    file_name,
                    pinned: false,
                }],
                texts: Vec::new(),
            })
            .unwrap();

        let _reopened = FsStore::open_at(&dir, now).unwrap();
        assert!(!thumb_path.exists());
        assert!(!stale_thumb.exists());
        let _ = std::fs::remove_dir_all(dir);
    }
}
