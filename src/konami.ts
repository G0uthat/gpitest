// This is a UI shortcut, not a password or permission check.
const sequence = ['ArrowUp','ArrowUp','ArrowDown','ArrowDown','ArrowLeft','ArrowRight','ArrowLeft','ArrowRight','b','a'];
export function createKonamiMatcher(maxGapMs = 4000) {
  let keys: string[] = [];
  let lastKeyAt: number | null = null;
  function reset() { keys = []; lastKeyAt = null; }
  return {
    reset,
    push(key: string, now: number): boolean {
      if (lastKeyAt !== null && (now < lastKeyAt || now - lastKeyAt > maxGapMs)) reset();
      lastKeyAt = now;
      keys.push(key.length === 1 ? key.toLowerCase() : key);
      if (keys.length > sequence.length) keys.shift();
      const matched = keys.length === sequence.length && keys.every((k, i) => k === sequence[i]);
      if (matched) reset();
      return matched;
    },
  };
}
