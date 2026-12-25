import {
  ArrowRight,
  BarChart3,
  Building2,
  CalendarCheck,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  FileText,
  Lock,
  Menu,
  Play,
  ScanFace,
  ScrollText,
  ShieldCheck,
  Sparkles,
  Upload,
  Users,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { LoginCard } from '../components/auth/LoginCard';
import { PwaInstallGuideCard } from '../components/pwa/PwaInstallGuideCard';
import { useAuth } from '../lib/authContext';

gsap.registerPlugin(ScrollTrigger);

const NAV_LINKS = [
  { label: 'Features', id: 'features' },
  { label: 'Workflow', id: 'workflow' },
  { label: 'Security', id: 'security' },
  { label: 'Why Topclues', id: 'why' },
];

const FEATURES = [
  {
    icon: Wallet,
    title: 'Automated Payroll',
    body: 'Run an entire month of payroll in one click — basic pay, HRA, overtime, deductions and net pay calculated with zero manual math.',
    tint: 'from-indigo-500 to-violet-500',
  },
  {
    icon: FileText,
    title: 'Branded Salary Slips',
    body: 'Generate pixel-perfect PDF salary slips with your logo, authorised signature and Devanagari-ready typography in seconds.',
    tint: 'from-sky-500 to-cyan-500',
  },
  {
    icon: CalendarCheck,
    title: 'Leave & Resignation',
    body: 'A complete request chain for leave, resignation and rejoining — with approvals, balances and audit trails built in.',
    tint: 'from-emerald-500 to-teal-500',
  },
  {
    icon: ShieldCheck,
    title: 'Role-Based Access',
    body: 'Super Admin, HR and Staff each see exactly what they should. Enforced at the database layer with Supabase RLS.',
    tint: 'from-amber-500 to-orange-500',
  },
  {
    icon: ScrollText,
    title: 'Full Audit Trail',
    body: 'Every login, payroll change and approval is logged. Know who did what, when, and from which account.',
    tint: 'from-rose-500 to-pink-500',
  },
  {
    icon: FileSpreadsheet,
    title: 'Excel Import & Export',
    body: 'Bring existing payroll sheets straight into the portal. Validate, map columns and go live without re-entering data.',
    tint: 'from-fuchsia-500 to-purple-500',
  },
];

const STEPS = [
  {
    icon: Upload,
    step: '01',
    title: 'Import your staff',
    body: 'Upload an Excel sheet or add team members manually. Departments, salaries and bank details are ready in minutes.',
  },
  {
    icon: BarChart3,
    step: '02',
    title: 'Run payroll',
    body: 'Set the month, adjust overtime or holidays, and let the rules engine calculate every salary with full transparency.',
  },
  {
    icon: FileText,
    step: '03',
    title: 'Publish slips',
    body: 'Generate branded PDFs, email them to staff, and let employees view their own history from a secure portal.',
  },
];

const STATS = [
  { value: 100, suffix: '%', label: 'Automated calculations' },
  { value: 60, suffix: 's', label: 'To generate a month of slips' },
  { value: 3, suffix: '', label: 'Secure access roles' },
  { value: 0, suffix: '', label: 'Spreadsheets to maintain' },
];

const SECURITY_POINTS = [
  'Google OAuth with verified corporate accounts',
  'Row Level Security enforced inside PostgreSQL',
  'Deactivated staff lose access instantly',
  'Every sensitive action written to an immutable audit log',
];

interface LandingPageProps {
  onOpenWorkTime?: () => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({ onOpenWorkTime }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const { unauthorizedMessage } = useAuth();
  const [loginOpen, setLoginOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (unauthorizedMessage) setLoginOpen(true);
  }, [unauthorizedMessage]);

  useEffect(() => {
    if (!loginOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setLoginOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [loginOpen]);

  useLayoutEffect(() => {
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const refresh = () => ScrollTrigger.refresh();

    const ctx = gsap.context(() => {
      const intro = gsap.timeline({ defaults: { ease: 'power3.out' } });
      intro
        .fromTo(
          '.nav-anim',
          { y: -24, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.5, stagger: 0.05 }
        )
        .fromTo(
          '.hero-eyebrow',
          { y: 18, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.4 },
          '-=0.2'
        )
        .fromTo(
          '.hero-line > span',
          { yPercent: 115, opacity: 0 },
          { yPercent: 0, opacity: 1, duration: 0.8, stagger: 0.1, ease: 'power4.out' },
          '-=0.15'
        )
        .fromTo(
          '.hero-sub',
          { y: 20, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.5 },
          '-=0.45'
        )
        .fromTo(
          '.hero-cta',
          { y: 18, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.45, stagger: 0.08 },
          '-=0.3'
        )
        .fromTo(
          '.trust-row',
          { y: 14, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.4 },
          '-=0.25'
        )
        .fromTo(
          '.hero-visual',
          { y: 50, opacity: 0, scale: 0.95, rotate: 1.5 },
          { y: 0, opacity: 1, scale: 1, rotate: 0, duration: 0.9, ease: 'power4.out' },
          '-=0.7'
        )
        .fromTo(
          '.float-card',
          { y: 30, opacity: 0, scale: 0.85 },
          { y: 0, opacity: 1, scale: 1, duration: 0.5, stagger: 0.1 },
          '-=0.4'
        )
        .fromTo(
          '.bar',
          { scaleY: 0 },
          {
            scaleY: 1,
            transformOrigin: 'bottom center',
            duration: 0.7,
            stagger: 0.04,
            ease: 'power3.out',
          },
          '-=0.55'
        );

      gsap.utils.toArray<HTMLElement>('.float-card').forEach((el, index) => {
        gsap.to(el, {
          y: index % 2 === 0 ? -14 : 12,
          duration: 2.6 + index * 0.35,
          ease: 'sine.inOut',
          yoyo: true,
          repeat: -1,
          delay: 1.4 + index * 0.2,
        });
      });

      gsap.to('.blob', {
        xPercent: 'random(-12, 12)',
        yPercent: 'random(-10, 10)',
        scale: 1.12,
        duration: 9,
        ease: 'sine.inOut',
        yoyo: true,
        repeat: -1,
        stagger: { each: 1.4, from: 'random' },
      });

      gsap.utils.toArray<HTMLElement>('[data-count]').forEach((el) => {
        const target = Number(el.dataset.count || 0);
        const suffix = el.dataset.suffix || '';
        el.textContent = `0${suffix}`;
        const counter = { value: 0 };
        gsap.to(counter, {
          value: target,
          duration: 1.8,
          ease: 'power2.out',
          scrollTrigger: { trigger: el, start: 'top 88%', once: true },
          onUpdate: () => {
            el.textContent = `${Math.round(counter.value)}${suffix}`;
          },
        });
      });

      gsap.utils.toArray<HTMLElement>('.reveal').forEach((el) => {
        gsap.fromTo(
          el,
          { y: 44, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            duration: 0.85,
            ease: 'power3.out',
            scrollTrigger: { trigger: el, start: 'top 86%', once: true },
          }
        );
      });

      gsap.fromTo(
        '.feature-card',
        { y: 54, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.7,
          stagger: 0.09,
          ease: 'power3.out',
          clearProps: 'transform,opacity,translate,rotate,scale',
          scrollTrigger: { trigger: '.feature-grid', start: 'top 82%', once: true },
        }
      );

      gsap.fromTo(
        '.flow-line',
        { scaleX: 0 },
        {
          scaleX: 1,
          transformOrigin: 'left center',
          duration: 1.3,
          ease: 'power2.inOut',
          scrollTrigger: { trigger: '.flow', start: 'top 78%', once: true },
        }
      );

      gsap.fromTo(
        '.flow-step',
        { y: 34, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.65,
          stagger: 0.16,
          ease: 'power3.out',
          scrollTrigger: { trigger: '.flow', start: 'top 78%', once: true },
        }
      );

      gsap.to('.hero-visual', {
        yPercent: -9,
        ease: 'none',
        scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true },
      });

      gsap.to('.cta-glow', {
        scale: 1.15,
        opacity: 0.8,
        duration: 4,
        ease: 'sine.inOut',
        yoyo: true,
        repeat: -1,
      });

      // Recalculate trigger positions once webfonts and images have settled.
      requestAnimationFrame(refresh);
      window.addEventListener('load', refresh);
      if (document.fonts?.ready) {
        document.fonts.ready.then(refresh).catch(() => undefined);
      }
    }, rootRef);

    return () => {
      window.removeEventListener('load', refresh);
      ctx.revert();
    };
  }, []);

  const scrollTo = (id: string) => {
    setMobileOpen(false);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div ref={rootRef} className="min-h-dvh overflow-x-clip bg-white text-slate-900">
      {/* ---------------- Header ---------------- */}
      <header className="sticky top-0 z-40 border-b border-slate-200/70 bg-white/80 pt-[env(safe-area-inset-top)] backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="nav-anim flex items-center gap-2.5">
            <img
              src="/brand/topclues-icon-512.png"
              alt="Topclues Solutions"
              className="h-9 w-9 object-contain"
            />
            <div className="leading-tight">
              <div className="text-sm font-bold tracking-tight text-slate-900 sm:text-base">
                Topclues Solutions
              </div>
              <div className="text-[10px] font-medium uppercase tracking-[0.18em] text-slate-400">
                Payroll Portal
              </div>
            </div>
          </div>

          <nav className="hidden items-center gap-1 md:flex">
            {NAV_LINKS.map((link) => (
              <button
                key={link.id}
                onClick={() => scrollTo(link.id)}
                className="nav-anim rounded-lg px-3.5 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
              >
                {link.label}
              </button>
            ))}
          </nav>

          <div className="nav-anim flex items-center gap-2">
            <button
              onClick={() => setLoginOpen(true)}
              className="hidden items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-slate-900/20 transition-all hover:-translate-y-0.5 hover:bg-slate-800 hover:shadow-xl sm:flex"
            >
              <Lock className="h-3.5 w-3.5" />
              Sign In
            </button>
            <button
              onClick={() => setLoginOpen(true)}
              className="rounded-xl bg-slate-900 px-3.5 py-2.5 text-sm font-semibold text-white sm:hidden"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => setMobileOpen((open) => !open)}
              aria-label="Toggle navigation menu"
              className="rounded-lg p-2 text-slate-600 transition-colors hover:bg-slate-100 md:hidden"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <div className="border-t border-slate-200 bg-white px-4 py-3 md:hidden">
            <div className="flex flex-col gap-1">
              {NAV_LINKS.map((link) => (
                <button
                  key={link.id}
                  onClick={() => scrollTo(link.id)}
                  className="rounded-lg px-3 py-2.5 text-left text-sm font-medium text-slate-700 hover:bg-slate-100"
                >
                  {link.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </header>

      {/* ---------------- Hero ---------------- */}
      <section className="hero relative isolate overflow-hidden">
        <div className="pointer-events-none absolute inset-0 -z-10">
          <div className="landing-grid absolute inset-0 opacity-[0.55]" />
          <div className="blob absolute -left-24 top-10 h-72 w-72 rounded-full bg-indigo-400/30 blur-3xl" />
          <div className="blob absolute right-0 top-24 h-80 w-80 rounded-full bg-sky-400/25 blur-3xl" />
          <div className="blob absolute bottom-0 left-1/3 h-72 w-72 rounded-full bg-emerald-400/20 blur-3xl" />
          <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-white to-transparent" />
        </div>

        <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 pb-20 pt-14 sm:px-6 sm:pt-20 lg:grid-cols-2 lg:gap-8 lg:px-8 lg:pb-28 lg:pt-24">
          <div>
            <div className="hero-eyebrow inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white/80 px-3 py-1 text-xs font-semibold text-slate-600 shadow-sm">
              <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
              Payroll · HR · Compliance, unified
            </div>

            <h1 className="mt-6 text-4xl font-extrabold leading-[1.05] tracking-tight text-slate-900 sm:text-5xl lg:text-6xl">
              <span className="hero-line block overflow-hidden pb-1">
                <span className="block">Payroll that</span>
              </span>
              <span className="hero-line block overflow-hidden pb-1">
                <span className="block bg-gradient-to-r from-indigo-600 via-violet-600 to-sky-500 bg-clip-text text-transparent">
                  runs itself.
                </span>
              </span>
            </h1>

            <p className="hero-sub mt-6 max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">
              One secure workspace for salary calculation, branded salary slips, leave and
              resignation workflows — built for Topclues Solutions and the people who keep it
              running.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button
                onClick={() => setLoginOpen(true)}
                className="hero-cta group inline-flex items-center gap-2 rounded-xl bg-slate-900 px-6 py-3.5 text-sm font-semibold text-white shadow-xl shadow-slate-900/20 transition-all hover:-translate-y-0.5 hover:bg-slate-800"
              >
                Open the portal
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </button>
              <button
                onClick={() => scrollTo('workflow')}
                className="hero-cta inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white/80 px-6 py-3.5 text-sm font-semibold text-slate-700 shadow-sm backdrop-blur transition-all hover:-translate-y-0.5 hover:bg-white"
              >
                <Play className="h-4 w-4 text-indigo-600" />
                See how it works
              </button>
            </div>

            <div className="trust-row mt-9 flex flex-wrap items-center gap-x-6 gap-y-3 text-xs font-medium text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                Google verified sign-in
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-indigo-500" />
                Row Level Security
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ScrollText className="h-4 w-4 text-slate-400" />
                Full audit trail
              </span>
            </div>
          </div>

          {/* Hero visual */}
          <div className="hero-visual relative mx-auto w-full max-w-md lg:max-w-none">
            <div className="absolute -inset-4 rounded-[2.5rem] bg-gradient-to-tr from-indigo-500/20 via-sky-400/10 to-emerald-400/20 blur-2xl" />

            <div className="relative rounded-3xl border border-slate-200/80 bg-white/90 p-4 shadow-2xl shadow-indigo-900/10 backdrop-blur sm:p-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-rose-400" />
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
                </div>
                <span className="font-mono text-[11px] font-medium text-slate-400">
                  Payroll · July 2026
                </span>
              </div>

              <div className="mt-4 flex items-end justify-between">
                <div>
                  <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                    Total payroll
                  </div>
                  <div className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900">
                    ₹24,80,000
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-600">
                  <Zap className="h-3 w-3" /> +4.2%
                </span>
              </div>

              <div className="mt-5 flex h-32 items-end gap-2">
                {[48, 66, 42, 78, 58, 88, 72, 96, 64, 82, 54, 74].map((height, index) => (
                  <div
                    key={index}
                    className="bar flex-1 rounded-t-md bg-gradient-to-t from-indigo-200 to-indigo-500"
                    style={{ height: `${height}%` }}
                  />
                ))}
              </div>

              <div className="mt-5 space-y-2.5 border-t border-slate-100 pt-4">
                {[
                  { name: 'Rahul Sharma', role: 'Engineering', amount: '₹84,000' },
                  { name: 'Priya Nair', role: 'Marketing', amount: '₹72,500' },
                  { name: 'Arjun Mehta', role: 'Operations', amount: '₹66,000' },
                ].map((row) => (
                  <div key={row.name} className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-[11px] font-bold text-slate-500">
                        {row.name
                          .split(' ')
                          .map((part) => part[0])
                          .join('')}
                      </div>
                      <div className="leading-tight">
                        <div className="text-xs font-semibold text-slate-800">{row.name}</div>
                        <div className="text-[10px] text-slate-400">{row.role}</div>
                      </div>
                    </div>
                    <div className="font-mono text-xs font-semibold text-slate-700">
                      {row.amount}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Floating cards */}
            <div className="float-card absolute -left-4 -bottom-6 hidden rounded-xl border border-emerald-200 bg-white/95 px-3 py-2 shadow-xl shadow-emerald-900/10 backdrop-blur sm:block">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-100">
                  <FileText className="h-3.5 w-3.5 text-emerald-600" />
                </span>
                <div className="leading-tight">
                  <div className="text-[11px] font-semibold text-slate-800">Salary slip ready</div>
                  <div className="text-[10px] text-emerald-600">Generated in 0.8s</div>
                </div>
              </div>
            </div>

            <div className="float-card absolute -right-4 -top-8 hidden rounded-xl border border-indigo-200 bg-white/95 px-3 py-2 shadow-xl shadow-indigo-900/10 backdrop-blur sm:block">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-indigo-100">
                  <ShieldCheck className="h-3.5 w-3.5 text-indigo-600" />
                </span>
                <div className="leading-tight">
                  <div className="text-[11px] font-semibold text-slate-800">100% compliant</div>
                  <div className="text-[10px] text-indigo-600">Rules engine verified</div>
                </div>
              </div>
            </div>

            <div className="float-card absolute -right-8 top-[30%] hidden rounded-xl border border-sky-200 bg-white/95 px-3 py-2 shadow-xl shadow-sky-900/10 backdrop-blur sm:block">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-sky-100">
                  <CalendarCheck className="h-3.5 w-3.5 text-sky-600" />
                </span>
                <div className="leading-tight">
                  <div className="text-[11px] font-semibold text-slate-800">Leave approved</div>
                  <div className="text-[10px] text-sky-600">2 requests · just now</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ---------------- Marquee ---------------- */}
      <section className="border-y border-slate-200 bg-slate-50/80 py-4">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-4 overflow-hidden">
            <span className="hidden shrink-0 text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-400 sm:block">
              Everything in one place
            </span>
            <div className="relative flex-1 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_8%,black_92%,transparent)]">
              <div className="animate-marquee flex w-max items-center gap-8 whitespace-nowrap">
                {[0, 1].map((copy) => (
                  <React.Fragment key={copy}>
                    {[
                      'Payroll calculation',
                      'Salary slips',
                      'Leave management',
                      'Resignation workflow',
                      'Bank details',
                      'Audit logs',
                      'Excel import',
                      'Role-based access',
                    ].map((item) => (
                      <span
                        key={`${copy}-${item}`}
                        className="inline-flex items-center gap-2 text-xs font-medium text-slate-500"
                      >
                        <span className="h-1 w-1 rounded-full bg-indigo-400" />
                        {item}
                      </span>
                    ))}
                  </React.Fragment>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ---------------- Stats ---------------- */}
      <section className="bg-white py-16 sm:py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="reveal grid grid-cols-2 gap-6 rounded-3xl border border-slate-200 bg-gradient-to-br from-slate-50 to-white p-8 shadow-sm sm:p-10 lg:grid-cols-4">
            {STATS.map((stat) => (
              <div key={stat.label} className="text-center lg:text-left">
                <div
                  className="text-4xl font-extrabold tracking-tight text-slate-900 sm:text-5xl"
                  data-count={stat.value}
                  data-suffix={stat.suffix}
                >
                  {stat.value}
                  {stat.suffix}
                </div>
                <div className="mt-2 text-xs font-medium text-slate-500 sm:text-sm">
                  {stat.label}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ---------------- Features ---------------- */}
      <section id="features" className="scroll-mt-20 bg-slate-50 py-20 sm:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="reveal mx-auto max-w-2xl text-center">
            <span className="inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-600">
              <Sparkles className="h-3.5 w-3.5" />
              Built for real payroll teams
            </span>
            <h2 className="mt-4 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
              Every payroll task, one calm dashboard
            </h2>
            <p className="mt-4 text-base text-slate-600">
              Stop stitching together spreadsheets, PDF tools and email threads. The Topclues
              portal keeps the entire payroll lifecycle in one auditable place.
            </p>
          </div>

          <div className="feature-grid mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feature) => (
              <div
                key={feature.title}
                className="feature-card group relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition-shadow duration-300 hover:-translate-y-1 hover:border-slate-300 hover:shadow-xl hover:shadow-slate-900/5"
              >
                <div
                  className={`inline-flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br ${feature.tint} text-white shadow-lg`}
                >
                  <feature.icon className="h-5 w-5" />
                </div>
                <h3 className="mt-5 text-base font-bold text-slate-900">{feature.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{feature.body}</p>
                <div className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full bg-slate-100 opacity-0 blur-2xl transition-opacity duration-300 group-hover:opacity-100" />
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ---------------- Workflow ---------------- */}
      <section id="workflow" className="scroll-mt-20 bg-white py-20 sm:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="reveal mx-auto max-w-2xl text-center">
            <span className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-600">
              <Clock className="h-3.5 w-3.5" />
              From sheet to slip in minutes
            </span>
            <h2 className="mt-4 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
              Three steps. That's the whole month.
            </h2>
            <p className="mt-4 text-base text-slate-600">
              A workflow designed to remove the repetitive work without hiding the numbers.
            </p>
          </div>

          <div className="flow relative mt-16">
            <div className="flow-line absolute left-0 right-0 top-8 hidden h-px bg-gradient-to-r from-indigo-200 via-indigo-400 to-emerald-300 lg:block" />
            <div className="grid gap-8 lg:grid-cols-3 lg:gap-10">
              {STEPS.map((step) => (
                <div key={step.step} className="flow-step relative">
                  <div className="flex items-center gap-4 lg:block">
                    <div className="relative z-10 inline-flex h-16 w-16 items-center justify-center rounded-2xl border border-slate-200 bg-white shadow-lg shadow-slate-900/5">
                      <step.icon className="h-6 w-6 text-indigo-600" />
                      <span className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 font-mono text-[10px] font-bold text-white">
                        {step.step}
                      </span>
                    </div>
                    <h3 className="text-lg font-bold text-slate-900 lg:mt-5">{step.title}</h3>
                  </div>
                  <p className="mt-3 max-w-sm text-sm leading-relaxed text-slate-600">
                    {step.body}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ---------------- Security ---------------- */}
      <section id="security" className="scroll-mt-20 bg-slate-50 py-20 sm:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="reveal relative overflow-hidden rounded-3xl bg-slate-950 p-8 shadow-2xl sm:p-12 lg:p-16">
            <div className="pointer-events-none absolute inset-0">
              <div className="absolute -right-20 -top-20 h-72 w-72 rounded-full bg-indigo-500/20 blur-3xl" />
              <div className="absolute -bottom-24 left-1/4 h-72 w-72 rounded-full bg-emerald-500/10 blur-3xl" />
              <div className="landing-grid-dark absolute inset-0 opacity-40" />
            </div>

            <div className="relative grid gap-10 lg:grid-cols-2 lg:items-center">
              <div>
                <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-semibold text-slate-300">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                  Security by default
                </span>
                <h2 className="mt-4 text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
                  Salary data deserves bank-grade care
                </h2>
                <p className="mt-4 max-w-lg text-base leading-relaxed text-slate-400">
                  Access is verified end-to-end. Staff see only their own records, HR manages the
                  team, and every change leaves a permanent trace.
                </p>

                <ul className="mt-8 space-y-3">
                  {SECURITY_POINTS.map((point) => (
                    <li key={point} className="flex items-start gap-3 text-sm text-slate-300">
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/15">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                      </span>
                      {point}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                {[
                  { icon: Lock, title: 'OAuth 2.0', body: 'Google verified identity' },
                  { icon: Users, title: 'RLS', body: 'Database-level isolation' },
                  { icon: ScrollText, title: 'Audit', body: 'Immutable event history' },
                  { icon: Building2, title: 'Roles', body: 'Admin · HR · Staff' },
                ].map((item) => (
                  <div
                    key={item.title}
                    className="rounded-2xl border border-white/10 bg-white/5 p-5 backdrop-blur transition-colors hover:bg-white/10"
                  >
                    <item.icon className="h-5 w-5 text-indigo-300" />
                    <div className="mt-3 text-sm font-bold text-white">{item.title}</div>
                    <div className="mt-1 text-xs text-slate-400">{item.body}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ---------------- Why ---------------- */}
      <section id="why" className="scroll-mt-20 bg-white py-20 sm:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid gap-10 lg:grid-cols-2 lg:items-center">
            <div className="reveal">
              <span className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-600">
                <Zap className="h-3.5 w-3.5 text-amber-500" />
                Made for Topclues
              </span>
              <h2 className="mt-4 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
                Less admin. More trust.
              </h2>
              <p className="mt-4 text-base leading-relaxed text-slate-600">
                The portal is tuned to the way Topclues actually pays people — editable rules,
                custom departments, Devanagari salary slip footers and a self-service staff
                experience.
              </p>

              <div className="mt-8 grid gap-4 sm:grid-cols-2">
                {[
                  { title: 'Editable payroll rules', body: 'Tune every allowance and deduction.' },
                  { title: 'Self-service staff', body: 'Slips, bank details and leave, on demand.' },
                  { title: 'Accurate by design', body: 'Tested calculations and clear breakdowns.' },
                  { title: 'Always accountable', body: 'Approvals and edits fully traceable.' },
                ].map((item) => (
                  <div
                    key={item.title}
                    className="rounded-xl border border-slate-200 bg-slate-50/60 p-4"
                  >
                    <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                      <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                      {item.title}
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-500">{item.body}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="reveal relative">
              <div className="absolute -inset-4 rounded-3xl bg-gradient-to-tr from-indigo-100 via-sky-50 to-emerald-100 blur-xl" />
              <div className="relative rounded-3xl border border-slate-200 bg-white p-6 shadow-xl shadow-slate-900/5 sm:p-8">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-900 text-sm font-bold text-white">
                    TS
                  </div>
                  <div>
                    <div className="text-sm font-bold text-slate-900">Topclues Solutions</div>
                    <div className="text-xs text-slate-400">Payroll team · Internal</div>
                  </div>
                </div>
                <blockquote className="mt-6 text-lg font-medium leading-relaxed text-slate-700">
                  “Payroll used to be a spreadsheet marathon. Now the numbers are ready before the
                  coffee is — and every employee can find their own slip.”
                </blockquote>
                <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-5">
                  <div className="text-xs font-medium text-slate-500">
                    Built for the people who run the company
                  </div>
                  <button
                    onClick={() => setLoginOpen(true)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-600 transition-colors hover:text-indigo-700"
                  >
                    Sign in <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ---------------- CTA ---------------- */}
      <section className="relative overflow-hidden bg-slate-50 py-20 sm:py-24">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
          <div className="reveal relative overflow-hidden rounded-3xl border border-slate-200 bg-white p-10 text-center shadow-xl shadow-slate-900/5 sm:p-16">
            <div className="cta-glow pointer-events-none absolute left-1/2 top-0 h-56 w-56 -translate-x-1/2 rounded-full bg-indigo-300/30 blur-3xl" />
            <div className="relative">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-900 text-white shadow-lg">
                <Wallet className="h-6 w-6" />
              </div>
              <h2 className="mt-6 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
                Your next payroll run is already easier
              </h2>
              <p className="mx-auto mt-4 max-w-xl text-base text-slate-600">
                Sign in with your verified Topclues account and pick up exactly where you left
                off. Staff, HR and leadership each get a tailored workspace.
              </p>
              <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                <button
                  onClick={() => setLoginOpen(true)}
                  className="group inline-flex items-center gap-2 rounded-xl bg-slate-900 px-7 py-3.5 text-sm font-semibold text-white shadow-xl shadow-slate-900/20 transition-all hover:-translate-y-0.5 hover:bg-slate-800"
                >
                  Sign in to the portal
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                </button>
                <button
                  onClick={() => scrollTo('features')}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-7 py-3.5 text-sm font-semibold text-slate-700 transition-all hover:-translate-y-0.5 hover:bg-slate-50"
                >
                  Explore features
                </button>
              </div>
            </div>
          </div>

          <div className="mt-10 reveal">
            <PwaInstallGuideCard variant="landing" />
          </div>
        </div>
      </section>

      {/* ---------------- Footer ---------------- */}
      <footer className="border-t border-slate-200 bg-white py-10">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-6 px-4 sm:px-6 md:flex-row lg:px-8">
          <div className="flex items-center gap-2.5">
            <img
              src="/brand/topclues-icon-512.png"
              alt="Topclues Solutions"
              className="h-8 w-8 object-contain"
            />
            <div className="leading-tight">
              <div className="text-sm font-bold text-slate-900">Topclues Solutions</div>
              <div className="text-[11px] text-slate-400">Payroll &amp; Salary Slip Management</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-5 text-xs font-medium text-slate-500">
            {NAV_LINKS.map((link) => (
              <button
                key={link.id}
                onClick={() => scrollTo(link.id)}
                className="transition-colors hover:text-slate-900"
              >
                {link.label}
              </button>
            ))}
            {onOpenWorkTime && (
              <button
                type="button"
                onClick={onOpenWorkTime}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-100"
              >
                <ScanFace className="h-3.5 w-3.5" />
                WorkTime Login
              </button>
            )}
          </div>

          <div className="text-[11px] text-slate-400">
            © {new Date().getFullYear()} Topclues Solutions. All rights reserved.
          </div>
        </div>
      </footer>

      {/* ---------------- Login modal ---------------- */}
      {loginOpen && (
        <div className="modal-fade fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/50 p-4 backdrop-blur-sm sm:items-center">
          <div
            className="absolute inset-0"
            aria-hidden="true"
            onClick={() => setLoginOpen(false)}
          />
          <div className="modal-pop relative my-auto w-full max-w-md">
            <LoginCard
              onClose={() => setLoginOpen(false)}
              onOpenWorkTime={
                onOpenWorkTime
                  ? () => {
                      setLoginOpen(false);
                      onOpenWorkTime();
                    }
                  : undefined
              }
              showBrand
            />
          </div>
        </div>
      )}
    </div>
  );
};
