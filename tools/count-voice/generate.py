#!/usr/bin/env python3
"""Make the counting voice for Count Me In: one audio file plus a manifest of where each clip sits.

Usage: python generate.py en_US-joe-medium.onnx ../../public/count/voice/joe
Setup, licenses and how to use a recording instead: README.md in this folder.
"""
import json
import os
import re
import subprocess
import sys
import tempfile
import wave

import numpy as np
from piper_tts import PiperVoice, SynthesisConfig

RATE = 24000  # The voice has nothing above 11 kHz.
GAP = 0.02  # Silence between clips, so none bleeds into the next.
CONSONANT = 0.045
# The app plays the longest version that fits the beat, so it never has to speed one up.
SIZES = {'full': None, 'short': 0.150, 'fast': 0.095}
EQ = 'highpass=f=90,equalizer=f=300:t=q:w=0.9:g=-3,equalizer=f=2800:t=q:w=0.8:g=3,treble=g=4:f=5000'
STOPS = {'beat-2', 'beat-10', 'beat-12', 'ta', 'ka', 'ki', 'da', 'di', 'ti'}

NUMBERS = ['wˈʌn', 'tˈuː', 'θɹˈiː', 'fˈoːɹ', 'fˈaɪv', 'sˈɪks', 'sˈɛvən', 'ˈeɪt', 'nˈaɪn', 'tˈɛn', 'ɪlˈɛvən', 'twˈɛlv']
BEATS = [f'beat-{i + 1}' for i in range(12)]
# Before "e and a" there is no time for "seven" or "eleven"; players say "sev" and "lev".
QUICK = [{'sˈɛvən': 'sˈɛv', 'ɪlˈɛvən': 'lˈɛv'}.get(n, n) for n in NUMBERS]
ta, ka, di, mi, ki, da, la, ti = 'tˈɑː', 'kˈɑː', 'dˈiː', 'mˈiː', 'kˈiː', 'dˈɑː', 'lˈɑː', 'tˈiː'
# Syllables are read inside a phrase, which keeps their pitch even. None marks one we do not keep.
SYLLABLES = [
    (['wˈʌn', 'ˈiː', 'ˈænd', 'ˈʌ', 'tˈuː', 'ˈiː', 'ˈænd', 'ˈʌ'], [None, 'ee', 'and', 'uh'] + [None] * 4),
    ([ta, ka, di, mi, ta, ka, di, mi], ['ta', 'ka', 'di', 'mi'] + [None] * 4),
    ([ta, ki, da, ta, ki, da], [None, 'ki', 'da', None, None, None]),
    ([ta, la, ti, ta, la, ti], [None, 'la', 'ti', None, None, None]),
]


def phrases(numbers):
    return [(numbers[i:i + 4], BEATS[i:i + 4]) for i in (0, 4, 8)] + SYLLABLES


def rms(x):
    return float(np.sqrt(np.mean(x ** 2) + 1e-12))


def smooth(x, n):
    return np.sqrt(np.convolve(x ** 2, np.ones(n) / n, 'same'))


def bright(x, rate):
    """Only what is above 2 kHz, where consonants are."""
    spectrum = np.fft.rfft(x)
    spectrum[np.fft.rfftfreq(len(x), 1 / rate) < 2000] = 0
    return np.fft.irfft(spectrum, len(x))


def load_with_timing(model, tmp):
    """Expose the voice's own timing. Protobuf merges appended fields, so this adds one graph output."""
    data = open(model, 'rb').read()
    name, = set(re.findall(rb'[\w/.]*Ceil_output_0', data))
    field = lambda tag, body: bytes([tag, len(body)]) + body
    timed = f'{tmp}/voice.onnx'
    with open(timed, 'wb') as f:
        f.write(data + field(0x3A, field(0x62, field(0x0A, name))))
    return PiperVoice.load(timed, config_path=f'{model}.json')


def speak(voice, words, length):
    """Read the words with commas between them. Returns (audio, rate) for each, consonant and tail whole."""
    config = SynthesisConfig(length_scale=length, noise_scale=0.667, noise_w_scale=0.3)
    chunk, = voice.synthesize(f"[[{', '.join(words)}.]]", syn_config=config, include_alignments=True)
    x, rate = chunk.audio_float_array.astype(float), chunk.sample_rate
    spans, pos, start = [], 0, None
    for p in chunk.phoneme_alignments:
        if p.phoneme in ('^', '_', ' ', ',', '.', '$'):
            if start is not None and p.phoneme in (',', '.', '$'):
                spans.append((start, pos))
                start = None
        elif start is None:
            start = pos
        pos += int(p.num_samples)
    assert len(spans) == len(words), (words, len(spans))
    loud, high = smooth(x, rate // 200), smooth(bright(x, rate), rate // 300)
    out = []
    for i, (a, b) in enumerate(spans):
        first = max(a - int(0.045 * rate), spans[i - 1][1] if i else 0)
        limit = spans[i + 1][0] if i + 1 < len(spans) else len(x)
        peak = loud[a:b].max()
        heard = (high[first:b] > high[first:b].max() * 0.08) | (loud[first:b] > peak * 0.05)
        begin = first + int(np.argmax(heard))
        end = begin + int(np.argmax(loud[begin:b]))
        while end < limit - 1 and loud[end] > peak * 0.06:
            end += 1
        out.append((x[max(first, begin - int(0.004 * rate)):end], rate))
    return out


def ffmpeg(x, rate, filters, tmp):
    write(f'{tmp}/in.wav', x * 0.5 / abs(x).max(), rate)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', f'{tmp}/in.wav', '-af', filters,
                    '-ar', str(RATE), '-ac', '1', f'{tmp}/out.wav'], check=True)
    with wave.open(f'{tmp}/out.wav') as w:
        return np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(float) / 32768


