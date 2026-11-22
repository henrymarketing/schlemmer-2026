/**
 * One-off (re-runnable) normaliser for the list pages' JSON.
 *
 * The Webflow scrape stores every entry as a single `titleHtml` blob:
 *   <p class="schlemmer-text news"><span class="highlight">Name</span>dates<br>place…</p>
 * This script adds structured fields next to the original HTML (nothing is removed):
 *   title     plain-text heading (first .highlight span)
 *   metaHtml  titleHtml minus that heading, Webflow classes and zero-width junk stripped
 *   year      number | null   (drives year groups + jump nav)
 *   kind      category label  (drives filter chips)
 *   dateText  short human date shown in the entry rail
 * Year/kind/date come from the hand-checked table below — the source text is too
 * irregular to parse reliably. Remember entries additionally get `lifespan`, and the
 * stray "Names and Links" fragments are merged into the entry they belong to.
 *
 * Run: npx tsx scripts/normalize-entries.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { load } from 'cheerio';

type Img = Record<string, string | undefined>;
interface Entry {
  titleHtml: string;
  bodyHtml: string;
  images: Img[];
  detailLinks: { href: string; label: string }[];
  audioEmbed?: string;
  [k: string]: unknown;
}

const ZW = /[\u200b-\u200d\ufeff]/g;
const NBSP = /\u00a0/g;

const clean = (s: string) => s.replace(ZW, '').replace(NBSP, ' ').replace(/:\s*$/, '').replace(/\s+/g, ' ').trim();

function split(titleHtml: string) {
  const $ = load(titleHtml.replace(ZW, ''), null, false);
  const p = $('p').first();
  const hl = $('.highlight').first();
  // the top-level node inside <p> that holds the heading (it may be wrapped in <a>)
  const up = hl.parentsUntil(p);
  const top = up.length ? up.last() : hl;
  const titleHref = top.is('a') ? top.attr('href') : undefined;
  hl.find('br').replaceWith(' ');
  const title = clean(hl.text());
  // a second highlight directly after the first is an alternate spelling (e.g. 磯崎 新)
  let titleAlt: string | undefined;
  const next = top.next();
  if (next.is('.highlight')) {
    next.find('br').replaceWith(' ');
    titleAlt = clean(next.text()) || undefined;
    next.remove();
  }
  top.replaceWith('<br>');
  $('[class]').each((_, el) => {
    const keep = ($(el).attr('class') ?? '').split(/\s+/).filter((c) => c === 'schlemmer-link');
    keep.length ? $(el).attr('class', keep.join(' ')) : $(el).removeAttr('class');
  });
  let metaHtml = $.html() ?? '';
  // drop leading/trailing <br>s, runs of >2 <br>, and empty husks left behind
  for (let i = 0; i < 2; i++) {
    metaHtml = metaHtml
      .replace(/<(strong|span|em)>(\s|&nbsp;|<br>)*<\/\1>/g, (m) => (m.includes('<br>') ? '<br>' : ''))
      .replace(/(<br>\s*){3,}/g, '<br><br>')
      .replace(/(<p>)(\s|&nbsp;|<br>)+/g, '$1')
      .replace(/(<br>|\s|&nbsp;)+(<\/p>)/g, '$2')
      .replace(/<p>\s*<\/p>/g, '');
  }
  return { title, ...(titleAlt && { titleAlt }), ...(titleHref && { titleHref }), metaHtml };
}

const read = (f: string): Entry[] => JSON.parse(readFileSync(`src/data/${f}.json`, 'utf8'));
const write = (f: string, d: unknown) => writeFileSync(`src/data/${f}.json`, JSON.stringify(d, null, 2) + '\n');

// [kind, year, dateText]
type Ann = [string, number | null, string];

const communique: Ann[] = [
  ['Petition', null, 'Ongoing'],
  ['News', 2025, 'Autumn 2025'],
  ['News', 2024, '17 December 2024'],
  ['Talk', 2024, 'November 2024'],
  ['Project', 2024, '4 September 2024'],
  ['Exhibition', 2024, '16 June – 6 October 2024'],
  ['Exhibition', 2023, '17 November 2023 – 17 March 2024'],
  ['Talk', 2023, '9 November 2023'],
  ['Exhibition', 2023, '13 October 2023 – 25 February 2024'],
  ['Talk', 2023, '26 – 27 October 2023'],
  ['Publication', 2023, '2023'],
  ['Publication', 2022, '2022'],
  ['Exhibition', 2022, '22 October 2022 – 19 February 2023'],
  ['Publication', 2020, '2020'],
  ['Publication', 2019, '2019'],
  ['Publication', 2018, '2018'],
  ['Shop', null, ''],
];

const friends: Ann[] = [
  ['Music', 2024, '19 – 24 August 2024'],
  ['Conversation', 2024, '21 January 2024'],
  ['Press', 2024, '9 February 2024'],
  ['Exhibition', 2024, 'Until 11 February 2024'],
  ['Exhibition', 2024, 'Until 19 February 2024'],
  ['Conversation', 2023, '25 November 2023'],
  ['Exhibition', 2023, 'From 4 November 2023'],
  ['Exhibition', 2023, '25 October 2023 – 13 January 2024'],
  ['Exhibition', 2023, '27 October 2023 – 25 February 2024'],
  ['Exhibition', 2023, '11 October 2023 – 11 February 2024'],
  ['Exhibition', 2023, '29 September 2023 – 14 January 2024'],
  ['Exhibition', 2023, '8 October 2023 – 28 January 2024'],
  ['Exhibition', 2023, '27 October 2023 – 18 February 2024'],
  ['Publication', 2022, '2022'],
  ['Exhibition', 2023, '28 January – 7 May 2023'],
  ['Initiative', null, 'Ongoing'],
];

const features: { slug: string; dateText: string; year: number }[] = [
  { slug: 'mizmorim-kammermusik-festival', dateText: '24 – 31 January 2024', year: 2024 },
  { slug: 'die-soldaten', dateText: '18 January 2024', year: 2024 },
];

function slugify(s: string) {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function annotate(file: string, ann: Ann[]) {
  const d = read(file);
  if (d.length !== ann.length) throw new Error(`${file}: ${d.length} entries, ${ann.length} annotations`);
  write(
    file,
    d.map((e, i) => {
      const [kind, year, dateText] = ann[i];
      return { ...e, ...split(e.titleHtml), kind, year, dateText };
    }),
  );
}

annotate('communique', communique);
annotate('friends', friends);

// Features
{
  const d = read('features');
  write(
    'features',
    d.map((e, i) => ({ ...e, ...split(e.titleHtml), ...features[i] })),
  );
}

// We Remember: lifespan = first line after the name; merge "Names and Links" fragments.
{
  const d = read('remember');
  const out: Entry[] = [];
  for (const e of d) {
    const { title, metaHtml } = split(e.titleHtml);
    if (/^names and links/i.test(title)) {
      const parent = out[out.length - 1];
      parent.linksHtml = metaHtml;
      parent.images = [...parent.images, ...e.images];
      continue;
    }
    const $ = load(metaHtml, null, false);
    const firstLine = ($('p').first().html() ?? '').split(/<br\s*\/?>/)[0];
    const lifespan = load(firstLine, null, false).text().replace(NBSP, ' ').replace(/\s*[-–]\s*/, ' – ').trim();
    const rest = metaHtml.replace(firstLine, '').replace(/(<p>)(\s|&nbsp;|<br>)+/, '$1');
    const years = lifespan.match(/\d{4}/g) ?? [];
    out.push({
      ...e,
      ...split(e.titleHtml),
      slug: slugify(title),
      lifespan,
      died: years.length ? Number(years[years.length - 1]) : null,
      metaHtml: rest,
    });
  }
  write('remember', out);
}

console.log('normalised communique, friends, features, remember');
