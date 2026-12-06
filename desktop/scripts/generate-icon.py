from pathlib import Path
from PIL import Image

assets = Path(__file__).resolve().parents[1] / "assets"
source = assets / "minin.png"
target = assets / "minin.ico"
Image.open(source).convert("RGBA").save(
    target,
    format="ICO",
    sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
)
print(f"Generated {target}")
