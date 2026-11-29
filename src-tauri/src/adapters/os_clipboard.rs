use crate::domain::HostError;
use crate::ports::Clipboard;

#[derive(Default)]
pub struct OsClipboard {
    // Keeping the arboard handle alive preserves clipboard selection ownership on X11/Wayland.
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    inner: std::sync::Mutex<Option<arboard::Clipboard>>,
}

impl OsClipboard {
    pub fn new() -> Self {
        Self::default()
    }

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    fn with_clipboard<F>(&self, mut op: F) -> Result<(), HostError>
    where
        F: FnMut(&mut arboard::Clipboard) -> Result<(), arboard::Error>,
    {
        let mut guard = self
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if let Some(existing) = guard.as_mut() {
            if op(existing).is_ok() {
                return Ok(());
            }
        }
        let mut fresh =
            arboard::Clipboard::new().map_err(|error| HostError::Storage(error.to_string()))?;
        op(&mut fresh).map_err(|error| HostError::Storage(error.to_string()))?;
        *guard = Some(fresh);
        Ok(())
    }
}

impl Clipboard for OsClipboard {
    fn write_png(&self, png: &[u8]) -> Result<(), HostError> {
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        {
            let image = image::load_from_memory(png).map_err(|_| HostError::ImageUndecodable)?;
            let rgba = image.to_rgba8();
            let width = rgba.width();
            let height = rgba.height();
            self.write_rgba(width, height, rgba.as_raw(), png)
        }
        #[cfg(any(target_os = "android", target_os = "ios"))]
        {
            let _ = png;
            Err(HostError::Storage(
                "image clipboard is written on the computer".into(),
            ))
        }
    }

    fn write_rgba(
        &self,
        width: u32,
        height: u32,
        rgba: &[u8],
        _fallback_png: &[u8],
    ) -> Result<(), HostError> {
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        {
            self.with_clipboard(|clipboard| {
                clipboard.set_image(arboard::ImageData {
                    width: width as usize,
                    height: height as usize,
                    bytes: std::borrow::Cow::Borrowed(rgba),
                })
            })
        }
        #[cfg(any(target_os = "android", target_os = "ios"))]
        {
            let _ = (width, height, rgba);
            Err(HostError::Storage(
                "image clipboard is written on the computer".into(),
            ))
        }
    }

    fn write_text(&self, text: &str) -> Result<(), HostError> {
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        {
            self.with_clipboard(|clipboard| clipboard.set_text(text.to_string()))
        }
        #[cfg(any(target_os = "android", target_os = "ios"))]
        {
            let _ = text;
            Err(HostError::Storage(
                "text clipboard is written on the computer".into(),
            ))
        }
    }
}
