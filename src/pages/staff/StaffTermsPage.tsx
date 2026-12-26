/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CheckCircle2 } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { InteractiveTermsViewer } from '../../components/terms/InteractiveTermsViewer';
import { TermsExplainerVideo } from '../../components/terms/TermsExplainerVideo';
import { getLatestPublishedTerms, getMyTermsAcceptance } from '../../lib/api';
import { useAuth } from '../../lib/authContext';
import { formatKolkataDate, formatKolkataDateTime } from '../../lib/payrollCalculator';
import { INITIAL_TERMS_V1 } from '../../lib/seedData';
import { StaffTermsAcceptance, TermsVersion } from '../../types';

export const StaffTermsPage: React.FC = () => {
  const { staffProfile } = useAuth();
  const [terms, setTerms] = useState<TermsVersion>(INITIAL_TERMS_V1);
  const [acceptance, setAcceptance] = useState<StaffTermsAcceptance | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    async function loadTerms() {
      try {
        const loadedTerms = await getLatestPublishedTerms();
        const activeTerms = loadedTerms || INITIAL_TERMS_V1;
        setTerms(activeTerms);

        if (staffProfile?.id) {
          const record = await getMyTermsAcceptance(staffProfile.id, activeTerms.id).catch(() => null);
          setAcceptance(record);
        }
      } catch (err) {
        console.warn('Error loading published terms:', err);
      } finally {
        setLoading(false);
      }
    }
    loadTerms();
  }, [staffProfile?.id]);

  return (
    <div className="space-y-6">
      <div className="pb-2 border-b border-slate-200 dark:border-slate-800">
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Topclues Solutions Employment & Remuneration Policies
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Official statutory rules governing casual leave, emergency permissions, attendance grace, and overtime compensations.
        </p>
      </div>

      <div className="flex flex-col lg:flex-row lg:items-start gap-6">
        <div className="flex-1 min-w-0 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800 gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {loading ? 'Loading Terms & Conditions...' : terms.title}
              </h2>
              <div className="text-xs text-slate-400 mt-0.5">
                Version {terms.versionNumber} · Effective Date: {formatKolkataDate(terms.effectiveDate)}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
              {acceptance && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Accepted on {formatKolkataDateTime(acceptance.acceptedAt)}
                </span>
              )}
              <span className="px-2.5 py-1 rounded text-xs font-mono font-medium bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                Currently Enforced
              </span>
            </div>
          </div>

          <InteractiveTermsViewer content={terms.content} />
        </div>

        <aside className="order-first lg:order-last w-full lg:w-[330px] xl:w-[360px] shrink-0 lg:sticky lg:top-6">
          <TermsExplainerVideo variant="card" />
        </aside>
      </div>
    </div>
  );
};
