'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Bookmark, Trash2, ExternalLink, FolderPlus, FileText, Check, Printer, X, Download, Upload, KeyRound, Share2 } from 'lucide-react';
import { Page, PageHeader, Empty } from '@/components/Shell';
import { CopyCitation } from '@/components/CopyCitation';
import { AddToJourney } from '@/components/AddToJourney';
import { SupportBanner } from '@/components/SupportBanner';
import { ReadingRoomBrowser } from '@/components/ReadingRoomBrowser';
import { api } from '@/lib/api';
import { track } from '@/lib/events';
import { useLibraryStore } from '@/store';
import { getTextLabel } from '@/lib/utils';

import type { LibraryEntry, WorkspaceBundle } from '@ilm/shared';

interface CollectionItem {
  id: string;
  name: string;
  passageCount: number;
  createdAt: string;
}

function LibraryView() {
  const t = useTranslations('library');
  const locale = useLocale();
  const [entries, setEntries] = useState<LibraryEntry[] | null>(null);
  const [collections, setCollections] = useState<CollectionItem[]>([]);
  const [activeCollection, setActiveCollection] = useState<string>('all');
  const [newCollectionName, setNewCollectionName] = useState('');
  const [creatingCol, setCreatingCol] = useState(false);
  const [copiedMd, setCopiedMd] = useState(false);
  const [copiedBib, setCopiedBib] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useLibraryStore((s) => s.load);

  const fetchAll = useCallback(async () => {
    try {
      const [{ entries: list }, { collections: cols }] = await Promise.all([
        api.library(),
        api.collections().catch(() => ({ collections: [] })),
      ]);
      setEntries(list);
      setCollections(cols);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void Promise.all([load(), fetchAll()]);
  }, [load, fetchAll]);

  // There used to be a second effect refetching whenever `keys.length` changed.
  // It fired on mount (right after the effect above) and again after every
  // removal, even though `remove` already updates `entries` locally.

  const remove = async (passageKey: string) => {
    await useLibraryStore.getState().toggle(passageKey);
    setEntries((current) => current?.filter((e) => e.passageKey !== passageKey) ?? null);
  };

  const handleCreateCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCollectionName.trim();
    if (!trimmed) return;
    setCreatingCol(true);
    try {
      const { collection } = await api.createCollection(trimmed);
      setCollections((prev) => (prev.some((c) => c.id === collection.id) ? prev : [...prev, collection]));
      setNewCollectionName('');
      setActiveCollection(collection.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create collection');
    } finally {
      setCreatingCol(false);
    }
  };

  const handleDeleteCollection = async (id: string) => {
    await api.deleteCollection(id);
    setCollections((prev) => prev.filter((c) => c.id !== id));
    if (activeCollection === id) setActiveCollection('all');
    setEntries((prev) =>
      prev ? prev.map((e) => (e.collectionId === id ? { ...e, collectionId: null } : e)) : prev
    );
  };

  const handleAssignCollection = async (passageKey: string, collectionId: string | null) => {
    await api.savePassage(passageKey, collectionId);
    setEntries((prev) =>
      prev ? prev.map((e) => (e.passageKey === passageKey ? { ...e, collectionId } : e)) : prev
    );
    const { collections: refreshed } = await api.collections().catch(() => ({ collections }));
    setCollections(refreshed);
  };

  const visibleEntries = useMemo(() => {
    if (!entries) return [];
    if (activeCollection === 'all') return entries;
    if (activeCollection === 'unfiled') return entries.filter((e) => !e.collectionId);
    return entries.filter((e) => e.collectionId === activeCollection);
  }, [entries, activeCollection]);

  const exportMarkdown = async () => {
    const hydrated = visibleEntries.filter((e) => e.passage);
    if (hydrated.length === 0) return;
    const colLabel =
      activeCollection === 'all'
        ? t('title')
        : activeCollection === 'unfiled'
          ? 'Unfiled'
          : collections.find((c) => c.id === activeCollection)?.name ?? t('title');
    const lines = [`# Ilm Library — ${colLabel}`, ''];
    for (const entry of hydrated) {
      const p = entry.passage!;
      lines.push(`## ${getTextLabel(p.textId)} — ${p.book} ${p.chapter}:${p.verse} (\`${p.passageKey}\`)`);
      lines.push('');
      if (p.originalText) {
        lines.push(`> ${p.originalText}`);
        lines.push('>');
      }
      lines.push(`> ${p.translation}`);
      lines.push('');
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n').trim() + '\n');
      setCopiedMd(true);
      setTimeout(() => setCopiedMd(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const exportBibtex = async () => {
    const passages = visibleEntries.map((e) => e.passage).filter((p): p is NonNullable<typeof p> => Boolean(p));
    if (passages.length === 0) return;
    try {
      // Exports are clicked, not rendered, so they stay out of the first load.
      const { passagesToBibtex } = await import('@/lib/share-export');
      await navigator.clipboard.writeText(passagesToBibtex(passages));
      setCopiedBib(true);
      setTimeout(() => setCopiedBib(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  /**
   * Copy a read-only link for the collection in view.
   *
   * The passages are encoded into the link itself, so a recipient needs no
   * account and Ilm stores no second copy of the collection.
   */
  const shareCollection = async () => {
    if (activeCollection === 'all' || activeCollection === 'unfiled') return;
    const name = collections.find((c) => c.id === activeCollection)?.name ?? 'Shared collection';
    const keys = visibleEntries.map((entry) => entry.passageKey);
    if (keys.length === 0) return;

    const { encodeJourneyShare } = await import('@/lib/journey-export');
    const token = encodeJourneyShare({ name, keys });
    const url = `${window.location.origin}/${locale}/shared?kind=collection&data=${token}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2000);
    } catch {
      // Clipboard unavailable.
    }
  };

  const downloadWorkspaceJson = async () => {
    try {
      const bundle = await api.exportWorkspace();
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ilm-workspace-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      track('workspace_export');
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setSyncNotice('Downloaded portable workspace backup.');
    } catch {
      setError('Could not export workspace.');
    }
  };

  const handleImportWorkspace = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as WorkspaceBundle;
      const res = await api.importWorkspace(parsed);
      await fetchAll();
      const truncated =
        (res.truncated?.collections ?? 0) +
        (res.truncated?.savedPassages ?? 0) +
        (res.truncated?.journeyNodes ?? 0);
      const suffix =
        truncated > 0
          ? ` Truncated ${truncated} item(s) beyond the backup export limit.`
          : '';
      setSyncNotice(
        `Restored ${res.passagesImported} passages, ${res.collectionsImported} collections, and ${res.journeysImported} journeys.${suffix}`
      );
    } catch {
      setError('Invalid workspace backup file.');
    }
  };

  return (
    <Page wide>
      <PageHeader
        title={t('title')}
        description={t('description')}
        action={
          visibleEntries.some((e) => e.passage) ? (
            <div className="flex flex-wrap items-center gap-2 print:hidden">
              <button
                type="button"
                onClick={() => void exportMarkdown()}
                className="btn btn-secondary"
              >
                {copiedMd ? <Check className="h-4 w-4" aria-hidden /> : <FileText className="h-4 w-4" aria-hidden />}
                {copiedMd ? 'Copied MD' : 'Markdown'}
              </button>
              <button
                type="button"
                onClick={() => void exportBibtex()}
                className="btn btn-secondary"
              >
                {copiedBib ? <Check className="h-4 w-4" aria-hidden /> : <FileText className="h-4 w-4" aria-hidden />}
                {copiedBib ? 'Copied .bib' : 'BibTeX'}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="btn btn-secondary"
              >
                <Printer className="h-4 w-4" aria-hidden />
                Print / PDF
              </button>
              <AddToJourney
                passageKeys={visibleEntries.filter((e) => e.passage).map((e) => e.passageKey)}
                defaultNewName={t('title')}
                align="end"
              />
            </div>
          ) : undefined
        }
      />

      <ReadingRoomBrowser />

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-panel/40 px-3 py-2 print:hidden">
        <p className="text-xs leading-relaxed text-fg-muted">{t('noAccount')}</p>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => void downloadWorkspaceJson()}
            className="inline-flex items-center gap-1 rounded-md border border-line bg-bg px-2.5 py-1 text-fg-muted hover:text-fg"
          >
            <Download className="h-3.5 w-3.5" aria-hidden />
            Backup JSON
          </button>
          <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-line bg-bg px-2.5 py-1 text-fg-muted hover:text-fg">
            <Upload className="h-3.5 w-3.5" aria-hidden />
            Restore
            <input type="file" accept="application/json" onChange={(e) => void handleImportWorkspace(e)} className="sr-only" />
          </label>
          <Link
            href="/pricing"
            className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
          >
            <KeyRound className="h-3.5 w-3.5" aria-hidden />
            Sync devices →
          </Link>
        </div>
      </div>

      {syncNotice ? (
        <p className="mb-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200 print:hidden">
          {syncNotice}
        </p>
      ) : null}

      {/* Collections bar */}
      <section className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveCollection('all')}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
              activeCollection === 'all'
                ? 'border-accent bg-accent-soft text-accent'
                : 'border-line text-fg-muted hover:bg-panel'
            }`}
          >
            All ({entries?.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setActiveCollection('unfiled')}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
              activeCollection === 'unfiled'
                ? 'border-accent bg-accent-soft text-accent'
                : 'border-line text-fg-muted hover:bg-panel'
            }`}
          >
            Unfiled ({(entries ?? []).filter((e) => !e.collectionId).length})
          </button>
          {collections.map((col) => (
            <span
              key={col.id}
              className={`inline-flex items-center gap-1 rounded-full border ps-3 pe-1.5 py-1 text-xs font-medium transition-colors ${
                activeCollection === col.id
                  ? 'border-accent bg-accent-soft text-accent'
                  : 'border-line text-fg-muted hover:bg-panel'
              }`}
            >
              <button type="button" onClick={() => setActiveCollection(col.id)}>
                {col.name} ({col.passageCount})
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteCollection(col.id)}
                aria-label={`Delete collection ${col.name}`}
                className="rounded-full p-0.5 hover:bg-black/10 dark:hover:bg-white/10"
              >
                <X className="h-3 w-3" aria-hidden />
              </button>
            </span>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void shareCollection()}
            disabled={activeCollection === 'all' || activeCollection === 'unfiled' || visibleEntries.length === 0}
            title="Copy a read-only link to this collection"
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-bg px-2.5 text-xs font-medium text-fg hover:border-accent/50 disabled:opacity-40"
          >
            {copiedShare ? <Check className="h-3.5 w-3.5 text-accent" aria-hidden /> : <Share2 className="h-3.5 w-3.5" aria-hidden />}
            {copiedShare ? 'Copied' : 'Share'}
          </button>
          <form onSubmit={(e) => void handleCreateCollection(e)} className="flex items-center gap-1.5">
          <input
            type="text"
            value={newCollectionName}
            onChange={(e) => setNewCollectionName(e.target.value)}
            placeholder="New collection…"
            maxLength={60}
            className="h-8 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg outline-none focus:border-accent"
          />
          <button
            type="submit"
            disabled={creatingCol || !newCollectionName.trim()}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-bg px-2.5 text-xs font-medium text-fg hover:border-accent/50 disabled:opacity-50"
          >
            <FolderPlus className="h-3.5 w-3.5" aria-hidden />
            Add
          </button>
          </form>
        </div>
      </section>

      {error ? <p className="text-sm text-fg-muted">{t('loadFailed')}</p> : null}
      {!entries && !error ? <p className="text-sm text-fg-muted">{t('loading')}</p> : null}

      {entries && visibleEntries.length === 0 ? (
        <Empty icon={Bookmark} title={t('empty')}>
          {t('emptyBody')}
        </Empty>
      ) : null}

      <ul className="space-y-4">
        {visibleEntries.map((entry) => {
          const href = `/passage/${entry.passageKey.split(':').map(encodeURIComponent).join('/')}`;

          if (!entry.passage) {
            return (
              <li key={entry.passageKey} className="rounded-xl border border-dashed border-line p-4">
                <p className="text-sm text-fg-muted">{t('missing', { key: entry.passageKey })}</p>
                <button
                  type="button"
                  onClick={() => void remove(entry.passageKey)}
                  className="mt-2 inline-flex items-center gap-1.5 text-xs text-fg-faint hover:text-fg"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {t('remove')}
                </button>
              </li>
            );
          }

          const passage = entry.passage;
          return (
            <li key={entry.passageKey} className="rounded-xl border border-line bg-panel/30 p-4">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full bg-accent-soft px-2 py-0.5 font-medium text-accent">
                  {getTextLabel(passage.textId)}
                </span>
                <Link href={href} className="font-medium hover:underline">
                  {passage.book} {passage.chapter}:{passage.verse}
                </Link>
                <span className="ms-auto text-fg-faint">
                  {new Date(entry.savedAt).toLocaleDateString()}
                </span>
              </div>

              {passage.originalText ? (
                <p
                  className="mt-2 text-[15px] leading-relaxed"
                  dir={
                    passage.metadata.language === 'hebrew' ||
                    passage.metadata.language === 'aramaic' ||
                    passage.metadata.language === 'arabic'
                      ? 'rtl'
                      : 'ltr'
                  }
                >
                  {passage.originalText}
                </p>
              ) : null}

              <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">{passage.translation}</p>

              <div className="mt-3 flex flex-wrap items-center gap-3 print:hidden">
                <CopyCitation passage={passage} className="min-w-0 flex-1" />
                <div className="flex flex-wrap items-center gap-1.5">
                  {collections.length > 0 ? (
                    <select
                      aria-label="Collection"
                      value={entry.collectionId ?? ''}
                      onChange={(e) =>
                        void handleAssignCollection(entry.passageKey, e.target.value || null)
                      }
                      className="h-7 rounded-lg border border-line bg-bg px-2 text-xs text-fg-muted outline-none focus:border-accent"
                    >
                      <option value="">Unfiled</option>
                      {collections.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  ) : null}
                  <AddToJourney passageKey={entry.passageKey} compact align="end" />
                  <Link
                    href={href}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1 text-xs text-fg-muted hover:bg-panel"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    {t('open')}
                  </Link>
                  <button
                    type="button"
                    onClick={() => void remove(entry.passageKey)}
                    aria-label={t('remove')}
                    title={t('remove')}
                    className="icon-btn"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      <SupportBanner />
    </Page>
  );
}

export default function LibraryPage() {
  return (
    <Suspense fallback={null}>
      <LibraryView />
    </Suspense>
  );
}
