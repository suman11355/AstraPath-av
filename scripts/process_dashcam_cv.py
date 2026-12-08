"""
Process the real-world dashcam video with OpenCV (cv2) to produce:
  1. frontend/public/dashcam/dashcam_raw.mp4       (clean web-ready 720p H.264)
  2. frontend/public/dashcam/dashcam_opencv.mp4    (OpenCV annotated 720p H.264)
  3. frontend/public/dashcam/dashcam_telemetry.json (frame-synced CV telemetry)
"""

import json
import math
import os
import subprocess
import sys
from pathlib import Path

import cv2
import numpy as np

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = REPO_ROOT / "frontend" / "public" / "dashcam"
SRC_VIDEO = Path(
    r"C:\Users\TIRTHA\.gemini\antigravity\brain\273b79a6-7953-4f7f-836c-330947d08323\.user_uploaded\media_1796756248461_bdb7f6ad.mp4"
)

TARGET_W = 1280
TARGET_H = 720


def detect_lanes(frame_bgr: np.ndarray):
    """Detect left and right ego-lane lines using Canny + HoughLinesP in a road ROI."""
    h, w = frame_bgr.shape[:2]
    gray = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2GRAY)
    blur = cv2.GaussianBlur(gray, (5, 5), 0)
    edges = cv2.Canny(blur, 55, 150)

    # Trapezoidal road ROI above the vehicle hood
    mask = np.zeros_like(edges)
    poly = np.array(
        [
            [
                (int(w * 0.22), int(h * 0.78)),
                (int(w * 0.42), int(h * 0.52)),
                (int(w * 0.58), int(h * 0.52)),
                (int(w * 0.80), int(h * 0.78)),
            ]
        ],
        dtype=np.int32,
    )
    cv2.fillPoly(mask, poly, 255)
    masked = cv2.bitwise_and(edges, mask)

    lines = cv2.HoughLinesP(
        masked,
        rho=2,
        theta=np.pi / 180,
        threshold=35,
        minLineLength=35,
        maxLineGap=80,
    )

    left_pts, right_pts = [], []
    if lines is not None:
        for line in lines.reshape(-1, 4):
            x1, y1, x2, y2 = map(int, line)
            if abs(x2 - x1) < 4:
                continue
            slope = (y2 - y1) / (x2 - x1)
            if abs(slope) < 0.35 or abs(slope) > 2.5:
                continue
            length = math.hypot(x2 - x1, y2 - y1)
            if slope < 0 and x1 < w * 0.52 and x2 < w * 0.55:
                left_pts.append((x1, y1, x2, y2, length))
            elif slope > 0 and x1 > w * 0.45 and x2 > w * 0.48:
                right_pts.append((x1, y1, x2, y2, length))

    def fit_line(pts):
        if not pts:
            return None
        xs, ys, weights = [], [], []
        for x1, y1, x2, y2, ln in pts:
            xs.extend([x1, x2])
            ys.extend([y1, y2])
            weights.extend([ln, ln])
        coeffs = np.polyfit(ys, xs, 1, w=weights)
        y_bot = int(h * 0.77)
        y_top = int(h * 0.53)
        x_bot = int(np.clip(coeffs[0] * y_bot + coeffs[1], 0, w - 1))
        x_top = int(np.clip(coeffs[0] * y_top + coeffs[1], 0, w - 1))
        return (x_bot, y_bot, x_top, y_top)

    return fit_line(left_pts), fit_line(right_pts), len(left_pts) + len(right_pts)


