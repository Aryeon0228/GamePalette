import { Color } from '@/types';
import { rgbToHex, rgbToHsl, getColorName } from './utils';

interface RgbColor {
  r: number;
  g: number;
  b: number;
}

interface HslColor {
  h: number;
  s: number;
  l: number;
}

interface PixelData {
  rgb: RgbColor;
  hsl: HslColor;
}

interface HueBin {
  hue: number;
  count: number;
  pixels: PixelData[];
}

export type ExtractionMethod = 'histogram' | 'kmeans';

// Luminosity histogram analysis result (ported from the mobile app)
export interface LuminosityHistogram {
  bins: number[]; // 32 bins, normalized so the tallest bin is 100
  average: number; // Average luminosity (0-255)
  contrast: number; // Contrast percentage (0-100)
  darkPercent: number; // Percentage of dark pixels
  midPercent: number; // Percentage of mid-tone pixels
  brightPercent: number; // Percentage of bright pixels
  minValue: number; // Minimum luminosity
  maxValue: number; // Maximum luminosity
}

const LUMINOSITY_WEIGHTS = { r: 0.299, g: 0.587, b: 0.114 } as const;
const LUMINOSITY_BIN_SIZE = 8; // 32 bins cover 0-255
const LUMINOSITY_STD_NORMALIZER = 128;
const LUMINOSITY_DARK_THRESHOLD = 85;
const LUMINOSITY_MID_THRESHOLD = 170;

// Main color extraction function with selectable method
export async function extractColors(
  imageUrl: string,
  colorCount: number = 5,
  method: ExtractionMethod = 'histogram'
): Promise<Color[]> {
  const { colors } = await extractColorsWithArea(imageUrl, colorCount, method);
  return colors;
}

/**
 * Area shares count pixels with alpha >= 128 in the resized analysis image
 * and follow the returned color order. Histogram callers opt in to nearest-color
 * shares. Both methods may return fewer colors than requested.
 */
export async function extractColorsWithArea(
  imageUrl: string,
  colorCount: number = 5,
  method: ExtractionMethod = 'histogram',
  measureHistogramAreas = false
): Promise<{ colors: Color[]; areaPercentages: number[] | null }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'Anonymous';

    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true });

        if (!ctx) {
          reject(new Error('Could not get canvas context'));
          return;
        }

        // Scale down for performance
        const maxDimension = 200;
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > maxDimension) {
            height = (height / width) * maxDimension;
            width = maxDimension;
          }
        } else {
          if (height > maxDimension) {
            width = (width / height) * maxDimension;
            height = maxDimension;
          }
        }

        // Canvas dimensions must remain nonzero for very thin images.
        width = Math.max(1, Math.round(width));
        height = Math.max(1, Math.round(height));
        canvas.width = width;
        canvas.height = height;
        ctx.drawImage(img, 0, 0, width, height);

        const imageData = ctx.getImageData(0, 0, width, height);

        let dominantColors: RgbColor[];
        let areaPercentages: number[] | null = null;

        if (method === 'kmeans') {
          const pixels = getPixelArray(imageData.data);
          dominantColors = kMeansClustering(pixels, colorCount);
          areaPercentages = measureColorAreas(imageData.data, dominantColors);
        } else if (measureHistogramAreas) {
          const candidates = histogramAreaColors(imageData.data, colorCount);
          const shares = candidates.length ? measureColorAreas(imageData.data, candidates) : null;
          // Overlapping histogram peaks can produce identical representatives.
          // Keep only colors assigned at least one pixel, in the same order.
          dominantColors = shares ? candidates.filter((_, i) => shares[i] > 0) : [];
          areaPercentages = shares?.filter(share => share > 0) ?? null;
        } else {
          const pixels = getPixelDataArray(imageData.data);
          dominantColors = extractColorsFromHueHistogram(pixels, colorCount);
        }

        const colors: Color[] = dominantColors.map(rgb => {
          const hex = rgbToHex(rgb.r, rgb.g, rgb.b);
          const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
          return {
            hex,
            rgb,
            hsl,
            name: getColorName(hex),
          };
        });

        resolve({ colors, areaPercentages });
      } catch (error) {
        reject(error);
      }
    };

    img.onerror = () => {
      reject(new Error('Failed to load image'));
    };

    img.src = imageUrl;
  });
}

