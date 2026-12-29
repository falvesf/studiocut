import sys
import os
import json
import numpy as np
import onnxruntime as ort


def resize_bilinear_hwc(img, out_h, out_w):
    """Fast vectorized bilinear resize for (H, W, C) float32/uint8 array."""
    in_h, in_w = img.shape[:2]
    if in_h == out_h and in_w == out_w:
        return img.astype(np.float32, copy=False)

    y = np.linspace(0, in_h - 1, out_h, dtype=np.float32)
    x = np.linspace(0, in_w - 1, out_w, dtype=np.float32)
    y0 = np.floor(y).astype(np.int32)
    x0 = np.floor(x).astype(np.int32)
    y1 = np.minimum(y0 + 1, in_h - 1)
    x1 = np.minimum(x0 + 1, in_w - 1)

    wy = (y - y0)[:, None, None]
    wx = (x - x0)[None, :, None]

    top = img[y0][:, x0] * (1.0 - wx) + img[y0][:, x1] * wx
    bot = img[y1][:, x0] * (1.0 - wx) + img[y1][:, x1] * wx
    return (top * (1.0 - wy) + bot * wy).astype(np.float32)


def build_region_mask(h, w, regions):
    """Build (H, W) float32 mask in [0, 1] for rect, ellipse, roundrect."""
    mask = np.zeros((h, w), dtype=np.float32)

    for r in regions:
        rx0 = max(0, int(round((float(r.get("x", 0))) * w)))
        ry0 = max(0, int(round((float(r.get("y", 0))) * h)))
        rw = max(4, int(round((float(r.get("w", 0.1))) * w)))
        rh = max(4, int(round((float(r.get("h", 0.1))) * h)))
        rx1 = min(w, rx0 + rw)
        ry1 = min(h, ry0 + rh)
        if rx1 <= rx0 or ry1 <= ry0:
            continue

        shape = r.get("shape", "rect")
        if shape not in ("ellipse", "roundrect"):
            mask[ry0:ry1, rx0:rx1] = 1.0
            continue

        sub_y, sub_x = np.mgrid[ry0:ry1, rx0:rx1]
        cx = (rx0 + rx1) * 0.5
        cy = (ry0 + ry1) * 0.5
        rad_x = max(1.0, (rx1 - rx0) * 0.5)
        rad_y = max(1.0, (ry1 - ry0) * 0.5)

        if shape == "ellipse":
            inside = (((sub_x - cx) / rad_x) ** 2 + ((sub_y - cy) / rad_y) ** 2) <= 1.0
            mask[ry0:ry1, rx0:rx1][inside] = 1.0
        elif shape == "roundrect":
            cr = min(rad_x, rad_y) * 0.35
            ax = np.maximum(0.0, np.abs(sub_x - cx) - (rad_x - cr))
            ay = np.maximum(0.0, np.abs(sub_y - cy) - (rad_y - cr))
            inside = (ax ** 2 + ay ** 2) <= (cr ** 2)
            mask[ry0:ry1, rx0:rx1][inside] = 1.0

    return mask


def dilate_and_feather(mask_2d, dilate_px=3, feather_px=3):
    """Lightweight box-filter dilation & feathering in pure NumPy."""
    m = mask_2d
    for _ in range(dilate_px):
        p = np.pad(m, 1, mode="edge")
        m = np.maximum.reduce([
            p[:-2, :-2], p[:-2, 1:-1], p[:-2, 2:],
            p[1:-1, :-2], p[1:-1, 1:-1], p[1:-1, 2:],
            p[2:, :-2], p[2:, 1:-1], p[2:, 2:]
        ])
    blend = m.copy()
    for _ in range(feather_px):
        p = np.pad(blend, 1, mode="edge")
        blend = (
            p[:-2, :-2] + p[:-2, 1:-1] + p[:-2, 2:] +
            p[1:-1, :-2] + p[1:-1, 1:-1] + p[1:-1, 2:] +
            p[2:, :-2] + p[2:, 1:-1] + p[2:, 2:]
        ) / 9.0
    return m, np.clip(np.maximum(mask_2d, blend), 0.0, 1.0)


