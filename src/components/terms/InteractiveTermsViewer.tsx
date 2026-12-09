/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AlertTriangle,
  Award,
  Banknote,
  Briefcase,
  Calendar,
  Clock,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Users,
} from 'lucide-react';
import { motion } from 'motion/react';
import React, { useMemo, useState } from 'react';

interface InteractiveTermsViewerProps {
  content: string;
}

interface ParsedSection {
  id: string;
  heading: string;
  lines: string[];
  isStrictMobilePolicy: boolean;
  isHighlight: boolean;
  group: 'PAYROLL' | 'DISCIPLINE';
}

function parseTermsSections(content: string): {
  introLines: string[];
  sections: ParsedSection[];
} {
  const rawLines = content.split(/\r?\n/);
  const introLines: string[] = [];
  const sections: ParsedSection[] = [];
  let currentGroup: 'PAYROLL' | 'DISCIPLINE' = 'PAYROLL';
  let current: ParsedSection | null = null;

  for (const rawLine of rawLines) {
    const line = rawLine.trimEnd();
    const trimmed = line.trim();

    if (!trimmed) {
      if (current) current.lines.push('');
      continue;
    }

    if (trimmed === '---') continue;

    if (trimmed.toUpperCase().includes('SAFETY, RESPONSIBILITY & WORKPLACE DISCIPLINE') && !/^\d+\./.test(trimmed)) {
      currentGroup = 'DISCIPLINE';
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      if (current) sections.push(current);
      const lc = trimmed.toLowerCase();
      const isStrictMobilePolicy =
        lc.includes('personal chatting') || lc.includes('mobile usage');
      const isHighlight =
        isStrictMobilePolicy ||
        lc.includes('leave policy') ||
        lc.includes('late arrival') ||
        lc.includes('data security') ||
        lc.includes('respect towards management') ||
        lc.includes('company assets');

      current = {
        id: `sec-${sections.length + 1}`,
        heading: trimmed,
        lines: [],
        isStrictMobilePolicy,
        isHighlight,
        group: currentGroup,
      };
      continue;
    }

    if (current) {
      current.lines.push(line);
    } else {
      introLines.push(trimmed);
    }
  }

  if (current) sections.push(current);
  return { introLines, sections };
}

function getSectionIcon(heading: string, isStrictMobile: boolean) {
  const lc = heading.toLowerCase();
  if (isStrictMobile) return <Smartphone className="w-4 h-4 text-rose-600 dark:text-rose-400" />;
  if (lc.includes('compensation') || lc.includes('payout')) return <Banknote className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />;
  if (lc.includes('leave')) return <Calendar className="w-4 h-4 text-teal-600 dark:text-teal-400" />;
  if (lc.includes('late') || lc.includes('break')) return <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" />;
  if (lc.includes('overtime') || lc.includes('holiday')) return <Award className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />;
  if (lc.includes('data security') || lc.includes('banking')) return <Lock className="w-4 h-4 text-violet-600 dark:text-violet-400" />;
  if (lc.includes('safety')) return <ShieldCheck className="w-4 h-4 text-sky-600 dark:text-sky-400" />;
  if (lc.includes('assets')) return <Briefcase className="w-4 h-4 text-slate-600 dark:text-slate-300" />;
  if (lc.includes('respect') || lc.includes('quarrels')) return <Users className="w-4 h-4 text-orange-600 dark:text-orange-400" />;
  return <ShieldAlert className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />;
}

