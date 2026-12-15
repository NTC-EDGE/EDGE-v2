import { Platform } from 'react-native';

const PASSWORD_REVEAL_STYLE_ID = 'edge-hide-native-password-reveal';

const PASSWORD_REVEAL_CSS = `
  input::-ms-reveal,
  input::-ms-clear {
    display: none !important;
    width: 0 !important;
    height: 0 !important;
  }
  input::-webkit-contacts-auto-fill-button,
  input::-webkit-credentials-auto-fill-button {
    visibility: hidden !important;
    display: none !important;
    pointer-events: none !important;
    height: 0 !important;
    width: 0 !important;
    margin: 0 !important;
  }
  /* Suppress native browser focus outlines so inner boxes never appear inside styled input containers */
  input,
  textarea,
  select,
  input:focus,
  input:focus-visible,
  textarea:focus,
  textarea:focus-visible,
  select:focus,
  select:focus-visible {
    outline: none !important;
    outline-width: 0 !important;
    outline-style: none !important;
    outline-color: transparent !important;
  }
  input[type="search"]::-webkit-search-decoration,
  input[type="search"]::-webkit-search-cancel-button,
  input[type="search"]::-webkit-search-results-button,
  input[type="search"]::-webkit-search-results-decoration {
    -webkit-appearance: none;
    appearance: none;
  }
  /* Prevent focusable Pressable wrappers inside the universal search bar from showing browser focus borders */
  #edge-global-search-root *:focus,
  #edge-global-search-root *:focus-visible {
    outline: none !important;
    outline-style: none !important;
  }
  /* Soften all input placeholders so hints are never mistaken for actual entered values */
  input::placeholder,
  textarea::placeholder {
    opacity: 0.56 !important;
    font-weight: 400 !important;
  }
  /* Dark header inline search already sets an explicit calibrated rgba placeholder color */
  #edge-global-search-root input::placeholder {
    opacity: 1 !important;
  }
`;

/**
 * Injects Web CSS to suppress browser-native password reveal icons, inner focus outlines,
 * and overly bold placeholders across all form and search inputs.
 */
export function injectPasswordRevealStyles(): void {
  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    const existing = document.getElementById(PASSWORD_REVEAL_STYLE_ID);
    if (existing !== null) {
      if (existing.innerHTML !== PASSWORD_REVEAL_CSS) {
        existing.innerHTML = PASSWORD_REVEAL_CSS;
      }
      return;
    }
    const styleEl = document.createElement('style');
    styleEl.id = PASSWORD_REVEAL_STYLE_ID;
    styleEl.innerHTML = PASSWORD_REVEAL_CSS;
    document.head.appendChild(styleEl);
  }
}