def create_session(model_path):
    opts = ort.SessionOptions()
    opts.log_severity_level = 3
    env_threads = os.environ.get("STUDIOCUT_ONNX_THREADS", "").strip()
    if env_threads.isdigit() and int(env_threads) > 0:
        opts.intra_op_num_threads = int(env_threads)
    else:
        cpu_cnt = os.cpu_count() or 4
        opts.intra_op_num_threads = max(1, min(12, cpu_cnt))
    return ort.InferenceSession(model_path, sess_options=opts, providers=["CPUExecutionProvider"])


def inpaint_frame(session, frame_rgb, regions):
    """Inpaint active regions on (H, W, 3) uint8 RGB frame using 512x512 LaMa crop."""
    if not regions:
        return frame_rgb

    H, W = frame_rgb.shape[:2]
    full_mask = build_region_mask(H, W, regions)
    ys, xs = np.where(full_mask > 0.5)
    if len(ys) == 0:
        return frame_rgb

    y_min, y_max = int(ys.min()), int(ys.max()) + 1
    x_min, x_max = int(xs.min()), int(xs.max()) + 1
    bw = x_max - x_min
    bh = y_max - y_min

    # Context crop around the masked area (1.8x avoids pulling in distant unrelated text/objects)
    side = max(bw, bh, 96)
    crop_side = min(max(H, W), max(224, int(round(side * 1.8))))
    cx = (x_min + x_max) // 2
    cy = (y_min + y_max) // 2

    cw = min(W, crop_side)
    ch = min(H, crop_side)
    cx0 = max(0, min(W - cw, cx - cw // 2))
    cy0 = max(0, min(H - ch, cy - ch // 2))
    cx1 = cx0 + cw
    cy1 = cy0 + ch

    crop_img = frame_rgb[cy0:cy1, cx0:cx1].astype(np.float32)
    crop_mask, crop_blend = dilate_and_feather(full_mask[cy0:cy1, cx0:cx1], dilate_px=5, feather_px=4)

    img_512 = resize_bilinear_hwc(crop_img, 512, 512) / 255.0
    mask_512 = resize_bilinear_hwc(crop_mask[:, :, None], 512, 512)[:, :, 0]
    mask_512 = (mask_512 > 0.25).astype(np.float32)

    inp_img = np.transpose(img_512, (2, 0, 1))[None, :, :, :].astype(np.float32)
    inp_mask = mask_512[None, None, :, :].astype(np.float32)

    # Zero out masked pixels in input image for cleaner LaMa prediction
    inp_img_masked = inp_img * (1.0 - inp_mask)

    out = session.run(None, {"image": inp_img_masked, "mask": inp_mask})[0][0]  # (3, 512, 512)
    out_hwc = np.transpose(out, (1, 2, 0))
    # Auto-detect [0..1] vs [0..255] output scale
    if float(out_hwc.max()) <= 2.0:
        out_hwc = out_hwc * 255.0
    out_hwc = np.clip(out_hwc, 0.0, 255.0).astype(np.float32)

    restored_crop = resize_bilinear_hwc(out_hwc, ch, cw)
    alpha = crop_blend[:, :, None]
    blended = restored_crop * alpha + crop_img * (1.0 - alpha)

    result = frame_rgb.copy()
    result[cy0:cy1, cx0:cx1] = np.clip(blended, 0, 255).astype(np.uint8)
    return result


def filter_regions_for_time(regions, t_sec):
    active = []
    for r in regions:
        st = r.get("startTime")
        et = r.get("endTime")
        if st is None or et is None:
            active.append(r)
        elif float(st) <= t_sec <= float(et):
            active.append(r)
    return active


def run_stream(model_path, width, height, fps, regions):
    session = create_session(model_path)
    frame_bytes = width * height * 3
    stdin_buf = sys.stdin.buffer
    stdout_buf = sys.stdout.buffer

    frame_idx = 0
    prev_out_patch = None
    prev_crop_gray = None
    prev_bbox = None

    while True:
        raw = stdin_buf.read(frame_bytes)
        if not raw or len(raw) < frame_bytes:
            break
        t_sec = frame_idx / max(0.001, fps)
        active = filter_regions_for_time(regions, t_sec)
        if active:
            arr = np.frombuffer(raw, dtype=np.uint8).reshape((height, width, 3))
            # Check if the surrounding context barely changed from previous frame (e.g. static watermark/background)
            reused = False
            if prev_out_patch is not None and prev_bbox is not None and len(active) == 1:
                y0, y1, x0, x1 = prev_bbox
                cur_crop = arr[y0:y1, x0:x1].mean(axis=2)
                if cur_crop.shape == prev_crop_gray.shape:
                    mad = float(np.mean(np.abs(cur_crop - prev_crop_gray)))
                    # Reuse previous patch when static (<5.0) or up to every 5th frame on normal motion (<20.0) for 5x-10x speedup
                    if mad < 5.0 or (mad < 20.0 and (frame_idx % 5 != 0)):
                        out_arr = arr.copy()
                        out_arr[y0:y1, x0:x1] = prev_out_patch
                        reused = True
            if not reused:
                out_arr = inpaint_frame(session, arr, active)
                if len(active) == 1:
                    r0 = active[0]
                    ry0 = max(0, int(round(float(r0.get("y", 0)) * height)) - 4)
                    rx0 = max(0, int(round(float(r0.get("x", 0)) * width)) - 4)
                    ry1 = min(height, ry0 + max(8, int(round(float(r0.get("h", 0.1)) * height)) + 8))
                    rx1 = min(width, rx0 + max(8, int(round(float(r0.get("w", 0.1)) * width)) + 8))
                    if ry1 > ry0 and rx1 > rx0:
                        prev_bbox = (ry0, ry1, rx0, rx1)
                        prev_out_patch = out_arr[ry0:ry1, rx0:rx1].copy()
                        prev_crop_gray = arr[ry0:ry1, rx0:rx1].mean(axis=2)
            stdout_buf.write(out_arr.tobytes())
        else:
            prev_out_patch = None
            stdout_buf.write(raw)
        frame_idx += 1
        print(f"PROGRESS {frame_idx}", file=sys.stderr, flush=True)
    stdout_buf.flush()


def run_worker(model_path):
    session = create_session(model_path)
    print("READY", flush=True)
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
            w = int(req["width"])
            h = int(req["height"])
            regions = req["regions"]
            in_path = req["inPath"]
            out_path = req["outPath"]
            with open(in_path, "rb") as f:
                raw = f.read()
            arr = np.frombuffer(raw, dtype=np.uint8).reshape((h, w, 3))
            out_arr = inpaint_frame(session, arr, regions)
            with open(out_path, "wb") as f:
                f.write(out_arr.tobytes())
            print("OK", flush=True)
        except Exception as exc:
            print(f"ERR {exc}", flush=True)


def run_single(model_path, width, height, regions, in_raw_path, out_raw_path):
    session = create_session(model_path)
    with open(in_raw_path, "rb") as f:
        raw = f.read()
    arr = np.frombuffer(raw, dtype=np.uint8).reshape((height, width, 3))
    out_arr = inpaint_frame(session, arr, regions)
    with open(out_raw_path, "wb") as f:
        f.write(out_arr.tobytes())


if __name__ == "__main__":
    # Usage:
    #   stream: inpaint_lama.py stream <model.onnx> <width> <height> <fps> <regions_json_path>
    #   single: inpaint_lama.py single <model.onnx> <width> <height> <regions_json_path> <in.rgb> <out.rgb>
    mode = sys.argv[1]
    model_path = sys.argv[2]
    if mode == "worker":
        run_worker(model_path)
        sys.exit(0)

    width = int(sys.argv[3])
    height = int(sys.argv[4])

    if mode == "stream":
        fps = float(sys.argv[5])
        with open(sys.argv[6], "r", encoding="utf-8") as f:
            regions = json.load(f)
        run_stream(model_path, width, height, fps, regions)
    elif mode == "single":
        with open(sys.argv[5], "r", encoding="utf-8") as f:
            regions = json.load(f)
        run_single(model_path, width, height, regions, sys.argv[6], sys.argv[7])
    else:
        sys.exit(1)
