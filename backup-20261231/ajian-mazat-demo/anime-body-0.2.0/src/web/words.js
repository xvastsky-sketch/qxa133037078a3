// Screen words. Text is written where used, as [English, Japanese] pairs. English is standard; this browser remembers the choice
const LANGS = ["en", "ja"], KEY = "anime-body-language", rewrite = [];
const kept = () => { try { return localStorage.getItem(KEY); } catch { return null; } }; // browsers that block storage start in English every time
let now = Math.max(0, LANGS.indexOf(kept()));

/** A pair gives the current language's text. A plain string stays as it is */
export const say = (words) => (Array.isArray(words) ? words[now] : words);
export const language = () => LANGS[now];
/** Puts words into the text or attribute name of element e, and again when the language changes */
export function put(e, name, words) {
  const write = () => { if (name in e) e[name] = say(words); else e.setAttribute(name, say(words)); };
  rewrite.push(write);
  write();
  return e;
}
/** Switches language. Values and selections on screen stay */
export function speak(name) {
  now = Math.max(0, LANGS.indexOf(name));
  try { localStorage.setItem(KEY, language()); } catch { /* the screen still switches even if it cannot be remembered */ }
  document.documentElement.lang = language();
  rewrite.forEach((f) => f());
}
/** Text written in index.html. English is the content, Japanese is data-ja (data-ja-label for the spoken name) */
export function readPage() {
  for (const e of document.querySelectorAll("[data-ja]")) put(e, "textContent", [e.textContent, e.dataset.ja]);
  for (const e of document.querySelectorAll("[data-ja-label]")) put(e, "aria-label", [e.getAttribute("aria-label"), e.dataset.jaLabel]);
  document.documentElement.lang = language();
}
/** Failure shown to the user. words is a pair */
export class Trouble extends Error {
  constructor(words) { super(words[0]); this.words = words; }
}
/** Pair describing a failure. Library and browser messages stay in their original text */
export const reason = (e) => e.words ?? [e.message, e.message];
