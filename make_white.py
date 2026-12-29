#!/usr/bin/env python3
"""White-underwear final white-model GLB.

- colour_inner: gray-blue underwear -> white (subtle fold shading kept);
  skin areas painted back to normal skin tone, and skin_body
  baseColorFactor reset to white (it previously multiplied the white
  texture down to skin colour, which would have made white underwear
  render skin-coloured).
- colour_features: desaturated with luminance preserved, saturated
  green (iris) / red-pink (lips, tongue) darkened to deep gray so
  eyes and mouth stay clearly visible; eye whites / teeth stay white.
- colour_head: normal skin kept; strongly red mouth pixels become
  deep gray, blush saturation reduced toward skin tone.
"""
import io
import json
import struct
import sys

from PIL import Image
import numpy as np

SRC = sys.argv[1] if len(sys.argv) > 1 else "anime-body-v3-underwear.glb"
DST = sys.argv[2] if len(sys.argv) > 2 else "anime-body-v3-white.glb"
SKIN = np.array([240.0, 225.0, 219.0])


def lum_of(arr):
    return 0.299 * arr[..., 0] + 0.587 * arr[..., 1] + 0.114 * arr[..., 2]


def inner_to_white(img):
    arr = np.asarray(img.convert("RGB")).astype(np.float32)
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
    # Underwear is gray-blue (158,162,176): B-R ~18. Skin area is white.
    w = np.clip(((b - r) - 3.0) / 7.0, 0, 1)[..., None]
    lum = lum_of(arr)[..., None]
    # White with faint fold shading: lum 165 -> 248, variation compressed.
    white = np.clip(248.0 + (lum - 165.0) * 0.25, 234, 255)
    white = np.repeat(white, 3, axis=-1)
    # Skin: original texture shading scaled by normal skin tone.
    skin = arr / 255.0 * SKIN
    out = skin * (1 - w) + white * w
    print(f"  inner mask mean {w.mean():.4f}")
    return Image.fromarray(out.clip(0, 255).astype(np.uint8), "RGB")


def features_desat(img):
    arr = np.asarray(img.convert("RGB")).astype(np.float32)
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
    lum = lum_of(arr)
    # Mild gamma keeps whites white, deepens midtones (lips/iris).
    gray = 10.0 + 245.0 * np.power(np.clip(lum, 0, 255) / 255.0, 1.35)
    green = np.clip(((g - np.maximum(r, b)) - 5.0) / 40.0, 0, 1)
    red = np.clip(((r - np.maximum(g, b)) - 15.0) / 60.0, 0, 1)
    gray = gray * (1 - 0.45 * green) * (1 - 0.40 * red)
    out = np.stack([gray, gray, gray], axis=-1)
    print(f"  green-darkened mean {green.mean():.4f}, red-darkened {red.mean():.4f}")
    return Image.fromarray(out.clip(0, 255).astype(np.uint8), "RGB")


def head_desat(img):
    arr = np.asarray(img.convert("RGB")).astype(np.float32)
    # 0.2.0: colour_head skin area is white (skin colour moved to
    # emissive factor); paint normal skin back before desaturating.
    if np.median(arr.reshape(-1, 3), axis=0).min() > 240:
        arr = arr / 255.0 * SKIN
        print("  white-skin head texture: painted skin tone")
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
    lum = lum_of(arr)
    mx, mn = arr.max(axis=-1), arr.min(axis=-1)
    sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1), 0)
    # Strong reds (mouth): deep gray. Moderate pink (blush): toward skin.
    strength = np.clip((sat - 0.15) / 0.20, 0, 1) * np.clip(((r - g) - 22.0) / 30.0, 0, 1)
    dark_gray = np.stack([lum * 0.58] * 3, axis=-1)
    skin_tone = SKIN * (lum[..., None] / 228.0)
    # Dark pixels (mouth interior/lips) -> deep gray; light pink -> skin.
    dark_w = np.clip((150.0 - lum) / 60.0, 0, 1)[..., None]
    target = skin_tone * (1 - dark_w) + dark_gray * dark_w
    out = arr * (1 - strength[..., None]) + target * strength[..., None]
    print(f"  head red-desat mean strength {strength.mean():.4f}")
    return Image.fromarray(out.clip(0, 255).astype(np.uint8), "RGB")


def main():
    data = open(SRC, "rb").read()
    assert data[:4] == b"glTF"
    clen, _ = struct.unpack("<II", data[12:20])
    gltf = json.loads(data[20:20 + clen])
    off = 20 + clen
    blen, _ = struct.unpack("<II", data[off:off + 8])
    bin_data = bytearray(data[off + 8:off + 8 + blen])

    # skin_body factor multiplied white texture to skin; now texture
    # carries skin colour itself, so factor must be white or the white
    # underwear would render skin-coloured.
    # 0.2.0 adds emissive skin glow (emissiveTexture + factor) and
    # makes colour_head_lit (a shade map) the head base texture.
    # Normalize back to the 0.1.0 scheme our white model assumes:
    # no emissive, head base = colour_head.
    tex_by_image = {t["source"]: i for i, t in enumerate(gltf.get("textures", []))}
    img_by_name = {im.get("name"): i for i, im in enumerate(gltf.get("images", []))}
    for mat in gltf.get("materials", []):
        if mat.get("name") in ("skin_body", "skin_head"):
            if "emissiveTexture" in mat or "emissiveFactor" in mat:
                mat.pop("emissiveTexture", None)
                mat.pop("emissiveFactor", None)
                print(f"{mat['name']}: emissive stripped")
        if mat.get("name") == "skin_head" and "colour_head" in img_by_name:
            want = tex_by_image[img_by_name["colour_head"]]
            cur = mat["pbrMetallicRoughness"].get("baseColorTexture", {}).get("index")
            if cur != want:
                mat["pbrMetallicRoughness"]["baseColorTexture"] = {"index": want}
                print(f"skin_head baseColorTexture {cur} -> {want} (colour_head)")
    for mat in gltf.get("materials", []):
        if mat.get("name") == "skin_body":
            old = mat["pbrMetallicRoughness"].get("baseColorFactor")
            mat["pbrMetallicRoughness"]["baseColorFactor"] = [1, 1, 1, 1]
            print(f"skin_body baseColorFactor {old} -> [1,1,1,1]")

    handlers = {
        "colour_inner": inner_to_white,
        "colour_features": features_desat,
        "colour_head": head_desat,
    }
    replacements = {}
    for idx, im in enumerate(gltf["images"]):
        name = im.get("name", "")
        if name not in handlers:
            print(f"image {idx} {name}: untouched")
            continue
        bv = gltf["bufferViews"][im["bufferView"]]
        start = bv.get("byteOffset", 0)
        raw = bytes(bin_data[start:start + bv["byteLength"]])
        print(f"image {idx} {name}: {handlers[name].__name__}")
        new = handlers[name](Image.open(io.BytesIO(raw)))
        buf = io.BytesIO()
        new.save(buf, "PNG", optimize=True)
        replacements[im["bufferView"]] = buf.getvalue()
        print(f"  {len(raw)} -> {len(replacements[im['bufferView']])} bytes")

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
