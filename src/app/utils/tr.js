/**
 * Translation lookup that survives a missing key.
 *
 * The app's legacy `t` (AppContext) echoes the key back when nothing matches,
 * so an untranslated string prints as "sendOnWhatsapp" on a customer's receipt.
 * Every caller here passes an English fallback, which is what actually ships
 * until the locale files catch up.
 */
export function makeTr(t) {
  return (key, fallback) => {
    const value = t?.(key);
    return value && value !== key ? value : fallback;
  };
}
