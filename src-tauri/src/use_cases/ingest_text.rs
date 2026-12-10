use chrono::{DateTime, Utc};

use super::ingest_batch::{is_stored, trusted_phone};
use crate::domain::{
    text_notification_body, validate_text, BatchId, DeliveryReceipt, DeviceId, HostError, TextId,
};
use crate::ports::{Clipboard, HistoryBatch, Notifier, Store, TextRecord};

/// Stores one text from a trusted phone. A repeated `batch_id` is a no-op, like images.
pub fn ingest_text(
    store: &mut impl Store,
    clipboard: &impl Clipboard,
    notifier: &impl Notifier,
    device_id: &DeviceId,
    batch_id: BatchId,
    text: &str,
    now: DateTime<Utc>,
) -> Result<DeliveryReceipt, HostError> {
    let phone = trusted_phone(store, device_id)?;
    validate_text(text)?;
    if is_stored(store, device_id, &batch_id)? {
        return Ok(DeliveryReceipt::Received);
    }
    store.insert_batch(HistoryBatch {
        id: batch_id.clone(),
        phone_id: device_id.clone(),
        phone_name: phone.name.clone(),
        received_at: now,
        images: Vec::new(),
        texts: vec![TextRecord {
            id: TextId::generate(),
            text: text.to_string(),
            pinned: false,
            sensitive: None,
        }],
    })?;
    // Inserted first: a clipboard failure must never lose the text.
    let settings = store.load_settings().unwrap_or_default();
    let auto_copy = settings.auto_copy_to_clipboard;
    let locale = settings.locale;
    let copied = auto_copy && clipboard.write_text(text).is_ok();
    let _ = notifier.notify(
        &batch_id,
        "TossIt",
        &text_notification_body(&phone.name, copied, &locale),
    );
    Ok(if copied {
        DeliveryReceipt::Copied
    } else {
        DeliveryReceipt::Stored
    })
}
