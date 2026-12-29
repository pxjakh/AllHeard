"""Synthesises the soundtrack: warm pads, a soft pluck and a light pulse. python3 music.py out.wav seconds"""
import sys
import wave

import numpy as np

RATE = 48000
out, seconds = sys.argv[1], float(sys.argv[2])
total = int(RATE * seconds)
BEAT = 60 / 104
BAR = 4 * BEAT
mix = np.zeros((total, 2))
noise = np.random.default_rng(7)


def hz(note):
    return 440 * 2 ** ((note - 69) / 12)


def add(sound, start, gain, pan=0.0):
    first = int(start * RATE)
    if first >= total:
        return
    sound = sound[: total - first]
    left, right = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
    mix[first:first + len(sound)] += np.outer(sound * gain, [left, right])


def pad(note, length):
    t = np.arange(int((length + 0.9) * RATE)) / RATE
    f = hz(note)
    tone = sum(np.sin(2 * np.pi * f * d * t + p) for d, p in ((0.997, 0), (1.003, 1.7))) + 0.22 * np.sin(4 * np.pi * f * t)
    return tone * np.minimum(t / 0.7, 1) * np.clip((length + 0.9 - t) / 0.9, 0, 1)


def pluck(note):
    t = np.arange(int(0.9 * RATE)) / RATE
    f = hz(note)
    tone = np.sin(2 * np.pi * f * t) + 0.35 * np.sin(4 * np.pi * f * t) * np.exp(-9 * t) + 0.12 * np.sin(6 * np.pi * f * t) * np.exp(-14 * t)
    return tone * np.exp(-5.5 * t) * np.minimum(t / 0.006, 1)


def bass(note):
    t = np.arange(int(BEAT * 1.7 * RATE)) / RATE
    return (np.sin(2 * np.pi * hz(note) * t) + 0.2 * np.sin(4 * np.pi * hz(note) * t)) * np.minimum(t / 0.015, 1) * np.exp(-2.2 * t) * np.clip((BEAT * 1.7 - t) / 0.08, 0, 1)


def kick():
    t = np.arange(int(0.28 * RATE)) / RATE
    return np.sin(2 * np.pi * (48 * t + 5 * (1 - np.exp(-28 * t)))) * np.exp(-14 * t) * np.minimum(t / 0.003, 1)


def shaker():
    t = np.arange(int(0.07 * RATE)) / RATE
    hiss = np.diff(noise.standard_normal(len(t) + 1))
    return hiss * np.exp(-60 * t) * np.minimum(t / 0.008, 1)


# D major: D, A, B minor, G, each two bars long.
CHORDS = [(38, (62, 66, 69, 73)), (33, (61, 64, 69, 73)), (35, (62, 66, 71, 73)), (31, (59, 62, 67, 74))]
PATTERN = (0, 2, 1, 3, 2, 1, 3, 2)

for bar in range(int(seconds / BAR) + 1):
    start = bar * BAR
    root, chord = CHORDS[bar // 2 % 4]
    problem = start < 24
    if bar % 2 == 0:
        for i, note in enumerate(chord):
            add(pad(note - 12, 2 * BAR), start, 0.05, (i - 1.5) / 3)
    for step in range(8):
        if problem and step % 2:
            continue
        lift = 12 if start >= 48 and step in (3, 6) else 0
        add(pluck(chord[PATTERN[step]] + lift), start + step * BEAT / 2, 0.055 if problem else 0.075, 0.45 if step % 2 else -0.35)
    if not problem:
        for beat in (0, 1.5, 2):
            add(bass(root + (12 if root < 33 else 0)), start + beat * BEAT, 0.16)
        for beat in range(4):
            add(kick(), start + beat * BEAT, 0.17 if beat % 2 == 0 else 0.1)
            add(shaker(), start + (beat + 0.5) * BEAT, 0.018, 0.3)

# A short echo gives the plucks some room.
for delay, gain in ((0.75 * BEAT, 0.22), (1.5 * BEAT, 0.09)):
    n = int(delay * RATE)
    mix[n:] += mix[:-n, ::-1] * gain

t = np.arange(total) / RATE
mix *= (np.minimum(t / 2.5, 1) * np.clip((seconds - t) / 5, 0, 1))[:, None]
mix *= 0.35 / np.abs(mix).max()  # peak at -9 dB: well clear of clipping

with wave.open(out, 'wb') as f:
    f.setnchannels(2)
    f.setsampwidth(2)
    f.setframerate(RATE)
    f.writeframes((mix * 32767).astype('<i2').tobytes())
