// The night globe at the end of the final scene: the site's splash globe
// (thin meridians on black) with the world's cities as soft points of light,
// Houston in NAVI red. Drawn in 2D on its own canvas, over the 3D city, as the
// camera's rise leaves the city behind. t: 0 close over Houston, 1 the whole globe.

const CITIES = [
  [29.76, -95.36], [40.71, -74.0], [34.05, -118.24], [41.88, -87.63], [32.78, -96.8], [33.75, -84.39],
  [25.76, -80.19], [47.61, -122.33], [37.77, -122.42], [39.74, -104.99], [30.27, -97.74], [29.42, -98.49],
  [42.36, -71.06], [38.91, -77.04], [36.17, -115.14], [33.45, -112.07], [44.98, -93.27], [29.95, -90.07],
  [36.16, -86.78], [35.23, -80.84], [43.65, -79.38], [45.5, -73.57], [49.28, -123.12], [19.43, -99.13],
  [20.67, -103.35], [25.69, -100.32], [21.16, -86.85], [23.11, -82.37], [18.47, -69.9], [9.0, -79.5],
  [4.71, -74.07], [10.48, -66.9], [-12.05, -77.04], [-33.45, -70.67], [-34.6, -58.38], [-23.55, -46.63],
  [-22.91, -43.17], [51.51, -0.13], [48.86, 2.35], [40.42, -3.7], [41.39, 2.17], [52.52, 13.4],
  [41.9, 12.5], [52.37, 4.9], [59.33, 18.07], [55.76, 37.62], [41.01, 28.98], [30.04, 31.24],
  [6.52, 3.38], [-1.29, 36.82], [-26.2, 28.05], [25.2, 55.27], [24.71, 46.68], [19.08, 72.88],
  [28.61, 77.21], [12.97, 77.59], [13.76, 100.5], [1.35, 103.82], [-6.21, 106.85], [22.32, 114.17],
  [31.23, 121.47], [39.9, 116.4], [37.57, 126.98], [35.68, 139.69], [34.69, 135.5], [14.6, 120.98],
  [-33.87, 151.21], [-37.81, 144.96], [-36.85, 174.76], [21.31, -157.86], [61.22, -149.9], [64.15, -21.94],
];
const HOME = [29.76, -95.36];
const R = Math.PI / 180;

export function drawGlobe(canvas, t, ratio = Math.min(window.devicePixelRatio || 1, 2)) {
  const w = canvas.clientWidth || canvas.width, h = canvas.clientHeight || canvas.height;
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
  }
  const x = canvas.getContext('2d');
  x.setTransform(ratio, 0, 0, ratio, 0, 0);
  x.clearRect(0, 0, w, h);
  const m = Math.min(w, h);
  // Close in, the globe is far bigger than the screen; it settles at a third of it.
  const wide = w > h * 1.1;
  // Below the words: low in a wide frame, under the middle on a phone.
  const r = m * ((wide ? 0.3 : 0.4) + 5.5 * Math.pow(1 - t, 3));
  const cx = w / 2, cy = h * (wide ? 0.8 : 0.64);
  // Turned so Houston faces us, tilted a little so it sits above the middle.
  const lon0 = HOME[1] * R, lat0 = (HOME[0] - 14 * t) * R;
  const project = (lat, lon) => {
    const la = lat * R, lo = lon * R - lon0;
    const X = Math.cos(la) * Math.sin(lo), Y = Math.sin(la), Z = Math.cos(la) * Math.cos(lo);
    const y = Y * Math.cos(lat0) - Z * Math.sin(lat0), z = Y * Math.sin(lat0) + Z * Math.cos(lat0);
    return [cx + X * r, cy - y * r, z];
  };

  const g = x.createRadialGradient(cx - r * 0.25, cy - r * 0.3, r * 0.1, cx, cy, r);
  g.addColorStop(0, '#11151E');
  g.addColorStop(1, '#0A0D14');
  x.fillStyle = g;
  x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fill();

  // Meridians and parallels, like the splash globe.
  x.strokeStyle = 'rgba(255,255,255,0.07)';
  x.lineWidth = 1;
  const line = (pts) => {
    x.beginPath();
    let down = false;
    for (const [a, b] of pts) {
      const [px, py, z] = project(a, b);
      if (z < 0) { down = false; continue; }
      if (down) x.lineTo(px, py); else x.moveTo(px, py);
      down = true;
    }
    x.stroke();
  };
  for (let lon = -180; lon < 180; lon += 30) line(Array.from({ length: 61 }, (_, i) => [-90 + i * 3, lon]));
  for (let lat = -60; lat <= 60; lat += 30) line(Array.from({ length: 121 }, (_, i) => [lat, -180 + i * 3]));
  x.strokeStyle = 'rgba(255,255,255,0.16)';
  x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.stroke();

  // The cities: a small point with a soft halo, dimmer toward the rim.
  for (const [lat, lon] of CITIES) {
    const [px, py, z] = project(lat, lon);
    if (z < 0.05) continue;
    const home = lat === HOME[0] && lon === HOME[1];
    const a = Math.min(1, z * 1.4);
    const rgb = home ? '255,18,56' : '236,238,245';
    const halo = (home ? 9 : 6) * Math.max(1, Math.min(3, r / m));
    const hg = x.createRadialGradient(px, py, 0, px, py, halo);
    hg.addColorStop(0, `rgba(${rgb},${0.32 * a})`);
    hg.addColorStop(1, `rgba(${rgb},0)`);
    x.fillStyle = hg;
    x.beginPath(); x.arc(px, py, halo, 0, Math.PI * 2); x.fill();
    x.fillStyle = `rgba(${rgb},${(home ? 1 : 0.8) * a})`;
    x.beginPath(); x.arc(px, py, home ? 2.4 : 1.5, 0, Math.PI * 2); x.fill();
  }
}
