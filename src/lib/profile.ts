/**
 * Reads one of the scraped Webflow profile pages (src/data/html/<slug>.html) and
 * returns clean parts for <ProfilePage>: title lines, portrait, prose paragraphs,
 * and any remaining legacy HTML (e.g. Raman's interviews) — minus the KnightLab
 * timeline container, which <Chronicle> replaces.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { load } from 'cheerio';

export interface Profile {
  titleLines: string[];
  portrait?: { src: string; srcset?: string; alt: string; caption?: string };
  paragraphs: string[];
  extraHtml: string;
}

const ZW = /[\u200b-\u200d\ufeff]/g;

export function readProfile(slug: string): Profile {
  const html = readFileSync(resolve(`src/data/html/${slug}.html`), 'utf8').replace(ZW, '');
  const $ = load(html, null, false);

  $('.timeline').remove();
  $('iframe[src*="knightlab"]').closest('.w-embed').remove();

  const titleEl = $('.text-block-2').first();
  const titleLines = (titleEl.html() ?? '')
    .split(/<br\s*\/?>/)
    .map((s) => load(s, null, false).text().trim())
    .filter(Boolean);

  const img = $('img').first();
  const portrait = img.length
    ? {
        src: img.attr('src')!,
        srcset: img.attr('srcset'),
        alt: img.attr('alt') ?? '',
        caption: $('.ute-schlemmer-caption').first().text().trim() || undefined,
      }
    : undefined;

  const intro = $('p.schlemmer-text').first();
  const paragraphs = (intro.html() ?? '')
    .split(/<br\s*\/?>\s*<br\s*\/?>/)
    .map((p) => p.replace(/&nbsp;/g, ' ').replace(/^(\s|<br>)+|(\s|<br>)+$/g, '').trim())
    .filter(Boolean);

  // Everything after the intro paragraph that isn't the title/portrait block
  const extra = intro.nextAll();
  const extraHtml = extra.length ? $.html(extra) : '';

  return { titleLines, portrait, paragraphs, extraHtml };
}
