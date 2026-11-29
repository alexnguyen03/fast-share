use std::io::Cursor;

use image::codecs::png::{CompressionType, FilterType, PngEncoder};
use image::{ColorType, ImageEncoder, ImageReader, Limits};

use super::error::HostError;

pub const MAX_IMAGE_BYTES: usize = 20 * 1024 * 1024;
pub const MAX_BATCH_IMAGES: usize = 20;
const MAX_DIMENSION: u32 = 8_192;

#[derive(Clone, Debug)]
pub struct ValidImage {
    pub png: Vec<u8>,
    pub width: u32,
    pub height: u32,
    /// Retained only when the caller may copy this single-image batch to the OS clipboard.
    pub rgba: Option<Vec<u8>>,
}

#[cfg(test)]
pub fn validate_image(bytes: &[u8]) -> Result<ValidImage, HostError> {
    validate_image_with_options(bytes, true)
}

pub fn validate_image_with_options(bytes: &[u8], keep_rgba: bool) -> Result<ValidImage, HostError> {
    if bytes.is_empty() {
        return Err(HostError::ImageUndecodable);
    }
    if bytes.len() > MAX_IMAGE_BYTES {
        return Err(HostError::ImageTooLarge);
    }

    let mut reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|_| HostError::ImageUndecodable)?;
    let mut limits = Limits::default();
    limits.max_image_width = Some(MAX_DIMENSION);
    limits.max_image_height = Some(MAX_DIMENSION);
    limits.max_alloc = Some(256 * 1024 * 1024);
    reader.limits(limits);
    let image = reader.decode().map_err(|_| HostError::ImageUndecodable)?;
    let rgba_img = image.into_rgba8();
    let width = rgba_img.width();
    let height = rgba_img.height();
    let rgba = rgba_img.into_raw();

    let has_alpha = rgba.chunks_exact(4).any(|px| px[3] < 255);
    let mut png = Vec::with_capacity(bytes.len());
    let encoder = PngEncoder::new_with_quality(&mut png, CompressionType::Fast, FilterType::Sub);
    if has_alpha {
        encoder
            .write_image(&rgba, width, height, ColorType::Rgba8.into())
            .map_err(|_| HostError::ImageUndecodable)?;
    } else {
        let mut rgb = Vec::with_capacity((width as usize) * (height as usize) * 3);
        for px in rgba.chunks_exact(4) {
            rgb.extend_from_slice(&px[..3]);
        }
        encoder
            .write_image(&rgb, width, height, ColorType::Rgb8.into())
            .map_err(|_| HostError::ImageUndecodable)?;
    }

    Ok(ValidImage {
        png,
        width,
        height,
        rgba: keep_rgba.then_some(rgba),
    })
}
