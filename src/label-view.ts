import type { LabelData, Party } from './types';
import { isPartyEmpty } from './yaml';

export interface LabelRenderInput {
  data: LabelData;
  logoUrl: string | null;
  logoPath: string;
}

export interface FitResult {
  overflow: boolean;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function formatLocation(party: Party): string {
  const city = party.city.trim();
  const state = party.state.trim();
  const postal = party.postalCode.trim();
  const cityState = [city, state].filter(Boolean).join(', ');

  if (cityState && postal) return `${cityState} ${postal}`;
  return cityState || postal;
}

function createParty(party: Party, heading: string, emptyText: string): HTMLElement {
  const section = el('section', `label-party label-${heading.toLowerCase()}`);
  const inner = el('div', 'party-inner');
  inner.appendChild(el('h2', 'party-heading', heading));

  if (isPartyEmpty(party)) {
    inner.appendChild(el('div', 'party-empty', emptyText));
    section.appendChild(inner);
    return section;
  }

  const name = party.name.trim();
  if (name) inner.appendChild(el('div', 'party-name', name));

  const company = party.company.trim();
  if (company) inner.appendChild(el('div', 'party-company', company));

  const addressLines = party.address
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (addressLines.length) {
    const address = el('div', 'party-address');
    for (const line of addressLines) {
      address.appendChild(el('div', 'party-line', line));
    }
    inner.appendChild(address);
  }

  const location = formatLocation(party);
  if (location) inner.appendChild(el('div', 'party-line party-location', location));

  const country = party.country.trim();
  if (country) inner.appendChild(el('div', 'party-line party-country', country));

  const metaItems: Array<[string, string]> = [
    ['Phone', party.phone.trim()],
    ['Email', party.email.trim()],
    ['Tax ID', party.taxId.trim()],
  ];
  for (const [label, value] of metaItems) {
    if (!value) continue;
    const meta = el('div', 'party-meta');
    meta.appendChild(el('span', 'meta-label', `${label}:`));
    meta.appendChild(document.createTextNode(' '));
    meta.appendChild(el('span', 'meta-value', value));
    inner.appendChild(meta);
  }

  section.appendChild(inner);
  return section;
}

export function createLabelElement(input: LabelRenderInput): HTMLElement {
  const { data, logoUrl, logoPath } = input;
  const titleText = data.title.trim() || 'Shipping Label';
  const sheet = el('div', 'label-sheet');

  const left = el('aside', 'label-left');
  left.appendChild(el('div', 'label-accent'));

  const logoFrame = el('div', 'label-logo-frame');
  if (logoUrl) {
    const logo = el('img', 'label-logo');
    logo.src = logoUrl;
    logo.alt = `${titleText} logo`;
    logo.draggable = false;
    logoFrame.appendChild(logo);
  } else {
    const missing = el('div', 'label-logo-placeholder');
    missing.appendChild(el('strong', undefined, 'LOGO'));
    missing.appendChild(el('span', undefined, logoPath || 'logo.png'));
    logoFrame.appendChild(missing);
  }

  const titleWrap = el('div', 'label-title-wrap');
  const title = el('h1', 'label-title', titleText);
  titleWrap.appendChild(title);

  left.appendChild(logoFrame);
  left.appendChild(titleWrap);

  const right = el('main', 'label-right');
  right.appendChild(createParty(data.consignee, 'Consignee', 'No consignee details'));
  right.appendChild(el('div', 'label-rule'));
  right.appendChild(createParty(data.shipper, 'Shipper', 'No shipper details'));

  sheet.appendChild(left);
  sheet.appendChild(right);
  return sheet;
}

export function fitLabelText(sheet: HTMLElement): FitResult {
  let overflow = false;

  const titleWrap = sheet.querySelector<HTMLElement>('.label-title-wrap');
  const title = sheet.querySelector<HTMLElement>('.label-title');
  if (titleWrap && title) {
    let fits = false;
    for (let size = 24; size >= 8; size -= 0.5) {
      title.style.fontSize = `${size}pt`;
      if (
        titleWrap.scrollHeight <= titleWrap.clientHeight + 1 &&
        title.scrollWidth <= titleWrap.clientWidth + 1
      ) {
        fits = true;
        break;
      }
    }
    if (!fits) overflow = true;
  }

  const parties = sheet.querySelectorAll<HTMLElement>('.label-party');
  for (const party of parties) {
    const inner = party.querySelector<HTMLElement>('.party-inner');
    if (!inner) continue;

    let fits = false;
    for (let size = 10.5; size >= 5; size -= 0.25) {
      inner.style.fontSize = `${size}pt`;
      if (inner.scrollHeight <= inner.clientHeight + 1) {
        fits = true;
        break;
      }
    }
    if (!fits) overflow = true;
  }

  return { overflow };
}

export async function waitForImages(root: HTMLElement): Promise<void> {
  const images = Array.from(root.querySelectorAll('img'));
  await Promise.all(
    images.map(async (image) => {
      if (image.complete) {
        if (image.naturalWidth > 0) {
          try {
            await image.decode();
          } catch {
            // SVG or cached images may reject decode() even though they are usable.
          }
        }
        return;
      }

      await new Promise<void>((resolve) => {
        const finish = (): void => {
          image.removeEventListener('load', finish);
          image.removeEventListener('error', finish);
          resolve();
        };
        image.addEventListener('load', finish);
        image.addEventListener('error', finish);
      });
    }),
  );
}
