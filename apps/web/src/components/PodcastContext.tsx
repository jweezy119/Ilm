'use client';

import React, { createContext, useContext, useState, useCallback, useEffect, useMemo, useRef } from 'react';
import type { TextId } from '@ilm/shared';

export interface SpeechSegment {
  /** Optional canonical passage key, enabling Quranic Arabic recitation when present. */
  passageKey?: string;
  label: string;
  text: string;
}

export interface PlayQueueOptions {
  queueId?: string;
  title?: string;
  startIndex?: number;
}

interface PodcastQueueContextType {
  queueId: string | null;
  title: string;
  segments: SpeechSegment[];
  textId: TextId | null;
  startIndex: number;
  /** Incremented whenever the reader explicitly starts or jumps playback. */
  playToken: number;
  /** Incremented when an external page button wants to toggle play/pause on the loaded queue. */
  togglePlaySignal: number;
  playQueue: (segments: SpeechSegment[], textId: TextId, options?: PlayQueueOptions | number) => void;
  togglePlayback: () => void;
  reportPlaybackState: (activeIndex: number, isPlaying: boolean) => void;
  /** Update queue when navigating to a DIFFERENT chapter while the media player is open. */
  syncChapter: (
    queueId: string,
    title: string,
    segments: SpeechSegment[],
    textId: TextId,
    next: string | null,
    prev: string | null
  ) => void;
  clearQueue: () => void;
  nextChapterUrl: string | null;
  prevChapterUrl: string | null;
  setNavigationUrls: (next: string | null, prev: string | null) => void;
}

/**
 * The fast-changing half, kept in its own context.
 *
 * `reportPlaybackState` fires on every verse advance. While it shared a context
 * with the queue, every consumer re-rendered on each tick — including the search
 * page and the AI sidebar, which only read `segments`. Two contexts mean a
 * component re-renders for the state it actually reads.
 */
interface PodcastPlaybackState {
  /** Current verse index & playing flag reported back by the unified media player. */
  activeIndex: number;
  isPlaying: boolean;
}

interface PodcastContextType extends PodcastQueueContextType, PodcastPlaybackState {}

const PodcastQueueContext = createContext<PodcastQueueContextType | null>(null);
const PodcastPlaybackContext = createContext<PodcastPlaybackState | null>(null);

