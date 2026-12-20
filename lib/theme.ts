/** The look (light or dark) is kept per browser, under this key. */
export const THEME_KEY = "colddoor-theme";

/** Runs before the page paints, so a dark page never flashes white. Light unless you chose otherwise. */
export const THEME_SCRIPT = `try{var t=localStorage.getItem("${THEME_KEY}")||"light";if(t==="dark"||(t==="system"&&matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.classList.add("dark")}catch(e){}`;
