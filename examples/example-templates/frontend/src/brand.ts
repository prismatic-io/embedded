/**
 * Branding for the demo app. Solutions engineers: change these values, or set
 * the `VITE_*` variables at build time, to make the app look like a prospect's
 * product.
 *
 * - `VITE_BRAND_NAME`: the product name, such as "Globex".
 * - `VITE_BRAND_PRIMARY`: any CSS color, such as `#0f766e` or
 *   `oklch(0.6 0.15 180)`. It restyles every button, link, and focus ring
 *   through `--brand-primary` in `src/theme.css`.
 * - `VITE_BRAND_LOGO_URL`: an image URL, shown instead of the default mark.
 *
 * Prismatic's embedded screens (the hosted marketplace, the workflow builder,
 * and the configuration wizard) follow the app's light or dark mode and use
 * the font below. Their colors come from the custom theme you set in
 * Prismatic under Settings > Theme, so set the same primary color there.
 */

const env = import.meta.env;

export const brand = {
  name: env.VITE_BRAND_NAME || "Acme",
  tagline: "Customer operations for growing teams",
  /** An image URL for the logo, or `null` for the built-in mark. */
  logoUrl: env.VITE_BRAND_LOGO_URL || null,
  /** Overrides `--brand-primary` in `src/theme.css` when set. */
  primaryColor: env.VITE_BRAND_PRIMARY || null,
  /**
   * The Google Font Prismatic's embedded screens load, to match the app's
   * font. The app itself bundles Geist from `@fontsource-variable/geist`.
   */
  googleFont: "Geist",
  /** What the app calls its records. */
  records: {
    contact: { singular: "Contact", plural: "Contacts" },
    issue: { singular: "Issue", plural: "Issues" },
  },
} as const;

/** Applies the build-time overrides to the page. Call once, before render. */
export function applyBrand() {
  document.title = brand.name;
  if (brand.primaryColor) {
    document.documentElement.style.setProperty(
      "--brand-primary",
      brand.primaryColor,
    );
  }
}
