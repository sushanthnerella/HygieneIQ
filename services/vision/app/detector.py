"""Person detection with YOLOX-nano (Apache-2.0) on the CPU. About 10 ms per frame."""
from __future__ import annotations

import threading
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np
import onnxruntime as ort

MODEL = Path(__file__).parent.parent / "models" / "yolox_nano.onnx"
SIZE = 416


@dataclass(frozen=True)
class Box:
    x: float
    y: float
    w: float
    h: float
    score: float


class PersonDetector:
    def __init__(self, min_score: float = 0.4) -> None:
        o = ort.SessionOptions()
        o.intra_op_num_threads = 2
        self.net = ort.InferenceSession(str(MODEL), o, providers=["CPUExecutionProvider"])
        self.name = self.net.get_inputs()[0].name
        self.min_score = min_score
        self.lock = threading.Lock()
        grids, strides = [], []
        for s in (8, 16, 32):
            n = SIZE // s
            yy, xx = np.mgrid[:n, :n]
            grids.append(np.stack([xx, yy], -1).reshape(-1, 2))
            strides.append(np.full((n * n, 1), s))
        self.grid, self.stride = np.concatenate(grids), np.concatenate(strides)

    def detect(self, frame: np.ndarray) -> list[Box]:
        h, w = frame.shape[:2]
        r = min(SIZE / h, SIZE / w)
        pad = np.full((SIZE, SIZE, 3), 114, np.uint8)  # letterbox: no stretching
        small = cv2.resize(frame, (int(w * r), int(h * r)))
        pad[: small.shape[0], : small.shape[1]] = small
        with self.lock:
            out = self.net.run(None, {self.name: pad.transpose(2, 0, 1)[None].astype(np.float32)})[0][0]
        score = out[:, 4] * out[:, 5]  # class 0 is "person"
        keep = np.where(score > self.min_score)[0]
        if not len(keep):
            return []
        centre = (out[keep, :2] + self.grid[keep]) * self.stride[keep]
        size = np.exp(out[keep, 2:4]) * self.stride[keep]
        boxes = np.concatenate([(centre - size / 2) / r, size / r], 1)
        idx = cv2.dnn.NMSBoxes(boxes.tolist(), score[keep].tolist(), self.min_score, 0.5)
        return [Box(*map(float, boxes[i]), float(score[keep][i])) for i in np.array(idx).flatten()]
