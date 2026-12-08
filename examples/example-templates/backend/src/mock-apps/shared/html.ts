/**
 * Plain server-rendered HTML for the pretend apps' pages. Each app passes
 * its own brand (name, color, logo letter), so they look like separate
 * products rather than parts of Acme.
 */

export interface Brand {
  name: string;
  /** Main color, such as #4f46e5. */
  color: string;
  /** Letter shown in the logo square. */
  logo: string;
  tagline: string;
}

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Escapes text for HTML. Use it for every value that isn't markup. */
export const escapeHtml = (value: unknown): string =>
  String(value ?? "").replace(/[&<>"']/g, (char) => ESCAPES[char]);

/** Tag for a template literal of trusted markup. Interpolations are escaped unless wrapped in `raw`. */
export class Raw {
  readonly html: string;
  constructor(html: string) {
    this.html = html;
  }
}
export const raw = (html: string) => new Raw(html);

export function html(strings: TemplateStringsArray, ...values: unknown[]): Raw {
  let out = strings[0];
  values.forEach((value, i) => {
    const render = (v: unknown): string =>
      v instanceof Raw
        ? v.html
        : Array.isArray(v)
          ? v.map(render).join("")
          : escapeHtml(v);
    out += render(value) + strings[i + 1];
  });
  return raw(out);
}

export function page(
  brand: Brand,
  options: {
    title: string;
    body: Raw;
    header?: Raw;
    refreshSeconds?: number;
    narrow?: boolean;
  },
): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${options.refreshSeconds ? `<meta http-equiv="refresh" content="${options.refreshSeconds}">` : ""}
<title>${escapeHtml(options.title)} · ${escapeHtml(brand.name)}</title>
<style>
  :root { --brand: ${brand.color}; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; color: #1f2937; background: #f3f4f6; }
  header { display: flex; align-items: center; gap: 12px; padding: 12px 24px; background: var(--brand); color: white; }
  header .logo { width: 32px; height: 32px; border-radius: 8px; background: white; color: var(--brand); display: grid; place-items: center; font-weight: 800; }
  header .name { font-weight: 700; font-size: 18px; }
  header .spacer { flex: 1; }
  header form { margin: 0; }
  header button { background: transparent; border: 1px solid rgba(255,255,255,.6); color: white; padding: 4px 10px; border-radius: 6px; cursor: pointer; }
  main { max-width: ${options.narrow ? "440px" : "1100px"}; margin: 32px auto; padding: 0 16px; }
  .card { background: white; border-radius: 12px; box-shadow: 0 1px 3px rgba(0,0,0,.08); padding: 24px; }
  h1 { font-size: 22px; margin: 0 0 8px; }
  .muted { color: #6b7280; font-size: 13px; }
  label { display: block; font-weight: 600; margin: 12px 0 4px; }
  input { width: 100%; padding: 8px 10px; border: 1px solid #d1d5db; border-radius: 8px; font: inherit; }
  .button { display: inline-block; border: 0; border-radius: 8px; padding: 9px 16px; font: inherit; font-weight: 600; cursor: pointer; background: var(--brand); color: white; text-decoration: none; }
  .button.secondary { background: #e5e7eb; color: #1f2937; }
  .actions { display: flex; gap: 8px; margin-top: 20px; }
  ul.scopes { padding-left: 20px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid #e5e7eb; vertical-align: top; }
  th { font-size: 12px; text-transform: uppercase; color: #6b7280; }
  .pill { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 12px; background: #e5e7eb; }
  .pill.brand { background: var(--brand); color: white; }
  .layout { display: grid; grid-template-columns: 220px 1fr; gap: 16px; }
  .sidebar a { display: block; padding: 6px 10px; border-radius: 6px; color: inherit; text-decoration: none; }
  .sidebar a.active { background: var(--brand); color: white; }
  .message { padding: 10px 0; border-bottom: 1px solid #f3f4f6; }
  .message .author { font-weight: 700; }
  .error { color: #b91c1c; }
</style>
</head>
<body>
<header>
  <div class="logo">${escapeHtml(brand.logo)}</div>
  <div class="name">${escapeHtml(brand.name)}</div>
  <div class="muted" style="color: rgba(255,255,255,.8)">${escapeHtml(brand.tagline)}</div>
  <div class="spacer"></div>
  ${options.header?.html ?? ""}
</header>
<main>${options.body.html}</main>
</body>
</html>`;
}