// ============================================
// K-MEANS CLUSTERING METHOD
// ============================================

function getPixelArray(data: Uint8ClampedArray): RgbColor[] {
  const pixels: RgbColor[] = [];

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const a = data[i + 3];

    // Skip transparent pixels
    if (a < 128) continue;

    pixels.push({ r, g, b });
  }

  // Keep tiny or mostly transparent images intact; on larger inputs, sample
  // eligible pixels rather than canvas positions that may all be transparent.
  return pixels.length <= 10000 ? pixels : pixels.filter((_, index) => index % 4 === 0);
}

function kMeansClustering(pixels: RgbColor[], k: number, maxIterations: number = 20): RgbColor[] {
  if (pixels.length === 0) {
    return [{ r: 128, g: 128, b: 128 }];
  }

  // Initialize centroids using k-means++ algorithm
  const centroids: RgbColor[] = initializeCentroids(pixels, Math.min(k, pixels.length));

  for (let iteration = 0; iteration < maxIterations; iteration++) {
    // Assign pixels to clusters
    const clusters: RgbColor[][] = Array.from({ length: centroids.length }, () => []);

    for (const pixel of pixels) {
      clusters[nearestCentroidIndex(pixel, centroids)].push(pixel);
    }

    // Update centroids
    let converged = true;
    for (let i = 0; i < centroids.length; i++) {
      if (clusters[i].length === 0) continue;

      const newCentroid = averageColorRgb(clusters[i]);
      if (colorDistance(newCentroid, centroids[i]) > 1) {
        converged = false;
      }
      centroids[i] = newCentroid;
    }

    if (converged) break;
  }

  // Rounded centroids can coincide. Merge them before measuring shares so each
  // returned RGB color represents exactly one area, then sort by brightness.
  const uniqueCentroids = [...new Map(
    centroids.map(color => [`${color.r},${color.g},${color.b}`, color])
  ).values()];
  return uniqueCentroids.sort(byBrightness);
}

function nearestCentroidIndex(pixel: RgbColor, centroids: RgbColor[]): number {
  let minDistance = Infinity;
  let closestCentroid = 0;
  for (let i = 0; i < centroids.length; i++) {
    const distance = colorDistance(pixel, centroids[i]);
    if (distance < minDistance) {
      minDistance = distance;
      closestCentroid = i;
    }
  }
  return closestCentroid;
}

function measureColorAreas(data: Uint8ClampedArray, centroids: RgbColor[]): number[] | null {
  const counts = Array<number>(centroids.length).fill(0);
  let eligiblePixels = 0;
  // This is deliberately a full pass, separate from the training sample. Assign
  // to final, deduplicated, sorted centroids so the shares match displayed colors.
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const pixel = { r: data[i], g: data[i + 1], b: data[i + 2] };
    counts[nearestCentroidIndex(pixel, centroids)]++;
    eligiblePixels++;
  }
  return eligiblePixels > 0
    ? counts.map(count => (count / eligiblePixels) * 100)
    : null;
}

function initializeCentroids(pixels: RgbColor[], k: number): RgbColor[] {
  // A fixed sequence keeps the colors and their area shares reproducible
  // when reopening an image, resetting a crop or returning to a color count.
  let seed = 42;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  const centroids = [pixels[Math.floor(random() * pixels.length)]];
  const distances = new Float64Array(pixels.length).fill(Infinity);
  while (centroids.length < k) {
    // Update the nearest distance using only the newest centroid.
    const newest = centroids[centroids.length - 1];
    let total = 0;
    for (let i = 0; i < pixels.length; i++) {
      distances[i] = Math.min(distances[i], colorDistance(pixels[i], newest));
      total += distances[i];
    }
    if (total === 0) break;

    const target = random() * total;
    let cumulative = 0;
    for (let i = 0; i < pixels.length; i++) {
      cumulative += distances[i];
      if (cumulative > target) {
        centroids.push(pixels[i]);
        break;
      }
    }
  }
  return centroids;
}

