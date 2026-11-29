use serde::{Deserialize, Serialize};

use super::ids::DeviceId;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DeviceTrust {
    Unknown,
    PendingAcceptance,
    Trusted,
    Forgotten,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhoneRecord {
    pub id: DeviceId,
    pub name: String,
    pub trust: DeviceTrust,
    /// The phone's X25519 public key (standard base64). Trust belongs to this key.
    /// Absent in records written before the secure channel existed; those can never be trusted.
    #[serde(default)]
    pub public_key: Option<String>,
    /// The 6-digit code the user compares when the phone was not introduced by a QR code.
    #[serde(default)]
    pub sas: Option<String>,
    #[serde(default)]
    pub requested_at: Option<chrono::DateTime<chrono::Utc>>,
}

pub fn text_notification_body(phone_name: &str, copied: bool, locale: &str) -> String {
    if locale == "vi" {
        if copied {
            format!("{phone_name} vừa quăng một đoạn chữ sang. Đã copy, dán đi!")
        } else {
            format!("{phone_name} vừa quăng một đoạn chữ sang.")
        }
    } else if copied {
        format!("{phone_name} tossed some text your way. Caught & copied!")
    } else {
        format!("{phone_name} tossed some text your way.")
    }
}

pub fn notification_body(phone_name: &str, count: usize, copied: bool, locale: &str) -> String {
    if locale == "vi" {
        if count == 1 {
            if copied {
                format!("{phone_name} vừa quăng cho bạn 1 tấm ảnh. Đã chụp & copy sẵn!")
            } else {
                format!("{phone_name} vừa quăng cho bạn 1 tấm ảnh.")
            }
        } else {
            format!("{phone_name} vừa quăng cho bạn {count} tấm ảnh. Chụp gọn!")
        }
    } else if count == 1 {
        if copied {
            format!("{phone_name} just tossed an image at you. Caught & copied!")
        } else {
            format!("{phone_name} just tossed an image at you.")
        }
    } else {
        format!("{phone_name} just tossed {count} images at you.")
    }
}
