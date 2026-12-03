// Spatial 8 × 8 SSIM on three display channels. Two mattes make lost transparency visible.
export function scorePixels(a, b, width, height) {
  if (a.length !== width * height * 4 || a.length !== b.length || !a.length) {
    throw new Error('The comparison frames must have matching RGBA dimensions.');
  }
  let identical=true;
  for(let i=0;i<a.length;i+=4) {
    if(a[i+3]!==b[i+3] || (a[i+3] && (a[i]!==b[i] || a[i+1]!==b[i+1] || a[i+2]!==b[i+2]))) {
      identical=false;break;
    }
  }
  if(identical) return 100;
  let sum = 0;
  let weights = 0;
  for (let y = 0; y < height; y += 8) {
    for (let x = 0; x < width; x += 8) {
      const bw = Math.min(8, width - x);
      const bh = Math.min(8, height - y);
      const count = bw * bh;
      for (const matte of [0, 255]) {
        for (let c = 0; c < 3; c++) {
          let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
          for (let j = 0; j < bh; j++) {
            let p = ((y + j) * width + x) * 4;
            for (let i = 0; i < bw; i++, p += 4) {
              const u = matte + (a[p + c] - matte) * a[p + 3] / 255;
              const v = matte + (b[p + c] - matte) * b[p + 3] / 255;
              sa += u; sb += v; saa += u * u; sbb += v * v; sab += u * v;
            }
          }
          const ma = sa / count, mb = sb / count;
          const covariance = sab / count - ma * mb;
          const variance = Math.max(0, (saa + sbb) / count - ma * ma - mb * mb);
          const ssim = ((2 * ma * mb + 6.5025) * (2 * covariance + 58.5225))
            / ((ma * ma + mb * mb + 6.5025) * (variance + 58.5225));
          sum += ssim * count;
          weights += count;
        }
      }
    }
  }
  const score = Math.max(0, Math.min(100, 100 * sum / weights));
  return Math.min(100 - Number.EPSILON*100,score);
}

export function timestampsForSamples(metadata, n = 12) {
  if (!metadata.animated || metadata.frames < 2 || !metadata.duration) return [0];
  const count = Math.max(1, Math.min(metadata.frames, Math.floor(n)));
  const last = Math.max(0, metadata.duration - Math.min(0.001, metadata.duration / (metadata.frames * 2)));
  if (count === 1) return [last / 2];
  return Array.from({ length: count }, (_, i) => last * i / (count - 1));
}

export function frameAt(times, t) {
  let lo = 0, hi = times.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((hi + lo) / 2);
    if (times[mid] <= t + 0.000001) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}
