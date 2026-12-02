/**
 * Evaluate a sorted keyframe array [{ t, v }, ...] at a given localTime (seconds).
 * Returns fallbackValue if no keyframes exist.
 */
export function evaluateKeyframes(keyframesArr, localTime, fallbackValue) {
  if (!Array.isArray(keyframesArr) || keyframesArr.length === 0) {
    return fallbackValue;
  }
  const sorted = [...keyframesArr].sort((a, b) => a.t - b.t);
  if (localTime <= sorted[0].t) return sorted[0].v;
  if (localTime >= sorted[sorted.length - 1].t) return sorted[sorted.length - 1].v;

  for (let i = 0; i < sorted.length - 1; i++) {
    const k1 = sorted[i];
    const k2 = sorted[i + 1];
    if (localTime >= k1.t && localTime <= k2.t) {
      const span = k2.t - k1.t;
      if (span <= 0.0001) return k2.v;
      const ratio = (localTime - k1.t) / span;
      return k1.v + (k2.v - k1.v) * ratio;
    }
  }
  return fallbackValue;
}

/**
 * Upsert a keyframe at localTime (snapped to 0.05s).
 */
export function upsertKeyframe(keyframesArr, localTime, value) {
  const t = Math.max(0, Math.round(localTime * 20) / 20);
  const list = Array.isArray(keyframesArr) ? [...keyframesArr] : [];
  const existingIdx = list.findIndex(k => Math.abs(k.t - t) <= 0.15);
  if (existingIdx !== -1) {
    list[existingIdx] = { t, v: value };
  } else {
    list.push({ t, v: value });
  }
  return list.sort((a, b) => a.t - b.t);
}

/**
 * Remove a keyframe near localTime (within 0.25s), or remove the last one if none nearby.
 */
export function removeKeyframeNear(keyframesArr, localTime) {
  if (!Array.isArray(keyframesArr) || keyframesArr.length === 0) return [];
  const list = [...keyframesArr].sort((a, b) => a.t - b.t);
  let closestIdx = -1;
  let closestDist = Infinity;
  list.forEach((k, idx) => {
    const d = Math.abs(k.t - localTime);
    if (d < closestDist) {
      closestDist = d;
      closestIdx = idx;
    }
  });
  if (closestIdx !== -1 && closestDist <= 0.35) {
    list.splice(closestIdx, 1);
  } else {
    list.pop();
  }
  return list;
}