function colorDistance(c1: RgbColor, c2: RgbColor): number {
  // Weighted Euclidean distance for perceptual similarity
  const rmean = (c1.r + c2.r) / 2;
  const dr = c1.r - c2.r;
  const dg = c1.g - c2.g;
  const db = c1.b - c2.b;

  return Math.sqrt(
    (2 + rmean / 256) * dr * dr +
    4 * dg * dg +
    (2 + (255 - rmean) / 256) * db * db
  );
}

function averageColorRgb(colors: RgbColor[]): RgbColor {
  if (colors.length === 0) {
    return { r: 128, g: 128, b: 128 };
  }

  const sum = colors.reduce(
    (acc, color) => ({
      r: acc.r + color.r,
      g: acc.g + color.g,
      b: acc.b + color.b,
    }),
    { r: 0, g: 0, b: 0 }
  );

  return {
    r: Math.round(sum.r / colors.length),
    g: Math.round(sum.g / colors.length),
    b: Math.round(sum.b / colors.length),
  };
}

// ============================================
// HUE HISTOGRAM METHOD
// ============================================

function byBrightness(a: RgbColor, b: RgbColor): number {
  const lumA = 0.299 * a.r + 0.587 * a.g + 0.114 * a.b;
  const lumB = 0.299 * b.r + 0.587 * b.g + 0.114 * b.b;
  return lumB - lumA;
}

function histogramAreaColors(data: Uint8ClampedArray, colorCount: number): RgbColor[] {
  // Flat artwork may already fit the requested palette. Keep its actual RGB
  // values, including different shades of one hue, instead of averaging them.
  const distinct = new Map<number, RgbColor>();
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const key = (r << 16) | (g << 8) | b;
    if (distinct.has(key)) continue;
    if (distinct.size >= colorCount) {
      // Use the same eligible pixels for peak detection and area measurement.
      return extractColorsFromHueHistogram(getPixelDataArray(data, 1), colorCount);
    }
    distinct.set(key, { r, g, b });
  }
  return [...distinct.values()].sort(byBrightness);
}

function getPixelDataArray(data: Uint8ClampedArray, stride = 4): PixelData[] {
  const pixels: PixelData[] = [];

  for (let i = 0; i < data.length; i += 4 * stride) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const a = data[i + 3];

    // Skip transparent pixels
    if (a < 128) continue;

    pixels.push({ rgb: { r, g, b }, hsl: rgbToHsl(r, g, b) });
  }

  return pixels;
}

