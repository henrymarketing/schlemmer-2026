/**
 * Pulls the four KnightLab TimelineJS Google Sheets once, self-hosts their images
 * as responsive WebP, and writes clean JSON consumed by <Chronicle>.
 *
 *   npm run timelines            # fetch sheets + images (skips images already on disk)
 *   npm run timelines -- --force # re-download and re-encode every image
 *
 * Output (committed — the build never touches Google, KnightLab or Webflow):
 *   src/data/timelines/<slug>.json
 *   public/images/timeline/<slug>/<n>-{640,1200,1800}.webp
 */
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { load } from 'cheerio';
import sharp from 'sharp';

const SHEETS: Record<string, string> = {
  'oskar-schlemmer': '1S9aidM2gIc2zrm5cQ2dGV1ABFo4q7_cNWaVeMjWVwa8',
  'triadic-ballet': '1If1qNbXIuTXJOoCg4Q9s-yMOiwcg_sB6K4lgc7-fK8A',
  'ute-jaina-schlemmer': '1GRnq6g_BHG08HnjM-ZAWvN07NLre9D19x0g66p7r6GI',
  'c-raman-schlemmer': '1Hd9deBWgsb65W6GDuYK5JhmH3SIufiCml_WMwyJD5Nw',
};
const WIDTHS = [640, 1200, 1800];
const FORCE = process.argv.includes('--force');
const csvUrl = (id: string) =>
  `https://sheets-proxy.knightlab.com/proxy/https://docs.google.com/spreadsheets/d/${id}/pub?output=csv`;

/** RFC 4180 CSV → array of objects keyed by header. */
function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') (field += '"'), i++;
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') row.push(field), (field = '');
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field), rows.push(row), (row = []), (field = '');
    } else field += c;
  }
  if (field || row.length) row.push(field), rows.push(row);
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}

const LINEBREAK = /\r?\n|\u2028/g;

/** Keep only harmless inline markup; turn sheet line breaks into <br>. */
function sanitize(html: string): string {
  const $ = load(html.replace(LINEBREAK, '<br>'), null, false);
  $('*').each((_, el) => {
    const tag = (el as { tagName: string }).tagName.toLowerCase();
    if (!['a', 'br', 'em', 'i', 'strong', 'b', 'p'].includes(tag)) {
      $(el).replaceWith($(el).contents());
      return;
    }
    const href = tag === 'a' ? $(el).attr('href') : undefined;
    for (const name of Object.keys((el as { attribs: Record<string, string> }).attribs)) $(el).removeAttr(name);
    if (href && /^https?:/.test(href)) $(el).attr({ href, target: '_blank', rel: 'noopener noreferrer' });
  });
  return ($.html() ?? '')
    // hard-wrapped lines inside a sentence: "in front<br>of the house" → "in front of the house"
    .replace(/([^>.:;!?”"])\s*<br>\s*(?=[a-zà-ÿ])/g, '$1 ')
    .replace(/(<br>\s*){3,}/g, '<br><br>')
    .replace(/^(\s|<br>)+|(\s|<br>)+$/g, '');
}

const plain = (s: string) => s.replace(LINEBREAK, ' ').replace(/\s+/g, ' ').trim();

async function saveImage(url: string, dir: string, n: number) {
  const base = `${dir}/${n}`;
  const files = WIDTHS.map((w) => `${base}-${w}.webp`);
  if (!FORCE && files.every((f) => existsSync(`public${f}`))) {
    const meta = await sharp(`public${files[0]}`).metadata();
    return { base, ratio: meta.width! / meta.height! };
  }
  const res = await fetch(url.trim());
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const img = sharp(buf).rotate();
  const { width = 0, height = 1 } = await img.metadata();
  for (const w of WIDTHS) {
    await img
      .clone()
      .resize({ width: Math.min(w, width), withoutEnlargement: true })
      .webp({ quality: 80 })
      .toFile(`public${base}-${w}.webp`);
  }
  return { base, ratio: width / height };
}

for (const [slug, id] of Object.entries(SHEETS)) {
  const res = await fetch(csvUrl(id));
  if (!res.ok) throw new Error(`${slug}: ${res.status}`);
  const rows = parseCsv(await res.text());
  const dir = `/images/timeline/${slug}`;
  mkdirSync(`public${dir}`, { recursive: true });

  const entries = [];
  let n = 0;
  for (const r of rows) {
    if (!r.Year || r.Type === 'title') continue;
    n++;
    const image = r.Media
      ? {
          ...(await saveImage(r.Media, dir, n)),
          alt: plain(r['Media Caption'] || r.Headline),
          caption: plain(r['Media Caption']),
          credit: plain(r['Media Credit']),
        }
      : undefined;
    entries.push({
      id: `${slug}-${n}`,
      year: Number(r.Year),
      month: r.Month ? Number(r.Month) : undefined,
      day: r.Day ? Number(r.Day) : undefined,
      endYear: r['End Year'] && r['End Year'] !== r.Year ? Number(r['End Year']) : undefined,
      displayDate: r['Display Date'] || undefined,
      headline: sanitize(r.Headline),
      text: sanitize(r.Text),
      image,
    });
    process.stdout.write('.');
  }
  entries.sort((a, b) => a.year - b.year || (a.month ?? 0) - (b.month ?? 0) || (a.day ?? 0) - (b.day ?? 0));
  mkdirSync('src/data/timelines', { recursive: true });
  writeFileSync(`src/data/timelines/${slug}.json`, JSON.stringify({ slug, source: id, entries }, null, 2) + '\n');
  console.log(`\n${slug}: ${entries.length} entries, ${entries.filter((e) => e.image).length} images`);
}
