// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import type { HistoricalContext } from '@ilm/shared';
import { ProvenanceFlip } from './ProvenanceCard';
import messages from '../../messages/en.json';

/*
 * Rendered with the app's own React 19 and react-dom/client rather than a
 * testing library. vitest.config.ts aliases React so every dependency uses the
 * same copy, as the Next bundler does at runtime.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HISTORICAL: HistoricalContext = {
  textId: 'nt',
  claims: [
    {
      kind: 'composition',
      startYear: 90,
      endYear: 110,
      basis: 'scholarly_consensus',
      label: 'Critical consensus',
      source: 'Brown, An Introduction to the New Testament (1997)',
      review: { status: 'unreviewed' },
    },
  ],
  origin: { place: 'Ephesus', source: 'Brown, An Introduction to the New Testament (1997)' },
};

let root: Root | null = null;
let container: HTMLDivElement | null = null;

async function renderCard(historical?: HistoricalContext): Promise<HTMLDivElement> {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <ProvenanceFlip facts={[['Tradition', 'New Testament']]} historical={historical} />
      </NextIntlClientProvider>
    );
  });
  return container;
}

afterEach(async () => {
  await act(async () => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

function button(el: HTMLElement, name: RegExp): HTMLButtonElement {
  const found = [...el.querySelectorAll('button')].find((candidate) => name.test(candidate.textContent ?? ''));
  if (!found) throw new Error(`no button matching ${name}`);
  return found;
}

async function click(el: HTMLElement): Promise<void> {
  await act(async () => {
    el.click();
  });
}

/** The face the toggle says it controls. */
function controlledFace(toggle: HTMLElement): HTMLElement {
  const id = toggle.getAttribute('aria-controls');
  const face = id ? document.getElementById(id) : null;
  if (!face) throw new Error('toggle does not control an element');
  return face;
}

describe('ProvenanceFlip', () => {
  it('starts on the facts face and hides the history from assistive tech', async () => {
    const el = await renderCard(HISTORICAL);
    const toggle = button(el, /show historical context/i);

    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(controlledFace(toggle).getAttribute('aria-hidden')).toBe('true');
    expect(controlledFace(toggle).hasAttribute('inert')).toBe(true);
    expect(el.textContent).toContain('New Testament');
  });

  it('flips to the sourced history face and back', async () => {
    const el = await renderCard(HISTORICAL);
    const toggle = button(el, /show historical context/i);

    await click(toggle);

    const back = controlledFace(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(back.getAttribute('aria-hidden')).toBe('false');
    expect(back.hasAttribute('inert')).toBe(false);
    expect(back.textContent).toContain('90 CE – 110 CE');
    expect(back.textContent).toContain('Critical consensus');
    expect(back.textContent).toContain('Unreviewed');
    expect(back.textContent).toContain('Ephesus');

    await click(button(el, /back to passage facts/i));
    expect(button(el, /show historical context/i).getAttribute('aria-expanded')).toBe('false');
  });

  it('does not mark a reviewed claim as unreviewed', async () => {
    const el = await renderCard({
      ...HISTORICAL,
      claims: [
        {
          ...HISTORICAL.claims[0],
          review: { status: 'reviewed', reviewer: 'A Scholar', reviewedAt: '2026-01-31' },
        },
      ],
    });
    await click(button(el, /show historical context/i));
    expect(el.textContent).not.toContain('Unreviewed');
  });

  it('says so plainly when nothing is recorded', async () => {
    const el = await renderCard(undefined);
    await click(button(el, /show historical context/i));
    expect(el.textContent).toContain('No dating recorded for this text yet.');
  });
});