export const InteractiveTermsViewer: React.FC<InteractiveTermsViewerProps> = ({ content }) => {
  const [filter, setFilter] = useState<'ALL' | 'HIGHLIGHTS' | 'MOBILE'>('ALL');
  const { introLines, sections } = useMemo(() => parseTermsSections(content), [content]);

  const visibleSections = useMemo(() => {
    if (filter === 'HIGHLIGHTS') return sections.filter((s) => s.isHighlight);
    if (filter === 'MOBILE') return sections.filter((s) => s.isStrictMobilePolicy);
    return sections;
  }, [sections, filter]);

  if (sections.length === 0) {
    return (
      <div className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed font-sans">
        {content}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {introLines.length > 0 && (
        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          {introLines.join(' · ')}
        </div>
      )}

      {/* Interactive Filter & Key Highlight Pills */}
      <div className="flex flex-wrap items-center gap-2 pb-1">
        <button
          type="button"
          onClick={() => setFilter('ALL')}
          className={`px-3 py-1 rounded-full text-[11px] font-semibold transition-colors ${
            filter === 'ALL'
              ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
          }`}
        >
          All Sections ({sections.length})
        </button>

        <button
          type="button"
          onClick={() => setFilter('HIGHLIGHTS')}
          className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-semibold transition-colors ${
            filter === 'HIGHLIGHTS'
              ? 'bg-indigo-600 text-white'
              : 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100'
          }`}
        >
          <Sparkles className="w-3 h-3" />
          Key Highlights
        </button>

        <button
          type="button"
          onClick={() => setFilter('MOBILE')}
          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold transition-colors ${
            filter === 'MOBILE'
              ? 'bg-rose-600 text-white'
              : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 hover:bg-rose-100'
          }`}
        >
          <Smartphone className="w-3 h-3" />
          Personal Chatting &amp; Mobile Usage
        </button>
      </div>

      {/* Section Cards */}
      <div className="space-y-3">
        {visibleSections.map((sec, idx) => {
          const isMobile = sec.isStrictMobilePolicy;
          return (
            <motion.div
              key={sec.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22, delay: Math.min(idx * 0.03, 0.25) }}
              whileHover={{ scale: 1.005 }}
              className={`rounded-xl border p-4 transition-shadow ${
                isMobile
                  ? 'border-rose-300 dark:border-rose-800 bg-linear-to-br from-rose-50 via-amber-50/40 to-white dark:from-rose-950/40 dark:via-slate-900 dark:to-slate-900 shadow-sm ring-1 ring-rose-200/70 dark:ring-rose-900/50'
                  : sec.isHighlight
                  ? 'border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/30 dark:bg-indigo-950/15'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-2">
                  <div
                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                      isMobile
                        ? 'bg-rose-100 dark:bg-rose-900/60'
                        : 'bg-slate-100 dark:bg-slate-800'
                    }`}
                  >
                    {getSectionIcon(sec.heading, isMobile)}
                  </div>
                  <h3
                    className={`text-xs font-bold ${
                      isMobile
                        ? 'text-rose-900 dark:text-rose-200'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {sec.heading}
                  </h3>
                </div>

                <div className="flex items-center gap-1.5">
                  {isMobile && (
                    <motion.span
                      animate={{ opacity: [1, 0.65, 1] }}
                      transition={{ duration: 1.8, repeat: Infinity }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-rose-600 text-white"
                    >
                      <AlertTriangle className="w-3 h-3" />
                      Strict Policy
                    </motion.span>
                  )}
                  {!isMobile && sec.isHighlight && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                      Key Point
                    </span>
                  )}
                </div>
              </div>

              <div className="space-y-1.5 pl-1 sm:pl-9 text-xs leading-relaxed">
                {sec.lines
                  .filter((l) => l.trim().length > 0)
                  .map((line, i) => {
                    const clean = line.trim();
                    const isBullet = clean.startsWith('•') || clean.startsWith('–');
                    return (
                      <div
                        key={i}
                        className={
                          isMobile
                            ? 'p-2 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-rose-200/70 dark:border-rose-900/40 font-medium text-rose-950 dark:text-rose-100'
                            : isBullet
                            ? 'text-slate-600 dark:text-slate-300'
                            : 'text-slate-700 dark:text-slate-300'
                        }
                      >
                        {clean}
                      </div>
                    );
                  })}
              </div>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
};
