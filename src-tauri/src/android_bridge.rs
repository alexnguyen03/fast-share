//! JNI bridge so the Android capture service can send the inbox straight to a computer
//! without opening `MainActivity` first. See `android/.../NativeBridge.kt`.

use jni::objects::{JClass, JString};
use jni::sys::jstring;
use jni::JNIEnv;

use crate::adapters::phone_client;
use crate::adapters::shared_images::{peek_inbox, remove_inbox};
use crate::commands::known_destination;
use crate::domain::{BatchId, DeliveryReceipt};
use crate::runtime::{bridge_error_code, shared_host, PhoneSender};

#[no_mangle]
pub extern "system" fn Java_com_alexnguyen03_fastshare_NativeBridge_sendInbox(
    mut env: JNIEnv,
    _class: JClass,
    data_dir: JString,
    pc_id: JString,
) -> jstring {
    let data_dir: String = env
        .get_string(&data_dir)
        .map(String::from)
        .unwrap_or_default();
    let pc_id: Option<String> = if pc_id.is_null() {
        None
    } else {
        env.get_string(&pc_id).ok().map(String::from)
    };

    let json = match send_inbox(&data_dir, pc_id.as_deref()) {
        Ok(delivered) => serde_json::json!({
            "ok": true,
            "receipt": delivered.receipt,
            "pcId": delivered.pc_id,
            "pcName": delivered.pc_name,
        })
        .to_string(),
        Err(code) => serde_json::json!({ "ok": false, "code": code }).to_string(),
    };
    env.new_string(json)
        .map(|s| s.into_raw())
        .unwrap_or(std::ptr::null_mut())
}

struct Delivered {
    receipt: &'static str,
    pc_id: String,
    pc_name: String,
}

/// Resolves the sender and target, sends the inbox, and clears it on success. Any failure
/// leaves the inbox alone so the caller can keep the files for the editor.
fn send_inbox(data_dir: &str, pc_id: Option<&str>) -> Result<Delivered, &'static str> {
    let sender = match shared_host() {
        Some(shared) => {
            let host = shared.lock().map_err(|_| "internal")?;
            PhoneSender::from_host(&host)
        }
        None => {
            let dir = std::path::PathBuf::from(data_dir);
            PhoneSender::load(&dir).map_err(|_| "internal")?
        }
    };
    let inbox = sender.data_dir.join("incoming");

    let target = match pc_id {
        Some(id) => sender
            .known_pcs
            .iter()
            .find(|pc| pc.pc_id.as_str() == id)
            .and_then(known_destination),
        None => sender.default_target(),
    }
    .ok_or("no-host")?;

    let images = peek_inbox(&inbox).map_err(|_| "internal")?;
    if images.is_empty() {
        return Err("no-inbox");
    }

    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|_| "internal")?;
    let batch_id = BatchId::generate();
    let outcome = runtime.block_on(phone_client::send_batch(
        &target,
        &sender.keys,
        &sender.name,
        &batch_id,
        &images,
    ));

    match outcome {
        Ok(receipt) => {
            remove_inbox(&inbox);
            Ok(Delivered {
                receipt: receipt_code(receipt),
                pc_id: target.pc_id.clone(),
                pc_name: target.name.clone(),
            })
        }
        Err(error) => Err(bridge_error_code(&error)),
    }
}

fn receipt_code(receipt: DeliveryReceipt) -> &'static str {
    match receipt {
        DeliveryReceipt::Copied => "copied",
        DeliveryReceipt::Stored => "stored",
        DeliveryReceipt::Received => "received",
    }
}
