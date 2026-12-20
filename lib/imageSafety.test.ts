import { describe, it, expect } from "vitest";
import sharp from "sharp";
import { processImage, differenceHash, hammingDistance, SAME_PHOTO_DISTANCE } from "./imageSafety";
import { matchesDeclaredImageType } from "./storage";

// Real images made with sharp, then attacked the way an uploader would.

async function photo(w = 1200, h = 800, color = { r: 200, g: 80, b: 40 }) {
  // A gradient-ish picture (a flat colour has no structure for the perceptual hash).
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><linearGradient id="g"><stop offset="0" stop-color="rgb(${color.r},${color.g},${color.b})"/><stop offset="1" stop-color="#113"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><circle cx="${w / 3}" cy="${h / 2}" r="${h / 4}" fill="#fff"/></svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer();
}

describe("processImage — every upload is re-encoded", () => {
  it("drops EXIF, including GPS location, and returns a webp", async () => {
    const withGps = await sharp(await photo())
      .withExif({ IFD0: { Make: "Phone", Model: "X", Copyright: "Ada Obi" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "6/1 27/1 0/1", GPSLongitudeRef: "E", GPSLongitude: "3/1 23/1 0/1" } })
      .jpeg()
      .toBuffer();
    expect((await sharp(withGps).metadata()).exif).toBeTruthy(); // the original carries it

    const out = await processImage(withGps);
    const meta = await sharp(out.buffer).metadata();
    expect(out.contentType).toBe("image/webp");
    expect(meta.format).toBe("webp");
    expect(meta.exif).toBeUndefined();
    expect(meta.xmp).toBeUndefined();
    expect(out.buffer.includes(Buffer.from("Ada Obi"))).toBe(false);
  });

  it("caps the long side at 2000px and keeps small photos as they are", async () => {
    const big = await processImage(await photo(4000, 3000));
    expect([big.width, big.height]).toEqual([2000, 1500]);
    const small = await processImage(await photo(640, 480));
    expect([small.width, small.height]).toEqual([640, 480]);
  });

  // 15s, not the default 5s: generating the bomb itself (a 20000×20000 PNG at
  // max compression) is the slow part here, not the refusal it's testing —
  // and that generation alone was already taking ~5s on a loaded CI runner
  // (observed in CI: timed out consistently, yet passes in well under 1s
  // locally), tipping this test over the default timeout through no fault of
  // processImage's own logic.
  it("refuses a decompression bomb before decoding it", async () => {
    // 20000 × 20000 of one colour compresses to a tiny PNG but would be 1.6 GB decoded.
    const bomb = await sharp({ create: { width: 20000, height: 20000, channels: 3, background: "#fff" }, limitInputPixels: false })
      .png({ compressionLevel: 9 })
      .toBuffer();
    expect(bomb.length).toBeLessThan(5 * 1024 * 1024); // gets past the 5 MB size limit
    await expect(processImage(bomb)).rejects.toThrow(/too large|valid image/i);
  }, 15000);

  it("refuses an HTML page wearing a JPEG header (passes the magic-byte check)", async () => {
    const polyglot = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("<html><script>alert(document.cookie)</script></html>")]);
    expect(matchesDeclaredImageType(polyglot, "image/jpeg")).toBe(true); // why the re-encode matters
    await expect(processImage(polyglot)).rejects.toThrow(/valid image|couldn't be read/i);
  });

  it("strips a script appended after a real image", async () => {
    const tail = Buffer.from("<script>alert(1)</script>");
    const out = await processImage(Buffer.concat([await photo(), tail]));
    expect(out.buffer.includes(tail)).toBe(false);
  });

  it("refuses random bytes and an empty file", async () => {
    await expect(processImage(Buffer.from("not an image at all"))).rejects.toThrow();
    await expect(processImage(Buffer.alloc(0))).rejects.toThrow();
  });
});

describe("perceptual hash — recycled photos", () => {
  it("sees the same photo resized and recompressed as the same picture", async () => {
    const original = await photo(1600, 1200);
    const copy = await sharp(original).resize(700).jpeg({ quality: 55 }).toBuffer();
    const d = hammingDistance(await differenceHash(original), await differenceHash(copy));
    expect(d).toBeLessThanOrEqual(SAME_PHOTO_DISTANCE);
  });

  it("tells different photos apart", async () => {
    const a = await differenceHash(await photo(1200, 800, { r: 200, g: 80, b: 40 }));
    const flipped = await differenceHash(await sharp(await photo(1200, 800, { r: 30, g: 160, b: 220 })).flop().toBuffer());
    expect(hammingDistance(a, flipped)).toBeGreaterThan(SAME_PHOTO_DISTANCE);
  });
});
