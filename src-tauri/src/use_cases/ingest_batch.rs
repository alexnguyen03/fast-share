use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;

use chrono::{DateTime, Utc};

use crate::domain::{
    notification_body, validate_image_with_options, BatchId, DeliveryReceipt, DeviceId, DeviceTrust,
    HostError, PhoneRecord, ValidImage, MAX_BATCH_IMAGES,
};
use crate::ports::{Clipboard, HistoryBatch, ImageRecord, Notifier, Store};

const MAX_DECODE_WORKERS: usize = 4;

pub(super) fn trusted_phone(
    store: &impl Store,
    device_id: &DeviceId,
) -> Result<PhoneRecord, HostError> {
    let phone = store.get_phone(device_id)?.ok_or(HostError::UnknownPhone)?;
    if phone.trust != DeviceTrust::Trusted || phone.public_key.is_none() {
        return Err(HostError::NotTrusted);
    }
    Ok(phone)
}

pub(super) fn is_stored(
    store: &impl Store,
    device_id: &DeviceId,
    batch_id: &BatchId,
) -> Result<bool, HostError> {
    Ok(store
        .list_batches()?
        .iter()
        .any(|batch| &batch.phone_id == device_id && &batch.id == batch_id))
}

pub fn authorize_batch(
    store: &impl Store,
    device_id: &DeviceId,
    batch_id: &BatchId,
    image_count: usize,
) -> Result<bool, HostError> {
    trusted_phone(store, device_id)?;
    if image_count == 0 || image_count > MAX_BATCH_IMAGES {
        return Err(HostError::ImageUndecodable);
    }
    is_stored(store, device_id, batch_id)
}

pub fn decode_batch_images(images: &[Vec<u8>]) -> Result<Vec<ValidImage>, HostError> {
    if images.is_empty() || images.len() > MAX_BATCH_IMAGES {
        return Err(HostError::ImageUndecodable);
    }
    if images.len() == 1 {
        return Ok(vec![validate_image_with_options(&images[0], true)?]);
    }
    let worker_count = images.len().min(MAX_DECODE_WORKERS);
    let next_index = AtomicUsize::new(0);
    let slots: Vec<Mutex<Option<Result<ValidImage, HostError>>>> =
        (0..images.len()).map(|_| Mutex::new(None)).collect();

    std::thread::scope(|scope| {
        for _ in 0..worker_count {
            scope.spawn(|| loop {
                let idx = next_index.fetch_add(1, Ordering::Relaxed);
                if idx >= images.len() {
                    break;
                }
                // Multi-image batches are never copied to the clipboard, so drop raw RGBA early.
                let res = validate_image_with_options(&images[idx], false);
                if let Ok(mut slot) = slots[idx].lock() {
                    *slot = Some(res);
                }
            });
        }
    });

    let mut validated = Vec::with_capacity(images.len());
    for slot in slots {
        let outcome = slot
            .into_inner()
            .map_err(|_| HostError::ImageUndecodable)?
            .ok_or(HostError::ImageUndecodable)?;
        validated.push(outcome?);
    }
    Ok(validated)
}

#[cfg(test)]
fn commit_validated_batch(
    store: &mut impl Store,
    clipboard: &impl Clipboard,
    notifier: &impl Notifier,
    device_id: &DeviceId,
    batch_id: BatchId,
    images: &[ValidImage],
    now: DateTime<Utc>,
) -> Result<DeliveryReceipt, HostError> {
    use crate::domain::ImageId;
    let mut records = Vec::with_capacity(images.len());
    for image in images {
        let image_id = ImageId::generate();
        let file_name = format!("image-{}.png", image_id.as_str());
        records.push((
            ImageRecord {
                id: image_id,
                file_name,
                pinned: false,
            },
            image,
        ));
    }
    if authorize_batch(store, device_id, &batch_id, images.len())? {
        return Ok(DeliveryReceipt::Received);
    }
    for (record, image) in &records {
        store.put_image(&record.file_name, &image.png)?;
    }
    let image_records: Vec<ImageRecord> = records.into_iter().map(|(r, _)| r).collect();
    finish_committed_batch(
        store,
        clipboard,
        notifier,
        CommittedBatch {
            device_id,
            batch_id,
            records: image_records,
            first_image: images.first(),
            now,
        },
    )
}

pub struct CommittedBatch<'a> {
    pub device_id: &'a DeviceId,
    pub batch_id: BatchId,
    pub records: Vec<ImageRecord>,
    pub first_image: Option<&'a ValidImage>,
    pub now: DateTime<Utc>,
}

pub fn finish_committed_batch(
    store: &mut impl Store,
    clipboard: &impl Clipboard,
    notifier: &impl Notifier,
    batch: CommittedBatch<'_>,
) -> Result<DeliveryReceipt, HostError> {
    let CommittedBatch {
        device_id,
        batch_id,
        records,
        first_image,
        now,
    } = batch;
    let phone = store.get_phone(device_id)?.ok_or(HostError::UnknownPhone)?;
    let count = records.len();
    // Stored before touching the clipboard: a locked or headless clipboard must never lose an
    // incoming image or leave an unindexed PNG file behind on disk.
    store.insert_batch(HistoryBatch {
        id: batch_id.clone(),
        phone_id: device_id.clone(),
        phone_name: phone.name.clone(),
        received_at: now,
        images: records,
        texts: Vec::new(),
    })?;

    let settings = store.load_settings().unwrap_or_default();
    let auto_copy = settings.auto_copy_to_clipboard;
    let locale = settings.locale;
    let copied = if count == 1 && auto_copy {
        if let Some(first) = first_image {
            match &first.rgba {
                Some(rgba) => clipboard
                    .write_rgba(first.width, first.height, rgba, &first.png)
                    .is_ok(),
                None => clipboard.write_png(&first.png).is_ok(),
            }
        } else {
            false
        }
    } else {
        false
    };

    let _ = notifier.notify(
        &batch_id,
        "TossIt",
        &notification_body(&phone.name, count, copied, &locale),
    );
    Ok(if copied {
        DeliveryReceipt::Copied
    } else {
        DeliveryReceipt::Stored
    })
}

#[cfg(test)]
pub fn ingest_batch(
    store: &mut impl Store,
    clipboard: &impl Clipboard,
    notifier: &impl Notifier,
    device_id: &DeviceId,
    batch_id: BatchId,
    images: &[Vec<u8>],
    now: DateTime<Utc>,
) -> Result<DeliveryReceipt, HostError> {
    if authorize_batch(store, device_id, &batch_id, images.len())? {
        return Ok(DeliveryReceipt::Received);
    }
    let validated = decode_batch_images(images)?;
    commit_validated_batch(
        store, clipboard, notifier, device_id, batch_id, &validated, now,
    )
}
