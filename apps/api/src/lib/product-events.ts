/**
 * The closed set of aggregate product events the web client may report.
 *
 * Closed on purpose: the endpoint is public and writes to the traffic counter,
 * so free-form names would let a caller fill the dashboard with noise. Nothing
 * here carries an identifier, a session, a query or a passage key -- an event is
 * a name and a count, nothing more.
 */
export const WEB_EVENTS = [
  'search',
  'search_suggest',
  'passage_open',
  'read_open',
  'save',
  'unsave',
  'compare',
  'weigh',
  'cross_examine',
  'lexicon_lookup',
  'journey_open',
  'tts_play',
  'donate_click',
] as const;

export type WebEvent = (typeof WEB_EVENTS)[number];

const ALLOWED = new Set<string>(WEB_EVENTS);

export function isWebEvent(value: string): value is WebEvent {
  return ALLOWED.has(value);
}
