#!/usr/bin/env python3
"""终端 ASCII 二维码 + 高清 PNG 二维码生成脚本（generate_qr.py）

优先使用第三方 `qrcode` 库；未安装时自动回退至内置纯 Python QR 码编码器（ISO/IEC 18004
Byte 模式，ECC-M，支持 Version 1–10，最多容纳 213 字节 URL），并可用 Pillow 输出高清 PNG。
"""

import argparse
from pathlib import Path

# ---------------------------------------------------------------------------
# 内置纯 Python QR Code 编码器（ECC Level M, Byte Mode, Versions 1..10）
# ---------------------------------------------------------------------------
# (version, total_codewords, ec_per_block, blocks_group1, data_cw_g1, blocks_group2, data_cw_g2, align_coords)
QR_SPECS_M = [
    (1, 26, 10, 1, 16, 0, 0, []),
    (2, 44, 16, 1, 28, 0, 0, [6, 18]),
    (3, 70, 26, 1, 44, 0, 0, [6, 22]),
    (4, 100, 18, 2, 32, 0, 0, [6, 26]),
    (5, 134, 24, 2, 43, 0, 0, [6, 30]),
    (6, 172, 16, 4, 27, 0, 0, [6, 34]),
    (7, 196, 18, 4, 31, 0, 0, [6, 22, 38]),
    (8, 242, 22, 2, 38, 2, 39, [6, 24, 42]),
    (9, 292, 22, 3, 36, 2, 37, [6, 26, 46]),
    (10, 346, 26, 4, 43, 1, 44, [6, 28, 50]),
]

# GF(256) with primitive polynomial 0x11D
GF_EXP = [0] * 512
GF_LOG = [0] * 256
_x = 1
for _i in range(255):
    GF_EXP[_i] = _x
    GF_LOG[_x] = _i
    _x <<= 1
    if _x & 0x100:
        _x ^= 0x11D
for _i in range(255, 512):
    GF_EXP[_i] = GF_EXP[_i - 255]


def gf_mul(a: int, b: int) -> int:
    if a == 0 or b == 0:
        return 0
    return GF_EXP[GF_LOG[a] + GF_LOG[b]]


def rs_generator_poly(deg: int) -> list[int]:
    poly = [1]
    for i in range(deg):
        nxt = [0] * (len(poly) + 1)
        root = GF_EXP[i]
        for j, coef in enumerate(poly):
            nxt[j] ^= coef
            nxt[j + 1] ^= gf_mul(coef, root)
        poly = nxt
    return poly


def rs_encode(data: list[int], ec_len: int) -> list[int]:
    gen = rs_generator_poly(ec_len)
    rem = data + [0] * ec_len
    for i in range(len(data)):
        coef = rem[i]
        if coef != 0:
            for j in range(1, len(gen)):
                rem[i + j] ^= gf_mul(gen[j], coef)
    return rem[len(data) :]


def bch_format_info(ec_bits: int, mask: int) -> int:
    data = (ec_bits << 3) | mask
    rem = data << 10
    poly = 0b10100110111
    for i in range(14, 9, -1):
        if rem & (1 << i):
            rem ^= poly << (i - 10)
    return ((data << 10) | rem) ^ 0b101010000010010


def bch_version_info(ver: int) -> int:
    rem = ver << 12
    poly = 0b1111100100101
    for i in range(17, 11, -1):
        if rem & (1 << i):
            rem ^= poly << (i - 12)
    return (ver << 12) | rem


