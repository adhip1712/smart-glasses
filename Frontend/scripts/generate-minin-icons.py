from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter
import math

ROOT = Path(__file__).resolve().parents[1]
ANDROID_RES = ROOT / "android" / "app" / "src" / "main" / "res"
logo = Image.open(ROOT / "Public" / "minin-wordmark.png").convert("RGBA")
bbox = logo.getchannel("A").getbbox()
if not bbox:
    raise SystemExit("Minin wordmark has no visible pixels")
logo = logo.crop(bbox)

def fit_logo(max_width: int, max_height: int) -> Image.Image:
    ratio = min(max_width / logo.width, max_height / logo.height)
    size = (max(1, round(logo.width * ratio)), max(1, round(logo.height * ratio)))
    return logo.resize(size, Image.Resampling.LANCZOS)

def make_background(size: int) -> Image.Image:
    img = Image.new("RGB", (size, size), (4, 8, 6))
    px = img.load()
    center = (size * 0.5, size * 0.48)
    radius = size * 0.74
    for y in range(size):
        for x in range(size):
            d = math.sqrt((x-center[0])**2 + (y-center[1])**2) / radius
            glow = max(0.0, 1.0 - d) ** 2
            px[x, y] = (
                int(4 + 4 * glow),
                int(8 + 36 * glow),
                int(6 + 20 * glow),
            )
    draw = ImageDraw.Draw(img)
    inset = int(size * 0.055)
    draw.rounded_rectangle(
        (inset, inset, size-inset, size-inset),
        radius=int(size * 0.22),
        outline=(25, 75, 49),
        width=max(1, size // 256),
    )
    return img.convert("RGBA")

def make_foreground(size: int) -> Image.Image:
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    mark = fit_logo(int(size * 0.69), int(size * 0.34))
    x = (size - mark.width) // 2
    y = (size - mark.height) // 2
    alpha = mark.getchannel("A")
    glow = Image.new("RGBA", mark.size, (35, 180, 110, 0))
    glow.putalpha(alpha.filter(ImageFilter.GaussianBlur(max(1, size // 72))).point(lambda p: int(p * 0.20)))
    canvas.alpha_composite(glow, (x, y))
    canvas.alpha_composite(mark, (x, y))
    return canvas

# Web/shared app icon.
base = make_background(1024)
base.alpha_composite(make_foreground(1024))
base.convert("RGB").save(ROOT / "Public" / "minin-app-icon.png", quality=95)

# Adaptive-icon foreground resources: Android's 108dp canvas at each density.
for density, px in {"mdpi":108, "hdpi":162, "xhdpi":216, "xxhdpi":324, "xxxhdpi":432}.items():
    folder = ANDROID_RES / f"mipmap-{density}"
    folder.mkdir(parents=True, exist_ok=True)
    make_foreground(px).save(folder / "ic_launcher_foreground.png")

# Legacy raster icons and round variants.
for density, px in {"mdpi":48, "hdpi":72, "xhdpi":96, "xxhdpi":144, "xxxhdpi":192}.items():
    folder = ANDROID_RES / f"mipmap-{density}"
    folder.mkdir(parents=True, exist_ok=True)
    icon = base.resize((px, px), Image.Resampling.LANCZOS)
    icon.save(folder / "ic_launcher.png")
    icon.save(folder / "ic_launcher_round.png")

adaptive = '''<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
'''
for name in ("ic_launcher.xml", "ic_launcher_round.xml"):
    folder = ANDROID_RES / "mipmap-anydpi-v26"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / name).write_text(adaptive, encoding="utf-8")

values = ANDROID_RES / "values"
values.mkdir(parents=True, exist_ok=True)
(values / "ic_launcher_background.xml").write_text(
    '<?xml version="1.0" encoding="utf-8"?>\n<resources><color name="ic_launcher_background">#040806</color></resources>\n',
    encoding="utf-8",
)
print("Generated Minin adaptive, legacy, round, and shared app icons.")
