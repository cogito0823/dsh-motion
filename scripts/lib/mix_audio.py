#!/usr/bin/env python3
"""把逐句人声、可选音乐铺底、可选音效 stem 合成 48 kHz 立体声母带。

人声按 timing.json 的 start 放置；音乐自动对齐人声电平，
并在人声出现时只压中高频（保留低频）；音效 stem 原样叠加、不参与 ducking。
最后写 24-bit WAV。

用法：
  python mix_audio.py --timing audio/edge/timing.json --out audio/premaster.wav \
    --music audio/bed.wav --sfx audio/sfx/stem.wav --duck 0.35
  python mix_audio.py --duration 15 --music audio/bed.wav --sfx audio/sfx/stem.wav --out audio/premaster.wav
"""
from __future__ import annotations

import argparse
import json
import math
import os
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np

SR = 48_000

# 与 JS 侧一致：MOTION_FFMPEG 显式覆盖优先，否则用 PATH 里的 ffmpeg。
FFMPEG = os.environ.get("MOTION_FFMPEG") or "ffmpeg"


def decode(path: Path, channels: int) -> np.ndarray:
    command = [
        FFMPEG, "-v", "error", "-i", str(path),
        "-f", "f32le", "-ac", str(channels), "-ar", str(SR), "-",
    ]
    raw = subprocess.run(command, check=True, stdout=subprocess.PIPE).stdout
    data = np.frombuffer(raw, dtype="<f4").astype(np.float64)
    if channels == 1:
        return data
    return data.reshape(-1, channels)


def write_wav24(path: Path, stereo: np.ndarray) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    stereo = np.clip(stereo, -1.0, 1.0)
    ints = np.round(stereo * 8_388_607.0).astype("<i4")
    raw = ints.view(np.uint8).reshape(-1, 4)[:, :3].tobytes()
    with wave.open(str(path), "wb") as wav:
        wav.setnchannels(2)
        wav.setsampwidth(3)
        wav.setframerate(SR)
        wav.writeframes(raw)


def rms(x: np.ndarray) -> float:
    return float(np.sqrt(np.mean(np.square(x)))) if x.size else 0.0


def db(x: np.ndarray) -> float:
    value = rms(x)
    return round(20.0 * math.log10(max(value, 1e-9)), 1)


def gap_report(mix: np.ndarray, voice: np.ndarray, lines: list[dict], duration: float, min_gap: float = 0.15) -> list[dict]:
    """旁白间隙的 mix/voice 电平；用于判断音乐床是否“掉空”。"""
    speech = sorted(
        (max(0.0, float(line["start"])), min(duration, float(line.get("end") or line.get("audioEnd") or line["start"])))
        for line in lines
    )
    spans: list[tuple[float, float, str]] = []
    cursor = 0.0
    for index, (start, end) in enumerate(speech):
        if start - cursor >= min_gap:
            spans.append((cursor, start, "lead" if index == 0 else "between"))
        cursor = max(cursor, end)
    if duration - cursor >= min_gap:
        spans.append((cursor, duration, "tail"))

    gaps = []
    for start, end, kind in spans[:50]:
        a = int(round(start * SR))
        b = int(round(end * SR))
        if b <= a:
            continue
        segment = mix[a:b]
        voice_segment = voice[a:b]
        gaps.append({
            "kind": kind,
            "from": round(start, 3),
            "to": round(end, 3),
            "duration": round(end - start, 3),
            "mixDb": db(segment),
            "voiceDb": db(voice_segment),
        })
    return gaps


def fir_lowpass(x: np.ndarray, cutoff: float, taps: int = 129) -> np.ndarray:
    n = np.arange(taps) - (taps - 1) / 2
    kernel = np.sinc(2.0 * cutoff / SR * n) * np.hamming(taps)
    kernel /= kernel.sum()
    if x.ndim == 1:
        return np.convolve(x, kernel, mode="same")
    return np.column_stack([
        np.convolve(x[:, channel], kernel, mode="same")
        for channel in range(x.shape[1])
    ])


def smooth_envelope(x: np.ndarray, attack: float = 0.015, release: float = 0.25) -> np.ndarray:
    attack_coeff = math.exp(-1.0 / (SR * attack))
    release_coeff = math.exp(-1.0 / (SR * release))
    envelope = np.empty_like(x)
    level = 0.0
    for index, value in enumerate(np.abs(x)):
        coeff = attack_coeff if value > level else release_coeff
        level = (1.0 - coeff) * value + coeff * level
        envelope[index] = level
    return envelope


