"""Writes the bundled low-resolution sample clips: python -m app.make_samples"""
import cv2

from .scene import render_dining, render_kitchen, render_store
from .sources import SAMPLES


def write(name: str, frames) -> None:
    out = None
    for f in frames:
        if out is None:
            out = cv2.VideoWriter(str(SAMPLES / name), cv2.VideoWriter_fourcc(*"mp4v"), 2, (f.shape[1], f.shape[0]))
        out.write(f)
    out.release()


def dining():
    story = [("people", 10), ("eating", 14), ("dirty", 14), ("cleaning", 8), ("clean", 14)]  # table 4, start to finish
    t = 0
    for state, n in story:
        for _ in range(n):
            yield render_dining({4: state, 2: "eating", 6: "people" if t > 20 else "clean"}, t / 2)
            t += 1


if __name__ == "__main__":
    SAMPLES.mkdir(exist_ok=True)
    write("dining-640x360.mp4", dining())
    write("kitchen-640x480.mp4", (render_kitchen("no_cap" if 20 < i < 40 else "ok", i / 2) for i in range(60)))
    write("store-night-352x288.mp4", (render_store("rat" if 16 < i < 34 else "empty", i / 2) for i in range(50)))
