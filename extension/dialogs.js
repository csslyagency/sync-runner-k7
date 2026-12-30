// Pop-up messages of the page's own (alert, confirm, prompt) stop everything on it until somebody presses OK. While
// ColdDoor fills or submits, they're written down here instead, and the page goes on; right after, they work as
// before. Runs in the page's own world, so it must not use anything from outside its own body.
//
//   hold     from now on, for three minutes at most (should the extension stop halfway, the page gets them back)
//   read     what was said since the last look
//   release  the same, and gives the page its pop-ups back
//
// "Are you sure?" is answered with no, and "Type your…" with nothing: neither is ColdDoor's to answer. The message
// then comes to you.
export function colddoorDialogs(mode) {
  const KEY = "__colddoorDialogs";
  const had = window[KEY];
  if (mode === "hold") {
    if (had) return void (had.until = Date.now() + 180_000);
    const real = { alert: window.alert, confirm: window.confirm, prompt: window.prompt };
    const box = { until: Date.now() + 180_000, said: [], real, ours: {} };
    const instead = (kind, answer) =>
      function (text, ...rest) {
        if (window[KEY] !== box || Date.now() > box.until) return real[kind].call(window, text, ...rest);
        const say = String(text ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
        const last = box.said.find((x) => x.text === say && x.kind === kind);
        if (last) last.times++;
        else if (box.said.length < 20) box.said.push({ kind, text: say, times: 1 });
        return answer;
      };
    box.ours = { alert: instead("alert", undefined), confirm: instead("confirm", false), prompt: instead("prompt", null) };
    Object.defineProperty(window, KEY, { value: box, configurable: true, enumerable: false });
    Object.assign(window, box.ours);
    return;
  }
  if (!had) return [];
  const said = had.said.splice(0);
  if (mode === "release") {
    for (const kind of ["alert", "confirm", "prompt"]) if (window[kind] === had.ours[kind]) window[kind] = had.real[kind];
    delete window[KEY];
  }
  return said;
}
