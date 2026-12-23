// After a form was filled: tells the extension when the page's text says that something was received, so an
// application you send on the page yourself (after its CAPTCHA, say) is written down with the site's own words.
// Sent to the page on its own, like form.js: it must not use anything from outside its own body.

export function colddoorWatch(words) {
  if (globalThis.colddoorWatching) return; // once per page (this name is the extension's own, the page can't see it)
  globalThis.colddoorWatching = true;
  const received = new RegExp(words.received, "iu");
  const until = Date.now() + 45 * 60_000;
  let timer = null;
  let last = "";
  const seen = new MutationObserver(() => {
    timer ??= setTimeout(look, 1500);
  });
  function look() {
    timer = null;
    if (Date.now() > until || !chrome.runtime?.id) return seen.disconnect(); // too long ago, or the extension was updated
    const says = received.exec(String(document.body?.innerText ?? "").slice(0, 20_000))?.[0] ?? "";
    if (!says || says === last) return;
    last = says;
    // the extension looks for itself: this only says that it's worth looking
    chrome.runtime.sendMessage({ type: "page-says" }, () => void chrome.runtime.lastError);
  }
  if (document.body) seen.observe(document.body, { childList: true, subtree: true, characterData: true });
}
