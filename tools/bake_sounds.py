"""
Bake the recorded sound samples the game plays (public/sounds/*.mp3) from the Versilian
Community Sample Library (VCSL, CC0: https://github.com/sgossner/VCSL).

    git clone https://github.com/sgossner/VCSL /path/to/VCSL
    python3 tools/bake_sounds.py /path/to/VCSL

Each take is cut to a short piece, faded in and out so nothing clicks, low-passed so nothing is
sharp, made mono, set to a common peak level and saved as a small MP3 (every browser plays MP3).
Several takes per sound, so repeats never sound the same. Needs numpy and ffmpeg.
"""
import json, os, subprocess, sys
import numpy as np

SR = 44100
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "sounds")

def load(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-f", "f32le", "-ac", "1", "-ar", str(SR), "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).copy()

def lowpass(x, hz):
    # gentle one-pole low-pass, run twice (12 dB/octave)
    a = np.exp(-2 * np.pi * hz / SR)
    for _ in range(2):
        y = np.empty_like(x); acc = 0.0
        for i in range(len(x)):  # short clips: plain loop is fine
            acc = (1 - a) * x[i] + a * acc
            y[i] = acc
        x = y
    return x

def take(x, start, length, fade_in=0.008, fade_out=0.25, lp=6000, peak=0.5):
    """A piece of x: `length` seconds from `start` (or from the first loud moment if start is None)."""
    if start is None:
        lvl = np.abs(x); first = int(np.argmax(lvl > lvl.max() * 0.08))
        s = max(0, first - int(0.004 * SR))
    else:
        s = int(start * SR)
    y = x[s : s + int(length * SR)].astype(np.float64)
    if lp: y = lowpass(y, lp)
    y -= y.mean()
    n_in = max(1, min(int(fade_in * SR), len(y) // 4)); n_out = max(1, min(int(fade_out * SR), len(y) // 2))
    y[:n_in] *= np.linspace(0, 1, n_in)
    y[-n_out:] *= np.linspace(1, 0, n_out) ** 2  # eases out
    m = np.abs(y).max()
    return (y * (peak / m) if m > 0 else y).astype(np.float32)

def save(name, y):
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, name + ".mp3")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-", "-c:a", "libmp3lame", "-b:a", "80k", "-map_metadata", "-1", path], input=y.tobytes(), check=True)
    return os.path.basename(path)

def main(vcsl):
    P = lambda *p: os.path.join(vcsl, *p)
    made = {}  # sound set -> [(file, source)]
    def add(sset, name, y, src):
        made.setdefault(sset, []).append({"file": save(name, y), "source": src})

    # Rock breaking: pebbles rolling in an ocean drum, and big shaker hits (crumbling gravel)
    ocean = "Membranophones/Other Membranophones/Ocean Drum"
    cuts = [("OceanDrum_Sus_2_Mid.wav", 2.0), ("OceanDrum_Sus_2_Mid.wav", 7.5), ("OceanDrum_Sus_3_Mid.wav", 3.0),
            ("OceanDrum_Sus_3_Mid.wav", 11.0), ("OceanDrum_Sus_1_Mid.wav", 9.0), ("OceanDrum_Sus_1_Mid.wav", 21.0)]
    for i, (f, s) in enumerate(cuts):
        add("rocks", f"rocks_{i}", take(load(P(ocean, f)), s, 0.6, fade_in=0.012, fade_out=0.4, lp=4500, peak=0.5), f"{ocean}/{f} (from {s:.1f} s)")
    shaker = "Idiophones/Struck Idiophones/Shaker, Large"
    for i, f in enumerate(["LShaker_Hit_rr1_Mid.wav", "LShaker_Hit_rr2_Mid.wav", "LShaker_Shake1D_rr2_Mid.wav", "LShaker_Shake1D_rr3_Mid.wav"]):
        add("rocks", f"rocks_{len(cuts) + i}", take(load(P(shaker, f)), None, 0.5, lp=4000, peak=0.5), f"{shaker}/{f}")

    # Bumping into a rock or a station: soft bass drum and muted frame drum hits
    bd = "Membranophones/Struck Membranophones/Bass Drum 2"
    for i, f in enumerate(["bassdrum_hit_pp1.wav", "bassdrum_hit_pp2.wav", "bassdrum_hit_mp1.wav", "bassdrum_hit_mp2.wav"]):
        add("thud", f"thud_{i}", take(load(P(bd, f)), None, 0.9, lp=2500, peak=0.6, fade_out=0.5), f"{bd}/{f}")
    fd = "Membranophones/Struck Membranophones/Frame Drum"
    for i, f in enumerate(["HDrumL_HitMuted_v2_rr1_Sum.wav", "HDrumL_HitMuted_v2_rr2_Sum.wav", "HDrumL_HitMuted_v3_rr1_Sum.wav"]):
        add("thud", f"thud_{4 + i}", take(load(P(fd, f)), None, 0.45, lp=2500, peak=0.6, fade_out=0.3), f"{fd}/{f}")

    # A saucer going by: the glassy hum of rubbed wine glasses
    wg = "Idiophones/Friction Idiophones/Wine Glasses/Sustains/Slow"
    for i, (f, s) in enumerate([("glass1_D#4_Slow_1_Main.wav", 6.0), ("glass2_F#4_Slow_1_Main.wav", 5.0), ("glass3_A#4_Slow_1_Main.wav", 4.0), ("glass4_D5_Slow_2_Main.wav", 3.0)]):
        add("glass", f"glass_{i}", take(load(P(wg, f)), s, 1.3, fade_in=0.35, fade_out=0.55, lp=3500, peak=0.5), f"{wg}/{f} (from {s:.1f} s)")

    # A saucer zapping a rock far away: a quick, soft shaker swish
    ss = "Idiophones/Struck Idiophones/Shaker, Small"
    for i, f in enumerate(["Mid_ShakerDouble_Down_rr1.wav", "Mid_ShakerDouble_Down_rr2.wav", "Mid_ShakerDouble_Up_rr1.wav", "Mid_ShakerDouble_Up_rr2.wav", "Mid_Shaker_Slap_rr1.wav", "Mid_Shaker_Slap_rr2.wav"]):
        add("swish", f"swish_{i}", take(load(P(ss, f)), None, 0.3, fade_out=0.12, lp=4500, peak=0.45), f"{ss}/{f}")

    # Start, pause, best score: hand chimes (tuned, so these keep their pitch)
    hc = "Idiophones/Struck Idiophones/Hand Chimes"
    for note in ["D4", "F#4", "A4", "D5"]:
        f = f"sus_{note}_r01_main.wav"
        add("chime_" + note.replace("#", "s"), "chime_" + note.replace("#", "s"), take(load(P(hc, f)), None, 1.3, fade_out=0.7, lp=6000, peak=0.5), f"{hc}/{f}")

    with open(os.path.join(OUT, "manifest.json"), "w") as fh:
        json.dump({k: [e["file"] for e in v] for k, v in made.items()}, fh, indent=1)
    with open(os.path.join(OUT, "CREDITS.md"), "w") as fh:
        fh.write("# Sound credits\n\nEvery recorded sound here is cut from the **Versilian Community Sample Library (VCSL)** by\n"
                 "Versilian Studios LLC, <https://github.com/sgossner/VCSL>, released under **CC0 1.0** (public\n"
                 "domain; no credit is required, but it is given gladly). The pieces were cut, faded, low-passed,\n"
                 "made mono and levelled by `tools/bake_sounds.py`.\n\n| File | Cut from (VCSL path) |\n| --- | --- |\n")
        for v in made.values():
            for e in v:
                fh.write(f"| {e['file']} | {e['source']} |\n")
    total = sum(os.path.getsize(os.path.join(OUT, e["file"])) for v in made.values() for e in v)
    print(f"{sum(len(v) for v in made.values())} files, {total/1024:.0f} KB")

if __name__ == "__main__":
    main(sys.argv[1])
