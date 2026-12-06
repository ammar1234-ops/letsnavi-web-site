// When each scene's parts play, as shares of its scroll (0 to 1). Shared by
// story.js (the words) and world.js (the city and the phone).
//
// STORY: the city's own story runs over this first share of the scroll.
// PHONE: the app's guided walkthrough. The phone rises in, its screen plays a
// real recording of app.letsnavi.com (assets/onyx/app/) as you scroll, and,
// unless it ends the scene, it lowers out again.
export const STORY = { hero: 0.5, problem: 0.55, how: 0.58, business: 0.45, final: 1 };
export const PHONE = { hero: [0.5, 1], problem: [0.55, 1], how: [0.58, 1], business: [0.45, 0.9], final: [0.06, 0.5] };

const clamp = (v) => Math.min(1, Math.max(0, v));
// How far through its recording the phone's screen is at p (-1: no phone).
export function phoneAt(name, p) {
  const w = PHONE[name];
  if (!w || p < w[0] || p > w[1]) return -1;
  const [a, b] = [w[0] + 0.1, w[1] - (w[1] < 1 ? 0.09 : 0.03)];
  return clamp((p - a) / (b - a));
}