function extractColorsFromHueHistogram(pixels: PixelData[], colorCount: number): RgbColor[] {
  if (pixels.length === 0) {
    return Array(colorCount).fill({ r: 128, g: 128, b: 128 });
  }

  // Separate chromatic and achromatic pixels
  const chromaticPixels: PixelData[] = [];
  const achromaticPixels: PixelData[] = [];

  for (const pixel of pixels) {
    // Low saturation or extreme lightness = achromatic (grayscale)
    // Increased threshold from 15 to 25 to better filter out desaturated colors
    if (pixel.hsl.s < 25 || pixel.hsl.l < 10 || pixel.hsl.l > 90) {
      achromaticPixels.push(pixel);
    } else {
      chromaticPixels.push(pixel);
    }
  }

  // Build Hue histogram (36 bins, each covering 10 degrees)
  const binCount = 36;
  const binSize = 360 / binCount;
  const histogram: HueBin[] = Array.from({ length: binCount }, (_, i) => ({
    hue: i * binSize + binSize / 2,
    count: 0,
    pixels: []
  }));

  for (const pixel of chromaticPixels) {
    const binIndex = Math.floor(pixel.hsl.h / binSize) % binCount;
    histogram[binIndex].count++;
    histogram[binIndex].pixels.push(pixel);
  }

  // Smooth histogram to reduce noise (moving average)
  const smoothedCounts = smoothHistogram(histogram.map(b => b.count));

  // Find peaks in the histogram
  const peaks = findPeaks(smoothedCounts, histogram);

  // Calculate average saturation and lightness for each peak and create a score
  // Use sqrt(count) to reduce dominance of large areas, prioritize vivid colors
  const peaksWithScore = peaks.map(peak => {
    const avgSat = peak.pixels.length > 0
      ? peak.pixels.reduce((sum, p) => sum + p.hsl.s, 0) / peak.pixels.length
      : 0;
    const avgLightness = peak.pixels.length > 0
      ? peak.pixels.reduce((sum, p) => sum + p.hsl.l, 0) / peak.pixels.length
      : 50;

    // Lightness penalty: too dark (<20) or too light (>80) colors get lower score
    const lightnessScore = avgLightness >= 20 && avgLightness <= 80
      ? 1.0
      : 0.5 + 0.5 * (1 - Math.abs(avgLightness - 50) / 50);

    // Score: sqrt(count) reduces large area dominance, saturation^2 strongly prefers vivid colors
    const satNormalized = avgSat / 100;
    const score = Math.sqrt(peak.count) * (satNormalized * satNormalized) * lightnessScore * 100;

    return {
      ...peak,
      avgSaturation: avgSat,
      avgLightness,
      score: Math.max(score, peak.count * 0.01) // Ensure minimum score based on count
    };
  });

  // Sort peaks by score (prioritizes both frequency and saturation)
  peaksWithScore.sort((a, b) => b.score - a.score);

  // Calculate total chromatic pixels
  const totalChromatic = chromaticPixels.length;
  const minThreshold = totalChromatic * 0.005; // 0.5% minimum threshold (lowered from 2%)

  // Select colors: prioritize high-score peaks (vivid colors)
  type ScoredBin = HueBin & { avgSaturation: number; avgLightness: number; score: number };
  const selectedBins: ScoredBin[] = [];
  const usedHues: number[] = [];

  // First pass: include peaks above minimum threshold with hue distance check
  for (const peak of peaksWithScore) {
    if (peak.count >= minThreshold && selectedBins.length < colorCount) {
      // Check if this hue is too close to already selected hues
      let tooClose = false;
      for (const usedHue of usedHues) {
        const hueDiff = Math.min(
          Math.abs(peak.hue - usedHue),
          360 - Math.abs(peak.hue - usedHue)
        );
        if (hueDiff < 25) { // Reduced from 30 to allow more color variety
          tooClose = true;
          break;
        }
      }

      if (!tooClose) {
        selectedBins.push(peak);
        usedHues.push(peak.hue);
      }
    }
  }

  // Second pass: fill remaining slots with relaxed hue distance
  for (const peak of peaksWithScore) {
    if (selectedBins.length >= colorCount) break;
    if (selectedBins.includes(peak)) continue;

    let tooClose = false;
    for (const usedHue of usedHues) {
      const hueDiff = Math.min(
        Math.abs(peak.hue - usedHue),
        360 - Math.abs(peak.hue - usedHue)
      );
      if (hueDiff < 15) { // Reduced from 20 to allow more color variety
        tooClose = true;
        break;
      }
    }

    if (!tooClose && peak.pixels.length > 0) {
      selectedBins.push(peak);
      usedHues.push(peak.hue);
    }
  }

  // Convert selected bins to representative colors
  const colors: RgbColor[] = selectedBins.map(bin => {
    return getRepresentativeColor(bin.pixels);
  });

  // Fill remaining slots with next best peaks (relaxed hue distance)
  while (colors.length < colorCount) {
    const remainingPeaks = peaksWithScore.filter(p => !selectedBins.includes(p) && p.pixels.length > 0);
    if (remainingPeaks.length > 0) {
      const nextPeak = remainingPeaks[0];
      colors.push(getRepresentativeColor(nextPeak.pixels));
      selectedBins.push(nextPeak);
    } else {
      break;
    }
  }

  // Add achromatic colors if we still have space (sorted by luminance to get variety)
  if (colors.length < colorCount && achromaticPixels.length > 0) {
    // Sort achromatic pixels by luminance and split into groups
    const sortedAchromatic = [...achromaticPixels].sort((a, b) => b.hsl.l - a.hsl.l);
    const slotsNeeded = colorCount - colors.length;
    const groupSize = Math.ceil(sortedAchromatic.length / slotsNeeded);

    for (let i = 0; i < slotsNeeded && colors.length < colorCount; i++) {
      const start = i * groupSize;
      const end = Math.min(start + groupSize, sortedAchromatic.length);
      const group = sortedAchromatic.slice(start, end);
      if (group.length > 0) {
        colors.push(getRepresentativeColor(group));
      }
    }
  }

  return colors.slice(0, colorCount).sort(byBrightness);
}