def fit_music(
    music: np.ndarray,
    length: int,
    loop: bool = True,
    seek: float = 0.0,
    delay: float = 0.0,
    duration: float | None = None,
) -> np.ndarray:
    """音乐床：seek 是曲内入点，delay 是时间线延后入场；短了按 loop 决定循环或补静音。"""
    seek_n = max(0, min(len(music), int(round(seek * SR))))
    tail = music[seek_n:]
    if duration is not None and duration > 0:
        tail = tail[: max(0, int(round(duration * SR)))]
    if len(tail) == 0:
        return np.zeros((length, 2), dtype=np.float64)

    offset = max(0, min(length, int(round(delay * SR))))
    body_len = length - offset
    if body_len <= 0:
        return np.zeros((length, 2), dtype=np.float64)
    if len(tail) >= body_len:
        body = tail[:body_len].copy()
    elif loop:
        repeats = math.ceil(body_len / len(tail))
        body = np.tile(tail, (repeats, 1))[:body_len]
    else:
        body = np.vstack([tail, np.zeros((body_len - len(tail), tail.shape[1]))])
    out = np.zeros((length, 2), dtype=np.float64)
    out[offset:] = body
    return out


def apply_fade(music: np.ndarray, fade_in: float, fade_out: float, offset: float = 0.0) -> np.ndarray:
    """淡入从音乐实际入场点开始，而不是从 0s 开始。"""
    n = len(music)
    start = max(0, min(n, int(round(offset * SR))))
    if fade_in > 0 and start < n:
        k = min(n - start, int(round(fade_in * SR)))
        if k:
            music[start:start + k] *= np.linspace(0.0, 1.0, k)[:, None] ** 0.7
    if fade_out > 0:
        k = min(n, int(round(fade_out * SR)))
        if k:
            music[-k:] *= np.linspace(1.0, 0.0, k)[:, None] ** 0.7
    return music


def fit_stem(stem: np.ndarray, length: int) -> np.ndarray:
    """音效 stem：短了补静音，绝不循环（循环会把音效变成节拍器）。"""
    if len(stem) >= length:
        return stem[:length].copy()
    pad = np.zeros((length - len(stem), stem.shape[1]), dtype=stem.dtype)
    return np.vstack([stem, pad])


