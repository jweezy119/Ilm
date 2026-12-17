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
  'pricing_view',
  'checkout_click_scholar',
  'checkout_click_scholar_annual',
  'checkout_click_scholar_contact',
  'checkout_click_api',
  'checkout_click_api_contact',
  'checkout_click_pack',
  'checkout_click_pack_contact',
  'checkout_click_class',
  'checkout_click_class_contact',
  'checkout_click_institutional',
  'purchase_complete',
  'free_key_claimed',
  'free_key_activated',
  'license_activated',
  'workspace_export',
  'install_accepted',
  'install_installed',
] as const;

export type WebEvent = (typeof WEB_EVENTS)[number];

const ALLOWED = new Set<string>(WEB_EVENTS);

export function isWebEvent(value: string): value is WebEvent {
  return ALLOWED.has(value);
}
