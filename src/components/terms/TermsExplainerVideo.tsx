/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ChevronDown, ChevronUp, ExternalLink, PlayCircle } from 'lucide-react';
import React, { useState } from 'react';

export const TERMS_VIDEO_EMBED_URL = 'https://www.youtube.com/embed/N7cY_G35vaQ';
export const TERMS_VIDEO_WATCH_URL = 'https://www.youtube.com/watch?v=N7cY_G35vaQ';

interface TermsExplainerVideoProps {
  /** Compact inline style for modals or secondary panels */
  variant?: 'card' | 'inline';
  /** Allow collapsing/expanding the video player */
  collapsible?: boolean;
  /** Whether the video player is visible initially (when collapsible) */
  defaultExpanded?: boolean;
  /** Optional callback fired after toggling expand/collapse */
  onToggle?: (expanded: boolean) => void;
  /** Max width class for the vertical video frame */
  frameMaxWidthClass?: string;
}

export const TermsExplainerVideo: React.FC<TermsExplainerVideoProps> = ({
  variant = 'card',
  collapsible = false,
  defaultExpanded = true,
  onToggle,
  frameMaxWidthClass,
}) => {
  const [expanded, setExpanded] = useState<boolean>(defaultExpanded);

  const handleToggle = () => {
    const next = !expanded;
    setExpanded(next);
    if (onToggle) {
      window.requestAnimationFrame(() => onToggle(next));
    }
  };

  const maxW =
    frameMaxWidthClass || (variant === 'card' ? 'max-w-[320px]' : 'max-w-[260px]');

  return (
    <div
      className={
        variant === 'card'
          ? 'bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-xs space-y-3'
          : 'rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/20 p-3.5 sm:p-4 space-y-3'
      }
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-indigo-100 dark:bg-indigo-900/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0 mt-0.5">
            <PlayCircle className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Rules &amp; Terms Video Guide
              </h3>
              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                Quick Watch
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
              Watch this short video to easily understand the company rules, policies, and terms &amp; conditions.
            </p>
          </div>
        </div>

        {collapsible && (
          <button
            type="button"
            onClick={handleToggle}
            aria-expanded={expanded}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-50 dark:hover:bg-slate-700 transition-colors shrink-0"
          >
            {expanded ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                Hide
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                Watch Video
              </>
            )}
          </button>
        )}
      </div>

      {(!collapsible || expanded) && (
        <div className="space-y-2.5">
          <div
            className={`relative mx-auto w-full ${maxW} aspect-[433/770] overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-950 shadow-sm`}
          >
            <iframe
              className="absolute inset-0 h-full w-full"
              src={TERMS_VIDEO_EMBED_URL}
              title="Topclues Terms & Conditions Explained"
              frameBorder="0"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              referrerPolicy="strict-origin-when-cross-origin"
              allowFullScreen
            />
          </div>

          <div className="flex items-center justify-center">
            <a
              href={TERMS_VIDEO_WATCH_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
            >
              <span>Open video on YouTube</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      )}
    </div>
  );
};
