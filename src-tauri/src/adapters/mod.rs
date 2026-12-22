pub mod channel;
mod cert;
pub mod keys;
mod fs_store;
mod lan;
mod mdns;
mod os_clipboard;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod os_drag;
mod os_notifier;
pub mod phone_client;
pub mod phone_clipboard;
pub mod shared_images;
pub mod wifi;

pub use cert::{fingerprint, load_or_create, write_private_bytes, HostCert};
pub use fs_store::{write_image_to_dir, FsStore};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub use lan::is_mouse_button_down;
pub use lan::{
    allow_in_firewall, firewall_warning, lan_ipv4, lan_snapshot, reachability_error,
    set_os_auto_start, subnet_24,
};
pub use mdns::{advertise, browse_hosts, DiscoveredHost};
pub use os_clipboard::OsClipboard;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub use os_drag::{evict_drag_thumbnail, start_native_file_drag};
#[cfg(target_os = "windows")]
pub use os_drag::warm_drag_thumbnail_async;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub use os_notifier::{focus_batch, take_last_notified_batch};
pub use os_notifier::OsNotifier;