function smoothHistogram(counts: number[]): number[] {
  const smoothed: number[] = [];
  const windowSize = 3;

  for (let i = 0; i < counts.length; i++) {
    let sum = 0;
    let count = 0;

    for (let j = -windowSize; j <= windowSize; j++) {
      const idx = (i + j + counts.length) % counts.length;
      sum += counts[idx];
      count++;
    }

    smoothed.push(sum / count);
  }

  return smoothed;
}

function findPeaks(smoothedCounts: number[], histogram: HueBin[]): HueBin[] {
  const peaks: HueBin[] = [];
  const n = smoothedCounts.length;

  for (let i = 0; i < n; i++) {
    const prev = smoothedCounts[(i - 1 + n) % n];
    const curr = smoothedCounts[i];
    const next = smoothedCounts[(i + 1) % n];

    // Local maximum: current is greater than or equal to neighbors
    if (curr >= prev && curr >= next && curr > 0) {
      // Merge nearby bins for this peak
      const peakBin: HueBin = {
        hue: histogram[i].hue,
        count: histogram[i].count,
        pixels: [...histogram[i].pixels]
      };

      // Include adjacent bins if they're part of the same peak
      const prevIdx = (i - 1 + n) % n;
      const nextIdx = (i + 1) % n;

      if (smoothedCounts[prevIdx] > smoothedCounts[i] * 0.5) {
        peakBin.count += histogram[prevIdx].count;
        peakBin.pixels.push(...histogram[prevIdx].pixels);
      }
      if (smoothedCounts[nextIdx] > smoothedCounts[i] * 0.5) {
        peakBin.count += histogram[nextIdx].count;
        peakBin.pixels.push(...histogram[nextIdx].pixels);
      }

      peaks.push(peakBin);
    }
  }

  return peaks;
}

function getRepresentativeColor(pixels: PixelData[]): RgbColor {
  if (pixels.length === 0) {
    return { r: 128, g: 128, b: 128 };
  }

  // Weight by saturation - more saturated colors are more "representative"
  // Using squared saturation for stronger preference toward vivid colors
  let totalWeight = 0;
  let sumR = 0, sumG = 0, sumB = 0;

  for (const pixel of pixels) {
    // Weight: squared saturation gives much more weight to vivid colors
    // s=100 → weight=101, s=50 → weight=26, s=25 → weight=7.25
    const satNormalized = pixel.hsl.s / 100;
    const weight = 1 + (satNormalized * satNormalized * 100);
    totalWeight += weight;
    sumR += pixel.rgb.r * weight;
    sumG += pixel.rgb.g * weight;
    sumB += pixel.rgb.b * weight;
  }

  return {
    r: Math.round(sumR / totalWeight),
    g: Math.round(sumG / totalWeight),
    b: Math.round(sumB / totalWeight)
  };
}

// ============================================
// UTILITY EXPORTS
// ============================================

