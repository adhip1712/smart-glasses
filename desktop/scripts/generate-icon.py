from pathlib import Path
from io import BytesIO
from urllib.request import Request, urlopen

from PIL import Image, ImageDraw, ImageFont

# Use the complete Minin cursive wordmark, not a standalone M or legacy brand mark.
# The output is RGBA with a fully transparent canvas.
assets = Path(__file__).resolve().parents[1] / "assets"
assets.mkdir(parents=True, exist_ok=True)
size = 512

font = None
font_candidates = [
    Path("C:/Windows/Fonts/segoesc.ttf"),
    Path("C:/Windows/Fonts/segoescb.ttf"),
]
for candidate in font_candidates:
    if candidate.exists():
        try:
            font = ImageFont.truetype(str(candidate), 184)
            break
        except OSError:
            pass

if font is None:
    try:
        request = Request(
            "https://raw.githubusercontent.com/google/fonts/main/ofl/yellowtail/Yellowtail-Regular.ttf",
            headers={"User-Agent": "Minin-Desktop-Icon-Builder"},
        )
        with urlopen(request, timeout=20) as response:
            font = ImageFont.truetype(BytesIO(response.read()), 184)
    except Exception:
        font = ImageFont.truetype("C:/Windows/Fonts/ariali.ttf", 184)

canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
draw = ImageDraw.Draw(canvas)
wordmark = "Minin"
bbox = draw.textbbox((0, 0), wordmark, font=font, stroke_width=5)
text_width = bbox[2] - bbox[0]
text_height = bbox[3] - bbox[1]
scale = min(1.0, 430 / max(text_width, 1), 260 / max(text_height, 1))
if scale < 1.0:
    font = ImageFont.truetype(getattr(font, "path", "C:/Windows/Fonts/ariali.ttf"), max(40, int(184 * scale)))
    bbox = draw.textbbox((0, 0), wordmark, font=font, stroke_width=4)
    text_width = bbox[2] - bbox[0]
    text_height = bbox[3] - bbox[1]

x = (size - text_width) // 2 - bbox[0]
y = (size - text_height) // 2 - bbox[1]
draw.text((x, y), wordmark, font=font, fill=(250, 250, 248, 255),
          stroke_width=4, stroke_fill=(137, 238, 157, 255))

png = assets / "minin.png"
ico = assets / "minin.ico"
canvas.resize((256, 256), Image.Resampling.LANCZOS).save(png, optimize=True)
canvas.save(ico, format="ICO", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print(f"Generated transparent full Minin wordmark icon: {png} and {ico}")
