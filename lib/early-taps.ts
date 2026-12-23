/**
 * On a slow connection the page can be read a few seconds before its scripts arrive, and a tap on a
 * button in between used to be lost. This tiny script (sent with the page itself) remembers those
 * taps, shows them as pending, and components/EarlyTaps.tsx carries them out once the page is ready.
 * Links work without scripts, and a form sent too early is sent again by React itself, so they're left alone.
 */
export const EARLY_TAPS_SCRIPT = `(function(){var q=[];function h(e){var b=e.target&&e.target.closest&&e.target.closest("button");if(!b||b.disabled||(b.type==="submit"&&b.form))return;for(var k in b)if(k.indexOf("__reactProps")===0)return;e.preventDefault();e.stopPropagation();if(q.indexOf(b)<0)q.push(b);b.setAttribute("data-early","")}addEventListener("click",h,true);window.__earlyTaps=function(){removeEventListener("click",h,true);var l=q;q=[];return l}})()`;