def main() -> None:
    parser = argparse.ArgumentParser(description="旁白人声 + 音乐 + 音效混音")
    parser.add_argument("--timing", default="", help="旁白 timing.json；无旁白时省略并给 --duration")
    parser.add_argument("--out", required=True, help="输出 premaster WAV")
    parser.add_argument("--music", default="", help="可选音乐 WAV/MP3")
    parser.add_argument("--sfx", default="", help="可选音效 stem WAV（sfx.mjs 产出）")
    parser.add_argument("--music-gain-db", type=float, default=None, help="音乐叠加增益 dB；不给则自动对齐人声电平")
    parser.add_argument("--music-loop", type=int, default=1, help="1=短了循环铺满，0=补静音（默认 1）")
    parser.add_argument("--music-seek", "--music-start", dest="music_seek", type=float, default=0.0, help="曲内入点（秒；旧 --music-start 同义）")
    parser.add_argument("--music-delay", type=float, default=0.0, help="时间线延后入场（秒）")
    parser.add_argument("--music-duration", type=float, default=0.0, help="只取曲内这么长（秒；0=整段）")
    parser.add_argument("--music-fade-in", type=float, default=0.0, help="音乐淡入（秒）")
    parser.add_argument("--music-fade-out", type=float, default=0.0, help="音乐淡出（秒）")
    parser.add_argument("--duck", type=float, default=0.35, help="人声期间中高频压低比例，0–0.8")
    parser.add_argument("--music-db", type=float, default=-18.0, help="音乐 RMS 相对人声 RMS 的 dB")
    parser.add_argument("--duration", type=float, default=0.0)
    parser.add_argument("--gap-min-db", type=float, default=-40.0, help="音乐有铺底时，间隙低于该 dB 告警")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()

    timing_path = None
    timing = None
    lines: list[dict] = []
    if args.timing:
        timing_path = Path(args.timing).resolve()
        timing = json.loads(timing_path.read_text(encoding="utf-8"))
        lines = timing.get("lines") or []
        if not lines:
            raise SystemExit(f"{timing_path} 里没有 lines")

    duration = args.duration or float((timing or {}).get("duration") or 0)
    if not duration:
        if not lines:
            raise SystemExit("没有旁白时必须给 --duration（成片时长）")
        duration = max(float(line.get("audioEnd") or line["end"]) for line in lines) + 0.5
    if not args.timing and not args.music and not args.sfx:
        raise SystemExit("没有可混的内容：需要 --timing / --music / --sfx 至少一个")
    length = int(round(duration * SR))

    voice = np.zeros(length, dtype=np.float64)
    stems_dir = timing_path.parent if timing_path else None
    warnings: list[str] = []
    used = 0
    for line in lines:
        stem = stems_dir / f"l{line['id']}.mp3"
        if not stem.exists():
            raise SystemExit(f"缺少人声文件: {stem}")
        segment = decode(stem, 1)
        peak = float(np.max(np.abs(segment))) if segment.size else 0.0
        if peak > 0:
            segment = segment / peak * 0.8
        fade = min(len(segment), int(0.008 * SR))
        if fade:
            ramp = np.linspace(0.0, 1.0, fade)
            segment[:fade] *= ramp ** 2
            segment[-fade:] *= (ramp[::-1]) ** 2
        start = max(0, int(round(float(line["start"]) * SR)))
        if start >= length:
            warnings.append(f"L{line['id']} 起点 {line['start']}s 超出成片时长")
            continue
        stop = min(length, start + len(segment))
        voice[start:stop] += segment[: stop - start]
        used += 1

    music = np.zeros((length, 2), dtype=np.float64)
    music_rms = 0.0
    if args.music:
        source = Path(args.music).resolve()
        if not source.exists():
            raise SystemExit(f"找不到音乐: {source}")
        delay = max(0.0, args.music_delay)
        music = fit_music(
            decode(source, 2), length,
            loop=bool(args.music_loop),
            seek=max(0.0, args.music_seek),
            delay=delay,
            duration=max(0.0, args.music_duration) or None,
        )
        music = apply_fade(
            music, max(0.0, args.music_fade_in), max(0.0, args.music_fade_out), offset=delay,
        )
        delay_samples = max(0, min(length, int(round(delay * SR))))
        music_rms = rms(music[delay_samples:])
        if music_rms <= 1e-9:
            warnings.append(
                "音乐轨为空：检查 bgm.seek / bgm.delay / bgm.duration 是否超过素材长度，"
                "或素材本身是否静音"
            )
        if args.music_gain_db is not None:
            music *= 10 ** (args.music_gain_db / 20.0)
        else:
            voice_rms = rms(voice)
            if music_rms > 0 and voice_rms > 0:
                target = voice_rms * 10 ** (args.music_db / 20.0)
                music *= target / music_rms
        music_rms = rms(music)
        duck = min(0.8, max(0.0, args.duck))
        envelope = smooth_envelope(voice)
        peak = float(np.max(envelope)) if envelope.size else 0.0
        if peak > 0:
            envelope /= peak
        low = fir_lowpass(music, 260.0)
        high = music - low
        music = low + high * (1.0 - duck * envelope[:, None])

    sfx = np.zeros((length, 2), dtype=np.float64)
    sfx_rms = 0.0
    if args.sfx:
        sfx_path = Path(args.sfx).resolve()
        if not sfx_path.exists():
            raise SystemExit(f"找不到音效 stem: {sfx_path}")
        sfx = fit_stem(decode(sfx_path, 2), length)
        sfx_rms = rms(sfx)

    mix = voice[:, None] + music + sfx
    fade_in = min(length, int(0.25 * SR))
    fade_out = min(length, int(0.45 * SR))
    if fade_in:
        mix[:fade_in] *= np.linspace(0.0, 1.0, fade_in)[:, None] ** 0.6
    if fade_out:
        mix[-fade_out:] *= np.linspace(1.0, 0.0, fade_out)[:, None] ** 0.7
    peak = float(np.max(np.abs(mix))) if mix.size else 0.0
    if peak > 0:
        mix = mix / peak * 0.72

    out = Path(args.out).resolve()
    write_wav24(out, mix)

    gaps = gap_report(mix, voice, lines, duration)
    gap_warnings = []
    if args.music:
        for gap in gaps:
            if gap["mixDb"] < args.gap_min_db:
                gap_warnings.append(
                    f"间隙 {gap['from']:.2f}–{gap['to']:.2f}s 只有 {gap['mixDb']} dB，"
                    f"低于 {args.gap_min_db} dB；音乐床可能听感掉空"
                )

    summary = {
        "ok": True,
        "duration": duration,
        "stems": used,
        "voiceRms": round(rms(voice), 6),
        "musicRms": round(music_rms, 6),
        "musicGainDb": args.music_gain_db,
        "musicSeek": args.music_seek,
        "musicDelay": args.music_delay,
        "musicDuration": args.music_duration or None,
        "musicStart": args.music_seek,
        "musicLoop": bool(args.music_loop),
        "sfx": str(Path(args.sfx).resolve()) if args.sfx else None,
        "sfxRms": round(sfx_rms, 6),
        "duck": args.duck,
        "gaps": gaps,
        "gapWarnings": gap_warnings,
        "warnings": warnings,
        "out": str(out),
    }
    if args.json:
        print(json.dumps(summary, ensure_ascii=False))
    else:
        print(f"premaster {out}  {duration:.2f}s  stems={used}  voiceRMS={summary['voiceRms']:.4f}")
        for warning in warnings:
            print(f"warn {warning}", file=sys.stderr)


if __name__ == "__main__":
    main()
