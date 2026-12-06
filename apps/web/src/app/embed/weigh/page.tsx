import type { Metadata } from 'next';
import { fetchWeighForMeta } from '@/lib/server-api';
import { getTextChipClass, getTextLabel, percent } from '@/lib/utils';
import { EmbedFrame } from '../EmbedFrame';

const OVERALL_LABEL: Record<string, string> = {
  supported: 'Supported',
  mixed: 'Mixed',
  contradicted: 'Contradicted',
  addressed: 'Addressed',
  unaddressed: 'Not addressed',
  unknown: 'Undecided',
};

const VERDICT_STYLE: Record<string, string> = {
  addressed: 'border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  partial: 'border-amber-500/20 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  unaddressed: 'border-red-500/20 bg-red-500/10 text-red-700 dark:text-red-300',
  unknown: 'border-line bg-panel text-fg-muted',
};

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ input?: string }>;
}): Promise<Metadata> {
  const { input } = await searchParams;
  return { title: input ? `Ilm · ${input}` : 'Ilm weighing widget' };
}

/** A statement or question weighed against the chosen traditions, as a compact card. */
export default async function EmbedWeighPage({
  searchParams,
}: {
  searchParams: Promise<{ input?: string; texts?: string }>;
}) {
  const { input: raw, texts: rawTexts } = await searchParams;
  const input = (raw ?? '').trim();
  const texts = (rawTexts ?? '').split(',').map((text) => text.trim()).filter(Boolean);

  const result = input ? await fetchWeighForMeta(input, texts) : null;

  return (
    <EmbedFrame>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-sm font-semibold text-fg">{input ? <>“{input}”</> : 'Weigh a claim'}</h1>
        {result ? (
          <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-widest ${VERDICT_STYLE[result.overall] ?? VERDICT_STYLE.unknown}`}>
            {OVERALL_LABEL[result.overall] ?? result.overall}
          </span>
        ) : null}
      </header>

      {!input ? (
        <p className="rounded-xl border border-line bg-panel/40 p-4 text-sm text-fg-muted">
          Add a claim to the widget URL, for example <span className="font-mono">?input=Mercy is required</span>.
        </p>
      ) : !result ? (
        <p className="rounded-xl border border-line bg-panel/40 p-4 text-sm text-fg-muted">
          Weighing is unavailable right now.
        </p>
      ) : result.traditions.length === 0 ? (
        <p className="rounded-xl border border-line bg-panel/40 p-4 text-sm text-fg-muted">
          No passage in the selected traditions matched.
        </p>
      ) : (
        <div className="space-y-3">
          {result.traditions.map((tradition) => (
            <section key={tradition.textId} className="rounded-xl border border-line bg-panel/40 p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className={getTextChipClass(tradition.textId)}>{getTextLabel(tradition.textId)}</span>
                <span className="flex items-center gap-2 text-[11px] text-fg-faint">
                  <span className="font-mono">{percent(tradition.addressed)}</span>
                  <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${VERDICT_STYLE[tradition.verdict] ?? VERDICT_STYLE.unknown}`}>
                    {tradition.verdict}
                  </span>
                </span>
              </div>

              <ul className="space-y-2">
                {tradition.evidence
                  .filter((item) => item.stance !== 'unrelated')
                  .slice(0, 2)
                  .map((item) => (
                    <li key={item.passageKey} className="border-t border-line-soft pt-2 first:border-0 first:pt-0">
                      <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="font-medium text-fg">{item.reference}</span>
                        <span className="flex items-center gap-1.5">
                          <span className="rounded-full border border-line px-1.5 py-0.5 uppercase tracking-wider text-fg-muted">
                            {item.stance}
                          </span>
                          <span className="font-mono text-fg-faint">{percent(item.strength)}</span>
                        </span>
                      </div>
                      <p className="text-sm leading-relaxed text-fg">{item.translation}</p>
                    </li>
                  ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </EmbedFrame>
  );
}
