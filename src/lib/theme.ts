// Couleurs de la PWA (DESIGN.md § 9) : la brume de la charte, même valeur que --mist dans
// globals.css (verrouillé par tests/design/tokens.test.ts et src/app/manifest.test.ts).
export const THEME_COLOR = "#E8ECF5";
// Fond de l'écran de lancement (manifeste) : la brume aussi, pour enchaîner sans flash sur la page.
export const BACKGROUND_COLOR = THEME_COLOR;
// Thème sombre (BRAIN-77) : fond de la charte sombre, utilisé pour `theme-color` quand le thème est
// sombre. Le manifeste garde le clair (theme_color, background_color) : il est statique et ne peut
// pas suivre la préférence de l'utilisateur.
export const THEME_COLOR_DARK = "#1C1E22";
