from pathlib import Path
from PIL import Image, ImageDraw

# Minin's standalone mark: a single handwritten M, pearl white with a
# light-green edge. The canvas remains transparent for Windows app icons.
assets = Path(__file__).resolve().parents[1] / "assets"
assets.mkdir(parents=True, exist_ok=True)
size = 512

def bezier(p0, p1, p2, p3, steps=180):
    points = []
    for index in range(steps + 1):
        t = index / steps
        u = 1 - t
        x = u**3*p0[0] + 3*u*u*t*p1[0] + 3*u*t*t*p2[0] + t**3*p3[0]
        y = u**3*p0[1] + 3*u*u*t*p1[1] + 3*u*t*t*p2[1] + t**3*p3[1]
        points.append((round(x), round(y)))
    return points

segments = [
    ((92, 388), (110, 286), (146, 144), (197, 135)),
    ((197, 135), (246, 127), (235, 337), (277, 346)),
    ((277, 346), (320, 354), (349, 161), (397, 156)),
    ((397, 156), (445, 151), (430, 350), (468, 360)),
]
path = []
for segment in segments:
    curve = bezier(*segment)
    path.extend(curve if not path else curve[1:])

image = Image.new("RGBA", (size, size), (0, 0, 0, 0))
draw = ImageDraw.Draw(image)
draw.line(path, fill=(137, 238, 157, 255), width=58, joint="curve")
draw.line(path, fill=(250, 250, 248, 255), width=42, joint="curve")
for x, y in (path[0], path[-1]):
    draw.ellipse((x-29, y-29, x+29, y+29), fill=(137, 238, 157, 255))
    draw.ellipse((x-21, y-21, x+21, y+21), fill=(250, 250, 248, 255))

bounds = image.getbbox()
cropped = image.crop(bounds)
side = max(cropped.size) + 46
canvas = Image.new("RGBA", (side, side), (0, 0, 0, 0))
canvas.alpha_composite(cropped, ((side-cropped.width)//2, (side-cropped.height)//2))
symbol = canvas.resize((256, 256), Image.Resampling.LANCZOS)

png = assets / "minin.png"
ico = assets / "minin.ico"
symbol.save(png, optimize=True)
symbol.save(ico, format="ICO", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print(f"Generated transparent Minin symbol: {png} and {ico}")
