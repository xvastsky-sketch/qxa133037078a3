#!/usr/bin/env python3
"""Decontaminate white-model GLB: grayscale eyes/brows/lips, keep skin + underwear.

- colour_features texture (eyes/brows/lashes/lips/teeth): full grayscale.
- colour_head texture (skin): only strongly saturated red pixels (mouth/lips)
  are desaturated; warm skin tone untouched.
- colour_inner texture (gray-blue underwear): untouched.
"""
import io
import json
import struct
import sys

from PIL import Image
import numpy as np

SRC = sys.argv[1] if len(sys.argv) > 1 else "anime-body-v3-underwear.glb"
DST = sys.argv[2] if len(sys.argv) > 2 else "anime-body-v3-underwear-grayeyes.glb"


def grayscale(img: Image.Image) -> Image.Image:
    arr = np.asarray(img.convert("RGB")).astype(np.float32)
    lum = (0.299 * arr[..., 0] + 0.587 * arr[..., 1] + 0.114 * arr[..., 2])
    out = np.stack([lum, lum, lum], axis=-1).clip(0, 255).astype(np.uint8)
    return Image.fromarray(out, "RGB")


def desaturate_reds(img: Image.Image) -> Image.Image:
    """Desaturate only strongly red/saturated pixels (mouth), keep skin."""
    arr = np.asarray(img.convert("RGB")).astype(np.float32)
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
    mx = arr.max(axis=-1)
    mn = arr.min(axis=-1)
    sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1), 0)
    # skin is (240,225,219): sat ~0.09, r-g ~15. Mouth reds: sat >0.35, r-g large.
    mask = (sat > 0.30) & ((r - g) > 40)
    # feather the mask edge a little via strength ramp
    strength = np.clip((sat - 0.30) / 0.25, 0, 1) * mask
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    gray = np.stack([lum, lum, lum], axis=-1)
    out = arr * (1 - strength[..., None]) + gray * strength[..., None]
    print(f"  head red-desat pixels: {int(mask.sum())} / {mask.size}")
    return Image.fromarray(out.clip(0, 255).astype(np.uint8), "RGB")


def main():
    data = open(SRC, "rb").read()
    assert data[:4] == b"glTF"
    clen, _ = struct.unpack("<II", data[12:20])
    gltf = json.loads(data[20:20 + clen])
    off = 20 + clen
    blen, _ = struct.unpack("<II", data[off:off + 8])
    bin_data = bytearray(data[off + 8:off + 8 + blen])

    # Replace image payloads; rebuild binary chunk with new offsets.
    replacements = {}
    for idx, im in enumerate(gltf["images"]):
        name = im.get("name", "")
        bv = gltf["bufferViews"][im["bufferView"]]
        start = bv.get("byteOffset", 0)
        raw = bytes(bin_data[start:start + bv["byteLength"]])
        if name == "colour_features":
            print(f"image {idx} {name}: full grayscale")
            new = grayscale(Image.open(io.BytesIO(raw)))
        elif name == "colour_head":
            print(f"image {idx} {name}: red desaturation only")
            new = desaturate_reds(Image.open(io.BytesIO(raw)))
        else:
            print(f"image {idx} {name}: untouched")
            continue
        buf = io.BytesIO()
        new.save(buf, "PNG", optimize=True)
        replacements[im["bufferView"]] = buf.getvalue()
        print(f"  {len(raw)} -> {len(replacements[im['bufferView']])} bytes")

    # Rebuild: copy every bufferView in order, swapping replaced payloads.
    new_bin = bytearray()
    for i, bv in enumerate(gltf["bufferViews"]):
        start = bv.get("byteOffset", 0)
        payload = replacements.get(i, bytes(bin_data[start:start + bv["byteLength"]]))
        while len(new_bin) % 4:
            new_bin.append(0)
        bv["byteOffset"] = len(new_bin)
        bv["byteLength"] = len(payload)
        new_bin += payload
    while len(new_bin) % 4:
        new_bin.append(0)
    gltf["buffers"][0]["byteLength"] = len(new_bin)

    json_bytes = json.dumps(gltf, separators=(",", ":")).encode()
    while len(json_bytes) % 4:
        json_bytes += b" "
    total = 12 + 8 + len(json_bytes) + 8 + len(new_bin)
    with open(DST, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total))
        f.write(struct.pack("<II", len(json_bytes), 0x4E4F534A))
        f.write(json_bytes)
        f.write(struct.pack("<II", len(new_bin), 0x004E4942))
        f.write(new_bin)
    print(f"wrote {DST} ({total} bytes)")


if __name__ == "__main__":
    main()
