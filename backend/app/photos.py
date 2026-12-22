"""Decode only the three supported upload formats and publish metadata-free WebP."""

import pyvips
from fastapi import HTTPException

MAX_IMAGE_PIXELS = 25_000_000

# Uploaded buffers are unique. Don't retain a process-wide cache of private photos.
pyvips.cache_set_max(0)


def decode_photo(data: bytes, *, avatar: bool = False) -> pyvips.Image:
    # Use specific decoders so untrusted uploads never reach other libvips loaders.
    if data.startswith(b"\xff\xd8"):
        load = pyvips.Image.jpegload_buffer
    elif data.startswith(b"\x89PNG\r\n\x1a\n"):
        load = pyvips.Image.pngload_buffer
    elif data.startswith(b"RIFF") and data[8:12] == b"WEBP":
        load = pyvips.Image.webpload_buffer
    else:
        raise HTTPException(400, "Choose a JPEG, PNG or WebP image.")

    try:
        image = load(data, fail_on="error")
        if image.width * image.height > MAX_IMAGE_PIXELS:
            raise HTTPException(400, "Image dimensions are too large")
        image = image.autorot().colourspace("srgb")
        if image.hasalpha():
            image = image.flatten()
        if avatar:
            side = min(image.width, image.height)
            image = image.crop((image.width - side) // 2, (image.height - side) // 2, side, side)
            scale = 800 / side
        else:
            scale = min(1, 1600 / image.width, 3200 / image.height)
        if scale != 1:
            image = image.resize(scale, kernel="lanczos3")
        # Complete lazy decoding before writing any variant to storage.
        return image.copy_memory()
    except pyvips.Error:
        raise HTTPException(400, "The uploaded file is not a valid image") from None


def webp(image: pyvips.Image, quality: int) -> bytes:
    return image.webpsave_buffer(Q=quality, effort=4, keep=pyvips.enums.ForeignKeep.NONE)
