// File loading, links and saving when opened from a local server
import { Trouble } from "./words.js";

export async function read(name) {
  const r = await fetch(new URL("lib/" + name, import.meta.url));
  if (!r.ok) throw new Trouble([`Could not read lib/${name} (${r.status}). See "Run the page" in web/README.md.`, `lib/${name} を読めません（${r.status}）。web/README.ja.md の「画面を動かす」を見てください。`]);
  return new Uint8Array(await r.arrayBuffer());
}
/** Link that opens state query */
export const address = (query) => location.href.split("#")[0] + "#" + query;
/** State in the opened link */
export const query = () => location.hash.slice(1);
/** Saves a file and returns the saved name */
export async function keep(name, bytes) {
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([bytes], { type: "model/gltf-binary" })), download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return name;
}