export function PodcastProvider({ children }: { children: React.ReactNode }) {
  const [queueId, setQueueId] = useState<string | null>(null);
  const [title, setTitle] = useState<string>('');
  const [segments, setSegments] = useState<SpeechSegment[]>([]);
  const [textId, setTextId] = useState<TextId | null>(null);
  const [startIndex, setStartIndex] = useState(0);
  const [playToken, setPlayToken] = useState(0);
  const [togglePlaySignal, setTogglePlaySignal] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [nextChapterUrl, setNextChapterUrl] = useState<string | null>(null);
  const [prevChapterUrl, setPrevChapterUrl] = useState<string | null>(null);

  const queueIdRef = useRef<string | null>(null);
  useEffect(() => {
    queueIdRef.current = queueId;
  }, [queueId]);

  const playQueue = useCallback(
    (newSegments: SpeechSegment[], newTextId: TextId, options?: PlayQueueOptions | number) => {
      const normalized: PlayQueueOptions =
        typeof options === 'number' ? { startIndex: options } : (options ?? {});
      const nextId =
        normalized.queueId ??
        `${newTextId}:${newSegments[0]?.passageKey ?? newSegments[0]?.label ?? 'queue'}:${newSegments.length}`;
      const nextStart = Math.max(0, Math.min(Math.max(0, newSegments.length - 1), normalized.startIndex ?? 0));

      queueIdRef.current = nextId;
      setQueueId(nextId);
      setTitle(normalized.title ?? '');
      setSegments(newSegments);
      setTextId(newTextId);
      setStartIndex(nextStart);
      setActiveIndex(nextStart);
      setPlayToken((n) => n + 1);
    },
    []
  );

  const togglePlayback = useCallback(() => {
    setTogglePlaySignal((n) => n + 1);
  }, []);

  const reportPlaybackState = useCallback((nextActiveIndex: number, nextIsPlaying: boolean) => {
    setActiveIndex(nextActiveIndex);
    setIsPlaying(nextIsPlaying);
  }, []);

  // Only swap the active chapter when the queueId actually changes, preventing
  // re-renders on the same chapter from restarting verse 0 in a loop.
  const syncChapter = useCallback(
    (
      nextQueueId: string,
      nextTitle: string,
      newSegments: SpeechSegment[],
      newTextId: TextId,
      next: string | null,
      prev: string | null
    ) => {
      if (!queueIdRef.current) return;
      if (queueIdRef.current === nextQueueId) {
        setNextChapterUrl(next);
        setPrevChapterUrl(prev);
        return;
      }
      queueIdRef.current = nextQueueId;
      setQueueId(nextQueueId);
      setTitle(nextTitle);
      setSegments(newSegments);
      setTextId(newTextId);
      setStartIndex(0);
      setActiveIndex(0);
      setNextChapterUrl(next);
      setPrevChapterUrl(prev);
    },
    []
  );

  const clearQueue = useCallback(() => {
    queueIdRef.current = null;
    setQueueId(null);
    setTitle('');
    setSegments([]);
    setTextId(null);
    setStartIndex(0);
    setActiveIndex(0);
    setIsPlaying(false);
    setNextChapterUrl(null);
    setPrevChapterUrl(null);
  }, []);

  const setNavigationUrls = useCallback((next: string | null, prev: string | null) => {
    setNextChapterUrl(next);
    setPrevChapterUrl(prev);
  }, []);

  /*
   * Memoised so the queue's identity changes only when the queue changes.
   * Without this the object is rebuilt on every render, and a context consumer
   * re-renders whenever the provider does, memo or not.
   */
  const queueValue = useMemo<PodcastQueueContextType>(
    () => ({
      queueId,
      title,
      segments,
      textId,
      startIndex,
      playToken,
      togglePlaySignal,
      playQueue,
      togglePlayback,
      reportPlaybackState,
      syncChapter,
      clearQueue,
      nextChapterUrl,
      prevChapterUrl,
      setNavigationUrls,
    }),
    [
      queueId,
      title,
      segments,
      textId,
      startIndex,
      playToken,
      togglePlaySignal,
      playQueue,
      togglePlayback,
      reportPlaybackState,
      syncChapter,
      clearQueue,
      nextChapterUrl,
      prevChapterUrl,
      setNavigationUrls,
    ]
  );

  const playbackValue = useMemo<PodcastPlaybackState>(
    () => ({ activeIndex, isPlaying }),
    [activeIndex, isPlaying]
  );

  return (
    <PodcastQueueContext.Provider value={queueValue}>
      <PodcastPlaybackContext.Provider value={playbackValue}>
        {children}
      </PodcastPlaybackContext.Provider>
    </PodcastQueueContext.Provider>
  );
}

function useQueueContext(): PodcastQueueContextType {
  const ctx = useContext(PodcastQueueContext);
  if (!ctx) throw new Error('usePodcast must be used within PodcastProvider');
  return ctx;
}

/** The queue and its controls, without subscribing to playback progress. */
export function usePodcastQueue(): PodcastQueueContextType {
  return useQueueContext();
}

/** Just the current verse index and playing flag. */
export function usePodcastPlayback(): PodcastPlaybackState {
  const ctx = useContext(PodcastPlaybackContext);
  if (!ctx) throw new Error('usePodcast must be used within PodcastProvider');
  return ctx;
}

/** Everything, for components that genuinely read both halves. */
export function usePodcast(): PodcastContextType {
  const queue = useQueueContext();
  const playback = usePodcastPlayback();
  return { ...queue, ...playback };
}
