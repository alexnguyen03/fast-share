use serde::{Deserialize, Serialize};

use super::relay::RelayInfo;

/// Largest plaintext carried by one Noise message (65 535 minus the 16-byte tag), minus CBOR framing room.
pub const CHUNK_BYTES: usize = 60_000;

/// First encrypted payload from the phone, sent inside the handshake.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Hello {
    /// Present when the phone scanned a QR code.
    pub pairing_token: Option<String>,
    /// True when the phone wants to be trusted. False for a plain send: an unknown key is then
    /// refused at once instead of starting a pairing request.
    pub pair: bool,
    pub name: String,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub delivery_receipt: bool,
    /// True when the phone keeps this channel open after its reply, so the computer can push
    /// further messages down it later. See `docs/pc-to-phone-push.md`. Not acted on yet.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub keep_alive: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum DeliveryReceipt {
    Received,
    Stored,
    Copied,
}

/// One application message. A blob (image or text) is `Item`/`BeginText` followed by `Chunk`s.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Msg {
    BeginImages {
        batch_id: String,
        count: u32,
    },
    BeginText {
        batch_id: String,
        size: u32,
    },
    Item {
        size: u32,
    },
    Chunk(#[serde(with = "serde_bytes")] Vec<u8>),
    End,
    Ack,
    DeliveryReceipt(DeliveryReceipt),
    Error {
        code: String,
    },
    Paired,
    /// After pairing: the relay this computer is reachable through.
    Relay(RelayInfo),
    Rejected,
    /// Computer -> phone, over a kept-alive session. See `docs/pc-to-phone-push.md`. Not sent yet.
    Push {
        kind: String,
        text: Option<String>,
    },
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Debug, PartialEq, Eq, Serialize, Deserialize)]
    struct LegacyHello {
        pairing_token: Option<String>,
        pair: bool,
        name: String,
    }

    #[test]
    fn delivery_receipt_hello_remains_compatible_with_legacy_peers() {
        let legacy = LegacyHello {
            pairing_token: None,
            pair: false,
            name: "Phone".into(),
        };
        let mut bytes = Vec::new();
        ciborium::ser::into_writer(&legacy, &mut bytes).unwrap();
        let mut hello: Hello = ciborium::de::from_reader(bytes.as_slice()).unwrap();
        assert!(!hello.delivery_receipt);

        hello.delivery_receipt = true;
        bytes.clear();
        ciborium::ser::into_writer(&hello, &mut bytes).unwrap();
        let decoded: LegacyHello = ciborium::de::from_reader(bytes.as_slice()).unwrap();
        assert_eq!(decoded, legacy);
    }

    #[test]
    fn keep_alive_hello_remains_compatible_with_legacy_peers() {
        let legacy = LegacyHello {
            pairing_token: None,
            pair: false,
            name: "Phone".into(),
        };
        let mut bytes = Vec::new();
        ciborium::ser::into_writer(&legacy, &mut bytes).unwrap();
        let mut hello: Hello = ciborium::de::from_reader(bytes.as_slice()).unwrap();
        assert!(!hello.keep_alive);

        hello.keep_alive = true;
        bytes.clear();
        ciborium::ser::into_writer(&hello, &mut bytes).unwrap();
        let decoded: LegacyHello = ciborium::de::from_reader(bytes.as_slice()).unwrap();
        assert_eq!(decoded, legacy);
    }
}
