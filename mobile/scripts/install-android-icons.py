#!/usr/bin/env python3
"""把 assets/icon.png 装进安卓工程（cap add android 生成之后执行）。

仓库采用精简结构：android/ 原生工程不进仓库，由 GitHub Actions
（或本地 cap add android）现场生成，所以图标也要在生成后现场安装，
不能依赖已提交的 android 目录。

做的事：
- 旧式图标 ic_launcher.png / ic_launcher_round.png：各密度 48dp 基准，
  round 版加圆形遮罩。
- 自适应图标前景 ic_launcher_foreground.png：各密度 108dp 基准，
  源图是完整的 Q 版形象图（暖白底），整图缩进中央约 72% 安全区、
  四周透明，避免被系统圆形/圆角遮罩裁掉主体。
- 自适应图标背景：values/ic_launcher_background.xml 写源图四角
  平均底色（暖白，与前景图底色衔接），
  mipmap-anydpi-v26 的 ic_launcher.xml / ic_launcher_round.xml
  统一指向 @color/ic_launcher_background + @mipmap/ic_launcher_foreground，
  并删掉模板默认的矢量背景/前景（drawable 下的网格与机器人图），免得混用。

需要 Pillow。用法：python3 scripts/install-android-icons.py
"""
import os
import sys

from PIL import Image, ImageDraw

MOBILE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SRC = os.path.join(MOBILE_DIR, "assets", "icon.png")
RES = os.path.join(MOBILE_DIR, "android", "app", "src", "main", "res")
FG_SCALE = 0.72    # 自适应前景整图占画布比例（安全区）

# 密度目录 -> (旧式图标 px, 自适应前景 px)
DENSITIES = {
    "mipmap-mdpi": (48, 108),
    "mipmap-hdpi": (72, 162),
    "mipmap-xhdpi": (96, 216),
    "mipmap-xxhdpi": (144, 324),
    "mipmap-xxxhdpi": (192, 432),
}


def round_masked(img):
    """给方形图加圆形遮罩（ic_launcher_round 用）。"""
    size = img.size[0]
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, size - 1, size - 1), fill=255)
    out = img.convert("RGBA")
    out.putalpha(mask)
    return out


def foreground_from(src):
    """自适应图标前景：完整形象图整图缩进中央约 72% 安全区。

    源图是暖白底的完整 Q 版形象，不做抠图；整图缩放后居中贴到
    透明画布上，背景层用与源图底色接近的暖白色，遮罩裁切时
    只裁到四周的暖白边，主体完整保留。
    """
    img = src.convert("RGBA")
    w, h = img.size
    target = int(min(w, h) * FG_SCALE)
    content = img.resize((target, target), Image.LANCZOS)
    # 源图底色是暖白渐变、非纯色：把前景四边羽化渐隐，
    # 与背景层暖白色融合，避免出现方形接缝。
    feather = max(4, int(target * 0.04))
    mask = Image.new("L", (target, target), 255)
    mpx = mask.load()
    for y in range(target):
        for x in range(target):
            d = min(x, y, target - 1 - x, target - 1 - y)
            if d < feather:
                mpx[x, y] = int(255 * d / feather)
    content.putalpha(mask)
    canvas = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    canvas.alpha_composite(content, ((w - target) // 2, (h - target) // 2))
    return canvas


def main():
    if not os.path.isdir(RES):
        print(f"错误：找不到 {RES}，请先 npx cap add android 生成安卓工程",
              file=sys.stderr)
        return 1
    if not os.path.exists(SRC):
        print(f"错误：找不到图标源图 {SRC}", file=sys.stderr)
        return 1

    src = Image.open(SRC).convert("RGB")
    fg = foreground_from(src)
    # 自适应背景色：取源图四角平均色，与前景图底色衔接
    w, h = src.size
    corners = [src.getpixel(pt) for pt in
               ((0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1))]
    bg = tuple(sum(c[i] for c in corners) // 4 for i in range(3))
    bg_hex = "#%02X%02X%02X" % bg

    for folder, (legacy_px, fg_px) in DENSITIES.items():
        out_dir = os.path.join(RES, folder)
        os.makedirs(out_dir, exist_ok=True)
        src.resize((legacy_px, legacy_px), Image.LANCZOS).save(
            os.path.join(out_dir, "ic_launcher.png"))
        round_masked(src.resize((legacy_px, legacy_px), Image.LANCZOS)).save(
            os.path.join(out_dir, "ic_launcher_round.png"))
        fg.resize((fg_px, fg_px), Image.LANCZOS).save(
            os.path.join(out_dir, "ic_launcher_foreground.png"))

    # 自适应图标背景色：暖白（与源图底色衔接）
    values_dir = os.path.join(RES, "values")
    os.makedirs(values_dir, exist_ok=True)
    with open(os.path.join(values_dir, "ic_launcher_background.xml"), "w",
              encoding="utf-8") as f:
        f.write('<?xml version="1.0" encoding="utf-8"?>\n'
                "<resources>\n"
                f'    <color name="ic_launcher_background">{bg_hex}</color>\n'
                "</resources>\n")

    # 自适应图标定义：背景用上面的颜色，前景用缩进安全区的形象图
    anydpi_dir = os.path.join(RES, "mipmap-anydpi-v26")
    os.makedirs(anydpi_dir, exist_ok=True)
    adaptive = ('<?xml version="1.0" encoding="utf-8"?>\n'
                '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
                '    <background android:drawable="@color/ic_launcher_background"/>\n'
                '    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n'
                "</adaptive-icon>\n")
    for name in ("ic_launcher.xml", "ic_launcher_round.xml"):
        with open(os.path.join(anydpi_dir, name), "w", encoding="utf-8") as f:
            f.write(adaptive)

    # 删掉模板默认矢量图，避免和新图标混用（不存在也不报错）
    for rel in ("drawable/ic_launcher_background.xml",
                "drawable-v24/ic_launcher_foreground.xml"):
        path = os.path.join(RES, rel)
        if os.path.exists(path):
            os.remove(path)

    print(f"已把 assets/icon.png 装进安卓工程（{len(DENSITIES)} 个密度，"
          f"自适应背景 {bg_hex}）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