def build_qr_matrix_pure(text: str) -> list[list[bool]]:
    raw = text.encode("utf-8")
    spec = None
    for s in QR_SPECS_M:
        ver, _, _, b1, d1, b2, d2, _ = s
        cap_bytes = b1 * d1 + b2 * d2
        cc_bits = 8 if ver <= 9 else 16
        needed_bits = 4 + cc_bits + len(raw) * 8
        if needed_bits <= cap_bytes * 8:
            spec = s
            break
    if spec is None:
        raise ValueError("URL 过长（超过纯 Python 编码器 Version 10 容量），请缩短链接或安装 qrcode 库。")

    ver, _, ec_len, b1, d1, b2, d2, aligns = spec
    total_data_cw = b1 * d1 + b2 * d2
    cc_bits = 8 if ver <= 9 else 16

    bits: list[int] = []
    # Mode indicator: Byte (0100)
    bits.extend([0, 1, 0, 0])
    for i in range(cc_bits - 1, -1, -1):
        bits.append((len(raw) >> i) & 1)
    for byte in raw:
        for i in range(7, -1, -1):
            bits.append((byte >> i) & 1)

    max_bits = total_data_cw * 8
    term = min(4, max_bits - len(bits))
    bits.extend([0] * term)
    while len(bits) % 8 != 0:
        bits.append(0)
    codewords = [
        sum(bits[i + j] << (7 - j) for j in range(8))
        for i in range(0, len(bits), 8)
    ]
    pad_bytes = [0xEC, 0x11]
    pi = 0
    while len(codewords) < total_data_cw:
        codewords.append(pad_bytes[pi % 2])
        pi += 1

    # Split into blocks and compute ECC
    data_blocks = []
    ec_blocks = []
    off = 0
    for _ in range(b1):
        blk = codewords[off : off + d1]
        data_blocks.append(blk)
        ec_blocks.append(rs_encode(blk, ec_len))
        off += d1
    for _ in range(b2):
        blk = codewords[off : off + d2]
        data_blocks.append(blk)
        ec_blocks.append(rs_encode(blk, ec_len))
        off += d2

    interleaved = []
    max_d = max(len(b) for b in data_blocks)
    for i in range(max_d):
        for blk in data_blocks:
            if i < len(blk):
                interleaved.append(blk[i])
    for i in range(ec_len):
        for blk in ec_blocks:
            interleaved.append(blk[i])

    final_bits = []
    for cw in interleaved:
        for i in range(7, -1, -1):
            final_bits.append((cw >> i) & 1)

    size = 17 + 4 * ver
    grid: list[list[int]] = [[0] * size for _ in range(size)]
    reserved = [[False] * size for _ in range(size)]

    def set_fn(r: int, c: int, val: int):
        grid[r][c] = val
        reserved[r][c] = True

    def place_finder(r0: int, c0: int):
        for dr in range(-1, 8):
            for dc in range(-1, 8):
                r, c = r0 + dr, c0 + dc
                if 0 <= r < size and 0 <= c < size:
                    in_outer = 0 <= dr <= 6 and 0 <= dc <= 6
                    on_border = dr in (0, 6) or dc in (0, 6)
                    in_core = 2 <= dr <= 4 and 2 <= dc <= 4
                    set_fn(r, c, 1 if (in_outer and (on_border or in_core)) else 0)

    place_finder(0, 0)
    place_finder(0, size - 7)
    place_finder(size - 7, 0)

    # Timing patterns
    for i in range(8, size - 8):
        val = 1 if i % 2 == 0 else 0
        if not reserved[6][i]:
            set_fn(6, i, val)
        if not reserved[i][6]:
            set_fn(i, 6, val)

    # Alignment patterns (skip only centers overlapping the 3 finder corners)
    for ar in aligns:
        for ac in aligns:
            if (ar < 9 and ac < 9) or (ar < 9 and ac >= size - 8) or (ar >= size - 8 and ac < 9):
                continue
            for dr in range(-2, 3):
                for dc in range(-2, 3):
                    val = 1 if (max(abs(dr), abs(dc)) in (0, 2)) else 0
                    set_fn(ar + dr, ac + dc, val)

    # Dark module & reserve format areas
    set_fn(4 * ver + 9, 8, 1)
    for i in range(9):
        if i != 6:
            reserved[8][i] = True
            reserved[i][8] = True
    for i in range(8):
        reserved[8][size - 1 - i] = True
        reserved[size - 1 - i][8] = True

    # Version info for v >= 7
    if ver >= 7:
        vbits = bch_version_info(ver)
        for i in range(18):
            bit = (vbits >> i) & 1
            r = i // 3
            c = size - 11 + (i % 3)
            set_fn(r, c, bit)
            set_fn(c, r, bit)

    # Place data bits in upward/downward zig-zag
    bi = 0
    col = size - 1
    upward = True
    while col > 0:
        if col == 6:
            col -= 1
        rows = range(size - 1, -1, -1) if upward else range(size)
        for r in rows:
            for dc in (0, -1):
                c = col + dc
                if not reserved[r][c]:
                    grid[r][c] = final_bits[bi] if bi < len(final_bits) else 0
                    bi += 1
        col -= 2
        upward = not upward

    # Evaluate 8 standard masks and pick lowest penalty
    mask_fns = [
        lambda r, c: (r + c) % 2 == 0,
        lambda r, c: r % 2 == 0,
        lambda r, c: c % 3 == 0,
        lambda r, c: (r + c) % 3 == 0,
        lambda r, c: (r // 2 + c // 3) % 2 == 0,
        lambda r, c: (r * c) % 2 + (r * c) % 3 == 0,
        lambda r, c: ((r * c) % 2 + (r * c) % 3) % 2 == 0,
        lambda r, c: ((r + c) % 2 + (r * c) % 3) % 2 == 0,
    ]

    def apply_mask(m_idx: int) -> list[list[int]]:
        fn = mask_fns[m_idx]
        mat = [
            [(grid[r][c] ^ (1 if (not reserved[r][c] and fn(r, c)) else 0)) for c in range(size)]
            for r in range(size)
        ]
        # Format info: ECC Level M = 00
        fbits = bch_format_info(0b00, m_idx)
        for i in range(6):
            mat[8][i] = (fbits >> (14 - i)) & 1
        mat[8][7] = (fbits >> 8) & 1
        mat[8][8] = (fbits >> 7) & 1
        mat[7][8] = (fbits >> 6) & 1
        for i in range(6):
            mat[5 - i][8] = (fbits >> (5 - i)) & 1
        for i in range(8):
            mat[8][size - 1 - i] = (fbits >> i) & 1
        for i in range(7):
            mat[size - 1 - i][8] = (fbits >> (14 - i)) & 1
        return mat

    def penalty(mat: list[list[int]]) -> int:
        score = 0
        # Rule 1: runs >= 5
        for r in range(size):
            run = 1
            for c in range(1, size):
                if mat[r][c] == mat[r][c - 1]:
                    run += 1
                    if run == 5:
                        score += 3
                    elif run > 5:
                        score += 1
                else:
                    run = 1
        for c in range(size):
            run = 1
            for r in range(1, size):
                if mat[r][c] == mat[r - 1][c]:
                    run += 1
                    if run == 5:
                        score += 3
                    elif run > 5:
                        score += 1
                else:
                    run = 1
        # Rule 2: 2x2 blocks
        for r in range(size - 1):
            for c in range(size - 1):
                s = mat[r][c] + mat[r][c + 1] + mat[r + 1][c] + mat[r + 1][c + 1]
                if s in (0, 4):
                    score += 3
        # Rule 4: balance
        dark = sum(sum(row) for row in mat)
        pct = dark * 100 / (size * size)
        score += int(abs(pct - 50) // 5) * 10
        return score

    best_mat = min((apply_mask(m) for m in range(8)), key=penalty)
    return [[bool(v) for v in row] for row in best_mat]


def get_qr_matrix(text: str) -> list[list[bool]]:
    try:
        import qrcode  # type: ignore

        qr = qrcode.QRCode(border=0, error_correction=qrcode.constants.ERROR_CORRECT_M)
        qr.add_data(text)
        qr.make(fit=True)
        return qr.get_matrix()
    except ImportError:
        return build_qr_matrix_pure(text)


def render_ascii_qr(matrix: list[list[bool]], border: int = 2) -> str:
    n = len(matrix)
    padded = [[False] * (n + border * 2) for _ in range(border)]
    for row in matrix:
        padded.append([False] * border + row + [False] * border)
    for _ in range(border):
        padded.append([False] * (n + border * 2))

    # 使用半高块字符（深色背景终端反色更易扫：黑模块用空格，白模块用满块）
    lines = []
    h = len(padded)
    w = len(padded[0])
    for r in range(0, h, 2):
        row1 = padded[r]
        row2 = padded[r + 1] if r + 1 < h else [False] * w
        chars = []
        for c in range(w):
            top_white = not row1[c]
            bot_white = not row2[c]
            if top_white and bot_white:
                chars.append("█")
            elif top_white and not bot_white:
                chars.append("▀")
            elif not top_white and bot_white:
                chars.append("▄")
            else:
                chars.append(" ")
        lines.append("".join(chars))
    return "\n".join(lines)


def save_png_qr(matrix: list[list[bool]], out_png: Path, scale: int = 10, border: int = 4) -> None:
    try:
        from PIL import Image  # type: ignore
    except ImportError:
        print("[WARN] 未安装 Pillow，跳过 PNG 二维码导出（终端 ASCII 二维码已正常输出）。")
        return

    n = len(matrix)
    full = n + border * 2
    img = Image.new("RGB", (full * scale, full * scale), "white")
    px = img.load()
    for r in range(n):
        for c in range(n):
            if matrix[r][c]:
                x0 = (c + border) * scale
                y0 = (r + border) * scale
                for dy in range(scale):
                    for dx in range(scale):
                        px[x0 + dx, y0 + dy] = (18, 24, 33)
    out_png.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_png)
    print(f"高清二维码已保存：{out_png}")


def main():
    ap = argparse.ArgumentParser(description="生成公网链接的终端 ASCII 二维码与高清 PNG 二维码")
    ap.add_argument("url", help="要编码的 HTTPS 链接")
    ap.add_argument("--png", default="", help="可选：保存高清 PNG 二维码路径（如 web_app_qrcode.png）")
    args = ap.parse_args()

    mat = get_qr_matrix(args.url)
    print(f"\n扫码直达链接：{args.url}\n")
    print(render_ascii_qr(mat))
    print()
    if args.png:
        save_png_qr(mat, Path(args.png).resolve())


if __name__ == "__main__":
    main()