def detect_signal_state(frame_bgr: np.ndarray):
    """Inspect overhead intersection traffic signal ROI via HSV red/green energy."""
    h, w = frame_bgr.shape[:2]
    # Overhead signal cluster sits around center-top-middle when approaching/stopped
    y1, y2 = int(h * 0.40), int(h * 0.47)
    x1, x2 = int(w * 0.47), int(w * 0.56)
    roi = frame_bgr[y1:y2, x1:x2]
    hsv = cv2.cvtColor(roi, cv2.COLOR_BGR2HSV)

    red1 = cv2.inRange(hsv, np.array([0, 120, 130]), np.array([12, 255, 255]))
    red2 = cv2.inRange(hsv, np.array([165, 120, 130]), np.array([180, 255, 255]))
    red_px = int(cv2.countNonZero(cv2.bitwise_or(red1, red2)))

    green = cv2.inRange(hsv, np.array([42, 90, 120]), np.array([92, 255, 255]))
    green_px = int(cv2.countNonZero(green))

    if green_px >= 14 and green_px > red_px * 1.15:
        state = "GREEN"
    elif red_px >= 10:
        state = "RED"
    else:
        state = "SCANNING"
    return state, (x1, y1, x2, y2), red_px, green_px


def detect_lead_brake(frame_bgr: np.ndarray):
    """Detect red brake-light intensity in the lead-vehicle center-lane ROI."""
    h, w = frame_bgr.shape[:2]
    y1, y2 = int(h * 0.47), int(h * 0.59)
    x1, x2 = int(w * 0.44), int(w * 0.57)
    roi = frame_bgr[y1:y2, x1:x2]
    hsv = cv2.cvtColor(roi, cv2.COLOR_BGR2HSV)
    r1 = cv2.inRange(hsv, np.array([0, 130, 150]), np.array([10, 255, 255]))
    r2 = cv2.inRange(hsv, np.array([168, 130, 150]), np.array([180, 255, 255]))
    red_px = int(cv2.countNonZero(cv2.bitwise_or(r1, r2)))
    return red_px > 45, red_px, (x1, y1, x2, y2)