export function createColorFromRgb(r: number, g: number, b: number): Color {
  const hex = rgbToHex(r, g, b);
  const hsl = rgbToHsl(r, g, b);
  return {
    hex,
    rgb: { r, g, b },
    hsl,
    name: getColorName(hex),
  };
}

// ============================================
// LUMINOSITY HISTOGRAM ANALYSIS (canvas-based)
// ============================================

/**
 * Analyze the brightness (luminosity) distribution of an image.
 * Mirrors the mobile app's analysis but reads pixels from a canvas.
 * Returns null if the image cannot be loaded or has no opaque pixels.
 */
export async function analyzeLuminosityHistogram(
  imageUrl: string
): Promise<LuminosityHistogram | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'Anonymous';

    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }

        // Resize for performance / accuracy balance (max 150px)
        const maxDimension = 150;
        let width = img.width;
        let height = img.height;
        if (width > height) {
          if (width > maxDimension) {
            height = (height / width) * maxDimension;
            width = maxDimension;
          }
        } else if (height > maxDimension) {
          width = (width / height) * maxDimension;
          height = maxDimension;
        }

        // Extremely narrow images still need at least one sample on each axis.
        width = Math.max(1, Math.round(width));
        height = Math.max(1, Math.round(height));
        canvas.width = width;
        canvas.height = height;
        ctx.drawImage(img, 0, 0, width, height);
        const data = ctx.getImageData(0, 0, width, height).data;

        const luminosities: number[] = [];
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 128) continue; // skip transparent pixels
          const lum = Math.round(
            LUMINOSITY_WEIGHTS.r * data[i] +
              LUMINOSITY_WEIGHTS.g * data[i + 1] +
              LUMINOSITY_WEIGHTS.b * data[i + 2]
          );
          luminosities.push(lum);
        }

        if (luminosities.length === 0) {
          resolve(null);
          return;
        }

        // Build 32-bin histogram
        const binCount = 32;
        const bins = new Array<number>(binCount).fill(0);
        for (const lum of luminosities) {
          const binIndex = Math.min(Math.floor(lum / LUMINOSITY_BIN_SIZE), binCount - 1);
          bins[binIndex]++;
        }
        const maxBinCount = Math.max(...bins);
        const normalizedBins = bins.map((count) =>
          maxBinCount > 0 ? Math.round((count / maxBinCount) * 100) : 0
        );

        // Statistics
        const totalPixels = luminosities.length;
        const sum = luminosities.reduce((a, b) => a + b, 0);
        const average = Math.round(sum / totalPixels);

        const sorted = [...luminosities].sort((a, b) => a - b);
        const minValue = sorted[0];
        const maxValue = sorted[sorted.length - 1];

        const variance =
          luminosities.reduce((acc, lum) => acc + Math.pow(lum - average, 2), 0) / totalPixels;
        const stdDev = Math.sqrt(variance);

        const rangeContrast = (maxValue - minValue) / 255;
        const stdContrast = stdDev / LUMINOSITY_STD_NORMALIZER;
        const contrast = Math.round(Math.min(100, ((rangeContrast + stdContrast) / 2) * 100));

        let darkCount = 0;
        let midCount = 0;
        let brightCount = 0;
        for (const lum of luminosities) {
          if (lum < LUMINOSITY_DARK_THRESHOLD) darkCount++;
          else if (lum < LUMINOSITY_MID_THRESHOLD) midCount++;
          else brightCount++;
        }

        resolve({
          bins: normalizedBins,
          average,
          contrast,
          darkPercent: Math.round((darkCount / totalPixels) * 100),
          midPercent: Math.round((midCount / totalPixels) * 100),
          brightPercent: Math.round((brightCount / totalPixels) * 100),
          minValue,
          maxValue,
        });
      } catch (error) {
        console.error('Luminosity histogram error:', error);
        resolve(null);
      }
    };

    img.onerror = () => resolve(null);
    img.src = imageUrl;
  });
}