def write(path, x, rate):
    with wave.open(path, 'w') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes((np.clip(x, -1, 1) * 32767).astype(np.int16).tobytes())


def finish(clip_id, x, rate, target, tmp):
    y = ffmpeg(x, rate, EQ, tmp)
    if target and len(y) / RATE > target:
        # Keep the consonant. Shorten the vowel without changing pitch, then let it fade.
        c = int(RATE * min(CONSONANT, target * 0.35))
        squeeze = min(1.7, max(1.0, (len(y) - c) / RATE / (target * 1.12 - c / RATE)))
        if squeeze > 1.02:
            z = ffmpeg(y, RATE, f'atempo={squeeze:.3f}', tmp)
            z *= abs(y).max() / abs(z).max()
            q, w, reach = int(c / squeeze), int(RATE * 0.008), RATE // 200
            head = y[c:c + w]
            fit = lambda o: float(np.dot(head, z[q + o:q + o + w]) / (np.linalg.norm(z[q + o:q + o + w]) + 1e-9))
            q += max(range(-min(reach, q), reach + 1), key=fit)
            mix = np.linspace(0, 1, w)
            y = np.r_[y[:c], head * (1 - mix) + z[q:q + w] * mix, z[q + w:]]
        y = y[:int(RATE * target)]
    n = min(len(y) // 3, int(RATE * (0.05 if target else 0.02)))
    y[-n:] *= np.cos(np.linspace(0, np.pi / 2, n))
    if clip_id in STOPS:
        n = int(RATE * 0.035)
        high = bright(y, RATE)
        loudest = max(rms(y[i:i + RATE // 25]) for i in range(0, max(1, len(y) - RATE // 25), 120))
        lift = min(9, max(0, -14 - 20 * np.log10(rms(high[:n]) / loudest)))
        shape = np.r_[np.ones(n - n // 3), np.linspace(1, 0, n // 3), np.zeros(len(y) - n)]
        y = y + high * (10 ** (lift / 20) - 1) * shape
    n = RATE // 1000
    y[:n] *= np.linspace(0, 1, n)
    y[-1] = 0
    active = y[abs(y) > abs(y).max() * 0.05]
    return y * min(0.24 / rms(active), 0.89 / abs(y).max())


def score(clip_id, take, target):
    """Prefer a clear consonant and a length that needs little squeezing."""
    x, rate = take
    length = len(x) / rate / target
    crisp = rms(bright(x, rate)[:int(0.035 * rate)]) / abs(x).max() if clip_id in STOPS else 0
    return 12 * crisp - 1.2 * max(0, length - 1.5) - 2 * max(0, 1 - length)


def main():
    model, out = sys.argv[1:3]
    os.makedirs(out, exist_ok=True)
    order = BEATS + [k for _, ids in SYLLABLES for k in ids if k]
    clips = {k: {} for k in order}
    with tempfile.TemporaryDirectory() as tmp:
        voice = load_with_timing(model, tmp)
        for size, target in SIZES.items():
            for words, ids in phrases(QUICK if target else NUMBERS):
                pool = {k: [] for k in ids if k}
                for length in {'full': (0.85,), 'short': (1.0, 0.9, 0.8, 0.7, 0.6), 'fast': (0.7, 0.6, 0.5, 0.4)}[size]:
                    for _ in range(2 if target else 1):
                        for k, take in zip(ids, speak(voice, words, length)):
                            if k:
                                pool[k].append(take)
                for k, takes in pool.items():
                    x, rate = max(takes, key=lambda t: score(k, t, target)) if target else takes[0]
                    clips[k][size] = finish(k, x, rate, target, tmp)
    audio, samples, at = [], [], 0
    for k in order:
        versions = []
        for size in SIZES:
            y = clips[k][size]
            versions.append({'start': round(at / RATE, 5), 'duration': round(len(y) / RATE, 5)})
            audio += [y, np.zeros(int(RATE * GAP))]
            at += len(y) + int(RATE * GAP)
        print(k.ljust(8), *[f"{round(v['duration'] * 1000)}ms" for v in versions])
        samples.append({'id': k, 'versions': sorted(versions, key=lambda v: -v['duration'])})
    write(f'{out}/voice.wav', np.concatenate(audio), RATE)
    with open(f'{out}/manifest.json', 'w') as f:
        json.dump({'version': 2, 'voice': 'Joe', 'file': 'voice.wav', 'samples': samples}, f, indent=2)
        f.write('\n')


if __name__ == '__main__':
    main()
