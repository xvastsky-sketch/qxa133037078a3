#!/usr/bin/env python3
"""Shrink anime head toward real proportions by mesh sculpting.

Face mesh (both primitives): scale x0.85 / y0.88 / z0.90 around a pivot
at the chin/neck junction, so the jaw stays seated on the neck while
crown height and face width drop. Morph deltas scale the same way,
normals renormalized with inverse scale. Body mesh neck band narrows
gradually to meet the smaller jaw. Eye joint offsets scale likewise.
In-place float32 edits: GLB byte layout unchanged.
"""
import json
import struct
import sys

import numpy as np

SRC = sys.argv[1] if len(sys.argv) > 1 else "anime-body-v4-human-white.glb"
DST = sys.argv[2] if len(sys.argv) > 2 else "anime-body-v4-human-sculpt-white.glb"
SX, SY, SZ = 0.85, 0.88, 0.90


def load_glb(path):
    data = open(path, "rb").read()
    assert data[:4] == b"glTF"
    clen, _ = struct.unpack("<II", data[12:20])
    gltf = json.loads(data[20:20 + clen])
    off = 20 + clen
    blen, _ = struct.unpack("<II", data[off:off + 8])
    bin_data = bytearray(data[off + 8:off + 8 + blen])
    return gltf, bin_data


def acc_array(gltf, bin_data, idx):
    a = gltf["accessors"][idx]
    bv = gltf["bufferViews"][a["bufferView"]]
    ncomp = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
    dtype = {5126: np.float32, 5123: np.uint16, 5125: np.uint32}[a["componentType"]]
    start = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    arr = np.frombuffer(bin_data, dtype=dtype, count=a["count"] * ncomp,
                        offset=start).reshape(a["count"], ncomp)
    return a, arr


def write_back(gltf, bin_data, idx, arr):
    a = gltf["accessors"][idx]
    bv = gltf["bufferViews"][a["bufferView"]]
    start = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    raw = arr.astype(np.float32).tobytes()
    bin_data[start:start + len(raw)] = raw
    if "min" in a:
        a["min"] = arr.min(axis=0).tolist()
        a["max"] = arr.max(axis=0).tolist()


def main():
    gltf, bin_data = load_glb(SRC)
    meshes = {m.get("name"): m for m in gltf["meshes"]}
    face = meshes["face"]
    # pivot: bottom of face mesh (chin/neck junction), z centre of head
    _, p0 = acc_array(gltf, bin_data, face["primitives"][0]["attributes"]["POSITION"])
    pivot = np.array([0.0, p0[:, 1].min() + 0.005,
                      (p0[:, 2].min() + p0[:, 2].max()) / 2], dtype=np.float64)
    scale = np.array([SX, SY, SZ])
    print(f"pivot {pivot.round(4)} scale {scale}")
    print(f"face before: w={p0[:,0].ptp()*100:.1f}cm h={p0[:,1].ptp()*100:.1f}cm "
          f"d={p0[:,2].ptp()*100:.1f}cm top={p0[:,1].max()*100:.1f}cm")

    for prim in face["primitives"]:
        _, pos = acc_array(gltf, bin_data, prim["attributes"]["POSITION"])
        new = pivot + (pos.astype(np.float64) - pivot) * scale
        write_back(gltf, bin_data, prim["attributes"]["POSITION"], new)
        if "NORMAL" in prim["attributes"]:
            _, nrm = acc_array(gltf, bin_data, prim["attributes"]["NORMAL"])
            nn = nrm.astype(np.float64) / scale
            nn /= np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-9)
            write_back(gltf, bin_data, prim["attributes"]["NORMAL"], nn)
        for tgt in prim.get("targets", []):
            if "POSITION" not in tgt:
                continue
            a = gltf["accessors"][tgt["POSITION"]]
            if "sparse" in a:  # sparse morph deltas: scale stored values
                sp = a["sparse"]
                fake = {"bufferView": sp["values"]["bufferView"],
                        "byteOffset": sp["values"].get("byteOffset", 0),
                        "count": sp["count"], "type": "VEC3",
                        "componentType": 5126}
                bv = gltf["bufferViews"][fake["bufferView"]]
                start = bv.get("byteOffset", 0) + fake["byteOffset"]
                d = np.frombuffer(bin_data, dtype=np.float32,
                                  count=sp["count"] * 3,
                                  offset=start).reshape(-1, 3)
                raw = (d.astype(np.float64) * scale).astype(np.float32).tobytes()
                bin_data[start:start + len(raw)] = raw
                if "min" in a:
                    a["min"] = (np.array(a["min"]) * scale).tolist()
                    a["max"] = (np.array(a["max"]) * scale).tolist()
            elif "bufferView" in a:
                _, d = acc_array(gltf, bin_data, tgt["POSITION"])
                write_back(gltf, bin_data, tgt["POSITION"],
                           d.astype(np.float64) * scale)
    _, p1 = acc_array(gltf, bin_data, face["primitives"][0]["attributes"]["POSITION"])
    print(f"face after:  w={p1[:,0].ptp()*100:.1f}cm h={p1[:,1].ptp()*100:.1f}cm "
          f"d={p1[:,2].ptp()*100:.1f}cm top={p1[:,1].max()*100:.1f}cm")

    # body neck band: narrow gradually above shoulders, neck region only
    body = meshes["body"]["primitives"][0]
    _, pos = acc_array(gltf, bin_data, body["attributes"]["POSITION"])
    pos = pos.astype(np.float64)
    y0, y1 = pivot[1] - 0.13, pivot[1] + 0.01
    t = np.clip((pos[:, 1] - y0) / (y1 - y0), 0, 1)
    t = t * t * (3 - 2 * t)
    neck_mask = np.clip(1 - (np.abs(pos[:, 0]) - 0.045) / 0.05, 0, 1)
    w = t * neck_mask
    pos[:, 0] *= (1 - 0.08 * w)
    pos[:, 2] = pivot[2] + (pos[:, 2] - pivot[2]) * (1 - 0.06 * w)
    write_back(gltf, bin_data, body["attributes"]["POSITION"], pos)
    print(f"body neck band verts touched: {(w > 0.01).sum()}")

    # eye joints follow the smaller head
    for node in gltf["nodes"]:
        if node.get("name") in ("leftEye", "rightEye") and "translation" in node:
            tr = node["translation"]
            node["translation"] = [tr[0] * SX, tr[1] * SY, tr[2] * SZ]
            print(node["name"], [round(v, 4) for v in tr], "->",
                  [round(v, 4) for v in node["translation"]])

    json_bytes = json.dumps(gltf, separators=(",", ":")).encode()
    while len(json_bytes) % 4:
        json_bytes += b" "
    while len(bin_data) % 4:
        bin_data.append(0)
    total = 12 + 8 + len(json_bytes) + 8 + len(bin_data)
    with open(DST, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total))
        f.write(struct.pack("<II", len(json_bytes), 0x4E4F534A))
        f.write(json_bytes)
        f.write(struct.pack("<II", len(bin_data), 0x004E4942))
        f.write(bin_data)
    print(f"wrote {DST} ({total} bytes)")


if __name__ == "__main__":
    main()