def main():
    if not SRC_VIDEO.exists():
        print(f"Source video not found: {SRC_VIDEO}", file=sys.stderr)
        sys.exit(1)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    raw_out = OUT_DIR / "dashcam_raw.mp4"
    cv_tmp = OUT_DIR / "dashcam_opencv_tmp.mp4"
    cv_out = OUT_DIR / "dashcam_opencv.mp4"
    telemetry_out = OUT_DIR / "dashcam_telemetry.json"

    if not raw_out.exists() or raw_out.stat().st_size == 0:
        print(f"[1/3] Transcoding clean web-ready raw MP4 -> {raw_out.name}")
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-i",
                str(SRC_VIDEO),
                "-vf",
                f"scale={TARGET_W}:{TARGET_H}",
                "-c:v",
                "libx264",
                "-preset",
                "fast",
                "-crf",
                "22",
                "-pix_fmt",
                "yuv420p",
                "-movflags",
                "+faststart",
                "-an",
                str(raw_out),
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    else:
        print(f"[1/3] Reusing existing {raw_out.name}")

    print("[2/3] Running OpenCV (cv2) frame-by-frame perception pipeline...")
    cap = cv2.VideoCapture(str(raw_out))
    fps = cap.get(cv2.CAP_PROP_FPS) or 29.97
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))

    fourcc = cv2.VideoWriter_fourcc(*"mp4v")
    writer = cv2.VideoWriter(str(cv_tmp), fourcc, fps, (TARGET_W, TARGET_H))

    bg_sub = cv2.createBackgroundSubtractorMOG2(history=120, varThreshold=42, detectShadows=False)
    prev_small_gray = None
    smoothed_left = None
    smoothed_right = None
    smoothed_flow = 0.0

    telemetry_samples = []
    sample_stride = 3  # ~10 Hz telemetry samples

    frame_idx = 0
    while True:
        ok, frame = cap.read()
        if not ok:
            break

        t_sec = round(frame_idx / fps, 3)
        overlay = frame.copy()

        # 1) Optical flow (ego motion estimation on road lower-mid strip)
        small = cv2.resize(frame, (320, 180))
        small_gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
        flow_mag = 0.0
        if prev_small_gray is not None:
            roi_prev = prev_small_gray[85:135, 60:260]
            roi_curr = small_gray[85:135, 60:260]
            flow = cv2.calcOpticalFlowFarneback(
                roi_prev, roi_curr, None, 0.5, 2, 11, 2, 5, 1.1, 0
            )
            mag, _ = cv2.cartToPolar(flow[..., 0], flow[..., 1])
            flow_mag = float(np.median(mag))
        prev_small_gray = small_gray
        smoothed_flow = 0.78 * smoothed_flow + 0.22 * flow_mag

        if smoothed_flow > 1.15:
            ego_state = "CRUISING"
            ego_color = (16, 220, 140)
        elif smoothed_flow > 0.28:
            ego_state = "DECELERATING"
            ego_color = (0, 190, 255)
        else:
            ego_state = "STOPPED"
            ego_color = (80, 110, 255)

        # 2) Lane detection + exponential smoothing
        l_line, r_line, lane_segments = detect_lanes(frame)
        if l_line is not None:
            if smoothed_left is None:
                smoothed_left = np.array(l_line, dtype=float)
            else:
                smoothed_left = 0.7 * smoothed_left + 0.3 * np.array(l_line, dtype=float)
        if r_line is not None:
            if smoothed_right is None:
                smoothed_right = np.array(r_line, dtype=float)
            else:
                smoothed_right = 0.7 * smoothed_right + 0.3 * np.array(r_line, dtype=float)

        lane_conf = min(1.0, lane_segments / 8.0)
        if smoothed_left is not None and smoothed_right is not None:
            lx1, ly1, lx2, ly2 = smoothed_left.astype(int)
            rx1, ry1, rx2, ry2 = smoothed_right.astype(int)
            if rx1 - lx1 > 140 and rx2 - lx2 > 40:
                corridor = np.array(
                    [[(lx1, ly1), (lx2, ly2), (rx2, ry2), (rx1, ry1)]], dtype=np.int32
                )
                cv2.fillPoly(overlay, corridor, (235, 190, 35))
                cv2.line(frame, (lx1, ly1), (lx2, ly2), (255, 220, 60), 3, cv2.LINE_AA)
                cv2.line(frame, (rx1, ry1), (rx2, ry2), (255, 220, 60), 3, cv2.LINE_AA)

        # 3) Moving foreground vehicle contours (MOG2)
        fg = bg_sub.apply(frame)
        # Mask out hood and sky
        fg[: int(TARGET_H * 0.38), :] = 0
        fg[int(TARGET_H * 0.78) :, :] = 0
        kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (7, 7))
        fg = cv2.morphologyEx(fg, cv2.MORPH_OPEN, kernel)
        fg = cv2.dilate(fg, kernel, iterations=2)
        contours, _ = cv2.findContours(fg, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

        boxes = []
        for cnt in contours:
            area = cv2.contourArea(cnt)
            if area < 1800 or area > 180000:
                continue
            bx, by, bw, bh = cv2.boundingRect(cnt)
            aspect = bw / max(1, bh)
            if aspect < 0.45 or aspect > 4.2:
                continue
            # Estimate rough longitudinal distance from box bottom y
            norm_y = (by + bh) / TARGET_H
            est_dist = round(max(3.0, (0.82 - norm_y) * 95.0), 1)
            cv2.rectangle(frame, (bx, by), (bx + bw, by + bh), (56, 210, 255), 2)
            label = f"VEH ~{est_dist:.0f}m"
            cv2.putText(
                frame,
                label,
                (bx, max(18, by - 6)),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.48,
                (56, 210, 255),
                1,
                cv2.LINE_AA,
            )
            boxes.append(
                {
                    "x": round(bx / TARGET_W, 3),
                    "y": round(by / TARGET_H, 3),
                    "w": round(bw / TARGET_W, 3),
                    "h": round(bh / TARGET_H, 3),
                    "distM": est_dist,
                }
            )
            if len(boxes) >= 6:
                break

        # 4) Traffic Signal & Lead Vehicle Brake Lights
        sig_state, sig_roi, red_px, green_px = detect_signal_state(frame)
        brake_active, brake_px, brake_roi = detect_lead_brake(frame)

        sig_color = (
            (80, 235, 110)
            if sig_state == "GREEN"
            else (75, 85, 255)
            if sig_state == "RED"
            else (190, 190, 190)
        )
        sx1, sy1, sx2, sy2 = sig_roi
        cv2.rectangle(frame, (sx1, sy1), (sx2, sy2), sig_color, 2)
        cv2.putText(
            frame,
            f"SIG:{sig_state}",
            (sx1, sy1 - 6),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.46,
            sig_color,
            1,
            cv2.LINE_AA,
        )

        bx1, by1, bx2, by2 = brake_roi
        b_col = (70, 70, 255) if brake_active else (140, 200, 140)
        cv2.rectangle(frame, (bx1, by1), (bx2, by2), b_col, 1)

        # Blend corridor overlay
        cv2.addWeighted(overlay, 0.20, frame, 0.80, 0, frame)

        # 5) Clean HUD banner in top-left
        hud_h = 84
        hud_w = 370
        sub = frame[12 : 12 + hud_h, 14 : 14 + hud_w].copy()
        cv2.rectangle(frame, (14, 12), (14 + hud_w, 12 + hud_h), (15, 20, 28), -1)
        cv2.addWeighted(sub, 0.30, frame[12 : 12 + hud_h, 14 : 14 + hud_w], 0.70, 0, frame[12 : 12 + hud_h, 14 : 14 + hud_w])
        cv2.rectangle(frame, (14, 12), (14 + hud_w, 12 + hud_h), (56, 189, 248), 1)

        cv2.putText(
            frame,
            f"OPENCV PERCEPTION  f{frame_idx:04d}/{total_frames}  {t_sec:05.2f}s",
            (24, 34),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.48,
            (235, 245, 255),
            1,
            cv2.LINE_AA,
        )
        cv2.putText(
            frame,
            f"EGO: {ego_state:<12} FLOW: {smoothed_flow:.2f}px",
            (24, 58),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.48,
            ego_color,
            1,
            cv2.LINE_AA,
        )
        cv2.putText(
            frame,
            f"SIG: {sig_state:<8} LEAD BRAKE: {'ON' if brake_active else 'OFF'}  VEH:{len(boxes)}",
            (24, 82),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.46,
            (200, 220, 240),
            1,
            cv2.LINE_AA,
        )

        writer.write(frame)

        if frame_idx % sample_stride == 0:
            telemetry_samples.append(
                {
                    "frame": frame_idx,
                    "t": t_sec,
                    "egoState": ego_state,
                    "flowPx": round(smoothed_flow, 3),
                    "laneConf": round(lane_conf, 2),
                    "signal": sig_state,
                    "leadBrake": brake_active,
                    "vehCount": len(boxes),
                    "boxes": boxes,
                }
            )

        frame_idx += 1

    cap.release()
    writer.release()

    print(f"[3/3] Re-encoding OpenCV video to browser-compatible H.264 -> {cv_out.name}")
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-i",
            str(cv_tmp),
            "-c:v",
            "libx264",
            "-preset",
            "fast",
            "-crf",
            "22",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            str(cv_out),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    if cv_tmp.exists():
        cv_tmp.unlink()

    payload = {
        "sourceName": "13588904_3840_2160_30fps.mp4",
        "width": TARGET_W,
        "height": TARGET_H,
        "fps": round(fps, 3),
        "totalFrames": frame_idx,
        "duration": round(frame_idx / fps, 2),
        "opencvVersion": cv2.__version__,
        "events": [
            {"t": 0.5, "label": "Cruising", "detail": "Passing black SUV in right lane"},
            {"t": 6.0, "label": "Decelerating", "detail": "Approaching red-light queue behind grey SUV"},
            {"t": 10.5, "label": "Pickup Pass", "detail": "Ford pickup passes in left lane"},
            {"t": 12.0, "label": "Red-Light Hold", "detail": "Stationary wait at signalized underpass"},
            {"t": 50.0, "label": "Signal GREEN", "detail": "Ahead traffic light turns green; silver SUV passes left"},
        ],
        "samples": telemetry_samples,
    }
    telemetry_out.write_text(json.dumps(payload), encoding="utf-8")
    print(f"Done! {frame_idx} frames processed, {len(telemetry_samples)} telemetry samples saved.")


if __name__ == "__main__":
    main()
