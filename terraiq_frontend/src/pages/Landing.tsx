import * as React from "react";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { motion, useReducedMotion } from "framer-motion";
import {
  ArrowRight, CalendarRange, Check, Crown, Gauge, Headset, Languages, ListOrdered, MessageSquareText, Mic, Play,
  ReceiptIndianRupee, Smartphone, Sprout, Tractor, Users, Wheat, Wrench,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Logo, LogoMark } from "@/components/Logo";
import { LanguageSwitch } from "@/components/LanguageSwitch";

const ROLES = [
  { role: "owner", icon: <Crown />, pages: ["nav.dashboard", "nav.reports", "nav.finance", "nav.masters", "nav.audit", "nav.settings"] },
  { role: "staff", icon: <Headset />, pages: ["nav.requests", "nav.queue", "nav.board", "nav.bookings", "nav.billing", "nav.dues"] },
  { role: "operator", icon: <Tractor />, pages: ["op.tab_jobs", "op.tab_diesel", "op.tab_breakdown"] },
  { role: "mechanic", icon: <Wrench />, pages: ["mech.tab_alerts", "mech.tab_service", "mech.tab_log", "mech.tab_parts"] },
] as const;

const ease = [0.22, 1, 0.36, 1] as const;

/** Fades content up once as it scrolls into view. */
function Reveal({ children, className, delay = 0 }: { children: React.ReactNode; className?: string; delay?: number }) {
  return (
    <motion.div className={className} initial={{ opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-60px" }} transition={{ duration: 0.6, ease, delay }}>
      {children}
    </motion.div>
  );
}

function Eyebrow({ children, light }: { children: React.ReactNode; light?: boolean }) {
  return (
    <p className={cn("inline-flex items-center gap-2 text-[11px] font-semibold tracking-[0.18em] uppercase", light ? "text-sun" : "text-primary")}>
      <Wheat className="size-3.5" />{children}
    </p>
  );
}

/** Public home page for signed-out visitors. */
export default function Landing() {
  const { t } = useTranslation();
  const [scrolled, setScrolled] = React.useState(false);
  React.useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  const links = [["#features", "landing.link_features"], ["#how", "landing.link_how"], ["#roles", "landing.link_roles"]];

  return (
    <div className="min-h-full overflow-x-clip">
      <header className={cn("sticky top-0 z-40 transition-[background-color,border-color,box-shadow] duration-300", scrolled ? "glass border-b border-border/80 shadow-[0_6px_20px_-16px_rgb(22_32_26/0.4)]" : "border-b border-transparent")}>
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-4 sm:px-6">
          <Link to="/" aria-label="TerraIQ"><Logo /></Link>
          <nav className="hidden flex-1 justify-center gap-1 text-[13.5px] font-medium text-foreground/70 md:flex">
            {links.map(([href, key]) => (
              <a key={href} href={href} className="rounded-full px-3.5 py-2 transition-colors hover:bg-muted hover:text-foreground">{t(key)}</a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2 md:ml-0">
            <LanguageSwitch />
            <Button asChild variant="ghost" className="hidden sm:inline-flex"><Link to="/login">{t("landing.cta_signin")}</Link></Button>
            <Button asChild className="rounded-full px-4"><Link to="/signup">{t("landing.cta_join")}</Link></Button>
          </div>
        </div>
      </header>

      <Hero />
      <MachineStrip />
      <Features />
      <Steps />
      <RolesSection />

      {/* Closing call to action */}
      <section className="mx-auto max-w-7xl px-4 pt-8 pb-16 sm:px-6 sm:pb-24">
        <Reveal className="relative overflow-hidden rounded-[32px] bg-dawn px-6 py-14 text-center text-white sm:px-10 sm:py-20">
          <div aria-hidden className="absolute inset-0 bg-furrows-light [mask-image:linear-gradient(to_top,black,transparent_80%)]" />
          <div aria-hidden className="absolute -top-16 left-1/2 size-40 -translate-x-1/2 rounded-full bg-sun/50 blur-3xl" />
          <Hills className="absolute inset-x-0 bottom-0 h-24 w-full opacity-50" />
          <div className="relative">
            <LogoMark className="mx-auto size-14 shadow-2xl" />
            <h2 className="mx-auto mt-6 max-w-2xl font-display text-4xl font-semibold tracking-tight sm:text-6xl">{t("landing.cta_title")}</h2>
            <p className="mx-auto mt-4 max-w-md text-[15px] text-white/75 sm:text-base">{t("landing.cta_sub")}</p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Button asChild size="lg" variant="accent" className="group rounded-full px-6"><Link to="/login">{t("landing.cta_signin")} <ArrowRight className="transition-transform group-hover:translate-x-1" /></Link></Button>
              <Button asChild size="lg" variant="ghost" className="rounded-full border border-white/25 px-6 text-white hover:bg-white/10 hover:text-white"><Link to="/signup">{t("landing.cta_join")}</Link></Button>
            </div>
          </div>
        </Reveal>
      </section>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-8 text-[13px] text-muted-foreground sm:px-6">
          <Logo sub={t("app.business")} />
          <p>© {new Date().getFullYear()} · {t("landing.footer")}</p>
        </div>
      </footer>
    </div>
  );
}

/* ───────────────────────────── Hero ───────────────────────────── */

function Hero() {
  const { t } = useTranslation();
  const facts = [
    { icon: <Languages />, k: "landing.fact_lang" },
    { icon: <Users />, k: "landing.fact_roles" },
    { icon: <MessageSquareText />, k: "landing.fact_sms" },
  ];
  return (
    <section className="relative">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 -top-16 h-[640px] bg-furrows" />
      <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-4 pt-10 pb-16 sm:px-6 sm:pt-16 lg:grid-cols-[1.02fr_1fr] lg:gap-10 lg:pt-20 lg:pb-24">
        <div className="max-lg:text-center">
          <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease }}
            className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-card/80 py-1 pr-3.5 pl-1 text-[12.5px] text-foreground/80 shadow-soft">
            <span className="grid size-6 place-items-center rounded-full bg-brand text-primary-foreground"><Sprout className="size-3.5" /></span>
            {t("landing.badge")}
          </motion.div>
          <motion.h1 initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, ease, delay: 0.06 }}
            className="mt-6 font-display text-[42px] leading-[1.02] font-semibold tracking-tight text-forest sm:text-6xl lg:text-[68px]">
            {t("landing.title_a")}{" "}
            <span className="relative inline-block">
              <span className="text-gradient italic">{t("landing.title_b")}</span>
              <svg aria-hidden viewBox="0 0 300 14" preserveAspectRatio="none" className="absolute -bottom-2 left-0 h-3 w-full text-sun">
                <motion.path d="M2 9 C 60 2, 120 2, 160 7 S 260 12, 298 4" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round"
                  initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.1, ease, delay: 0.6 }} />
              </svg>
            </span>
          </motion.h1>
          <motion.p initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease, delay: 0.14 }}
            className="mt-7 max-w-xl text-base leading-relaxed text-muted-foreground max-lg:mx-auto sm:text-lg">
            {t("landing.sub")}
          </motion.p>
          <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease, delay: 0.22 }}
            className="mt-8 flex flex-wrap gap-3 max-lg:justify-center">
            <Button asChild size="lg" className="group h-12 rounded-full px-6 text-[15px]"><Link to="/login">{t("landing.cta_signin")} <ArrowRight className="transition-transform group-hover:translate-x-1" /></Link></Button>
            <Button asChild size="lg" variant="outline" className="h-12 rounded-full px-6 text-[15px]"><Link to="/signup">{t("landing.cta_join")}</Link></Button>
          </motion.div>
          <motion.ul initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.6, delay: 0.4 }}
            className="mt-9 flex flex-wrap gap-x-6 gap-y-3 text-[13px] font-medium text-foreground/70 max-lg:justify-center">
            {facts.map((f) => (
              <li key={f.k} className="flex items-center gap-2 [&_svg]:size-4 [&_svg]:text-primary">{f.icon}{t(f.k)}</li>
            ))}
          </motion.ul>
        </div>
        <motion.div initial={{ opacity: 0, scale: 0.97, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={{ duration: 0.9, ease, delay: 0.15 }}>
          <FieldConsole />
        </motion.div>
      </div>
    </section>
  );
}

function Hills({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 800 120" preserveAspectRatio="none" className={className}>
      <path d="M0 70 C 150 30, 300 30, 420 60 S 680 100, 800 50 V120 H0Z" fill="#2f8a55" fillOpacity=".55" />
      <path d="M0 95 C 200 60, 360 70, 520 92 S 720 110, 800 85 V120 H0Z" fill="#1f6b46" fillOpacity=".8" />
      <g stroke="#0f3322" strokeOpacity=".35" strokeWidth="2" fill="none">
        <path d="M0 104 C 220 80, 420 92, 800 98" /><path d="M0 114 C 240 96, 440 104, 800 110" />
      </g>
    </svg>
  );
}

/** Hero illustration: the day's flow as floating cards over a dawn field. Sample data, labelled as such. */
function FieldConsole() {
  const { t } = useTranslation();
  return (
    <div className="relative mx-auto w-full max-w-[560px]">
      <div className="relative aspect-[1/1.32] overflow-hidden rounded-[32px] min-[480px]:aspect-[1/1.02] bg-dawn shadow-[0_40px_80px_-40px_rgb(15_42_28/0.7)] sm:aspect-[1.08/1]">
        <div aria-hidden className="absolute inset-0 bg-furrows-light" />
        <div aria-hidden className="absolute top-[14%] right-[16%] size-24 rounded-full bg-gradient-to-br from-[#ffe3a1] to-sun shadow-[0_0_80px_30px_rgb(239_180_63/0.45)] sm:size-28" />
        <Hills className="absolute inset-x-0 bottom-0 h-[38%] w-full" />
        <span className="absolute top-4 left-4 rounded-full bg-black/25 px-2.5 py-1 text-[10px] font-medium text-white/80 backdrop-blur">{t("landing.mock_label")}</span>
      </div>

      {/* Voice note → request */}
      <div className="absolute top-[11%] -left-2 w-[68%] animate-float sm:-left-8 sm:w-[60%]">
        <MockCard>
          <div className="flex items-center gap-2.5">
            <span className="relative grid size-9 place-items-center rounded-full bg-destructive text-white">
              <span className="absolute inset-0 animate-ping rounded-full bg-destructive/40 [animation-duration:2s]" />
              <Mic className="relative size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold text-muted-foreground">{t("landing.mock_voice")}</p>
              <Waveform />
            </div>
          </div>
          <p className="mt-2.5 text-[12.5px] leading-snug text-foreground/85">“{t("landing.mock_voice_text")}”</p>
          <div className="mt-2.5 flex flex-wrap gap-1">
            {[t("machine_type.tractor"), t("crop.soybean")].map((c) => (
              <span key={c} className="rounded-full bg-primary-soft px-2 py-0.5 text-[10.5px] font-semibold text-primary">{c}</span>
            ))}
          </div>
        </MockCard>
      </div>

      {/* Fair queue */}
      <div className="absolute top-[42%] -right-2 w-[58%] animate-float [animation-delay:-2s] sm:-right-8 sm:w-[50%]">
        <MockCard>
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground"><ListOrdered className="size-3.5 text-primary" />{t("nav.queue")} · {t("machine_type.seed_drill")}</p>
          <ul className="mt-2 space-y-1.5">
            {[["Mohan S.", "3.0"], ["Kamla Y.", "6.6"], ["Ramlal J.", "2.2"]].map(([n, a], i) => (
              <li key={n} className={cn("flex items-center gap-2 rounded-lg px-1.5 py-1 text-[12px]", i === 0 && "bg-primary-soft")}>
                <span className={cn("grid size-5 place-items-center rounded-full font-mono text-[10px] font-bold", i === 0 ? "bg-primary text-white" : "bg-muted text-muted-foreground")}>{i + 1}</span>
                <span className="flex-1 truncate font-medium">{n}</span>
                <span className="font-mono text-[10.5px] text-muted-foreground">{a} {t("units.acres")}</span>
              </li>
            ))}
          </ul>
        </MockCard>
      </div>

      {/* Operator hour meter */}
      <div className="absolute bottom-[7%] left-[4%] w-[46%] animate-float [animation-delay:-4s] sm:w-[40%]">
        <MockCard className="bg-forest text-white ring-white/10">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-white/60"><Gauge className="size-3.5 text-sun" />{t("landing.mock_meter")}</p>
          <p className="mt-1 font-mono text-2xl font-semibold tracking-tight tabular-nums"><CountUp to={1284.6} /> <span className="text-sm text-white/50">h</span></p>
          <div className="mt-2 flex items-center gap-1.5 rounded-lg bg-sun px-2 py-1.5 text-[11px] font-bold text-ink"><Play className="size-3 fill-current" />{t("op.start_job")}</div>
        </MockCard>
      </div>

      {/* SMS to farmer */}
      <div className="absolute right-[3%] bottom-[-4%] w-[50%] animate-float [animation-delay:-1s] sm:w-[44%]">
        <MockCard>
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground"><Smartphone className="size-3.5 text-info" />{t("landing.mock_sms")}</p>
          <p className="mt-1.5 rounded-xl rounded-tl-sm bg-info-soft px-2.5 py-2 text-[11.5px] leading-snug text-foreground/85">{t("landing.mock_sms_body")}</p>
        </MockCard>
      </div>
    </div>
  );
}

function MockCard({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div aria-hidden className={cn("rounded-2xl bg-card/95 p-3 shadow-[0_18px_40px_-18px_rgb(15_42_28/0.55)] ring-1 ring-black/5 backdrop-blur sm:p-3.5", className)}>{children}</div>;
}

function Waveform() {
  const bars = [6, 12, 18, 9, 14, 20, 11, 7, 16, 10, 5, 13, 19, 8, 12, 6];
  return (
    <div className="mt-1 flex h-5 items-center gap-[3px]">
      {bars.map((h, i) => (
        <motion.span key={i} className="w-[3px] rounded-full bg-primary/70" style={{ height: h }}
          animate={{ scaleY: [1, 0.45, 1] }} transition={{ duration: 1.2, repeat: Infinity, delay: i * 0.07, ease: "easeInOut" }} />
      ))}
    </div>
  );
}

function CountUp({ to }: { to: number }) {
  const reduce = useReducedMotion();
  const [v, setV] = React.useState(reduce ? to : to - 6);
  React.useEffect(() => {
    if (reduce) return;
    let raf = 0;
    const start = performance.now();
    const from = to - 6;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / 2200);
      setV(from + (to - from) * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, reduce]);
  return <>{v.toLocaleString("en-IN", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</>;
}

/* ───────────────────────── Machine ticker ───────────────────────── */

function MachineStrip() {
  const { t } = useTranslation();
  const items = [
    ...["tractor", "seed_drill", "harvester", "straw_reaper"].map((k) => ({ icon: <Tractor />, label: t(`machine_type.${k}`) })),
    ...["soybean", "wheat"].map((k) => ({ icon: <Wheat />, label: t(`crop.${k}`) })),
  ];
  const row = [...items, ...items];
  return (
    <section aria-label={t("landing.machines_title")} className="border-y border-border bg-card/60">
      <div className="mx-auto flex max-w-7xl items-center gap-6 px-4 py-4 sm:px-6">
        <p className="hidden shrink-0 text-[12px] font-semibold text-muted-foreground lg:block">{t("landing.machines_title")}</p>
        <div className="relative flex-1 overflow-hidden [mask-image:linear-gradient(90deg,transparent,black_8%,black_92%,transparent)]">
          <ul className="flex w-max animate-marquee gap-3 hover:[animation-play-state:paused]">
            {[...row, ...row].map((it, i) => (
              <li key={i} aria-hidden={i >= items.length} className="flex shrink-0 items-center gap-2 rounded-full border border-border bg-card px-3.5 py-1.5 text-[13px] font-medium text-foreground/80 [&_svg]:size-4 [&_svg]:text-primary">
                {it.icon}{it.label}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

/* ───────────────────────────── Features (bento) ───────────────────────────── */

function Features() {
  const { t } = useTranslation();
  return (
    <section id="features" className="mx-auto max-w-7xl scroll-mt-20 px-4 py-20 sm:px-6 sm:py-28">
      <Reveal className="mx-auto mb-12 max-w-2xl text-center">
        <Eyebrow>{t("landing.feat_eyebrow")}</Eyebrow>
        <h2 className="mt-4 font-display text-4xl font-semibold tracking-tight text-forest sm:text-5xl">{t("landing.feat_title")}</h2>
      </Reveal>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        <Bento k="f1" icon={<Mic />} className="md:col-span-2" visual={
          <div className="flex items-end gap-3">
            <div className="flex-1 rounded-2xl border border-border bg-background/70 p-3">
              <div className="flex h-10 items-center gap-[3px]">
                {Array.from({ length: 42 }, (_, i) => (
                  <span key={i} className="w-1 flex-1 rounded-full bg-primary/60 transition-all duration-500 group-hover:bg-primary" style={{ height: `${20 + Math.abs(Math.sin(i * 1.7)) * 75}%` }} />
                ))}
              </div>
            </div>
            <ArrowRight className="mb-4 size-5 shrink-0 text-muted-foreground transition-transform duration-300 group-hover:translate-x-1" />
            <div className="hidden w-48 shrink-0 space-y-1.5 rounded-2xl border border-border bg-background/70 p-3 sm:block">
              {[t("requests.service"), t("common.village"), t("requests.wanted_date")].map((l, i) => (
                <div key={l} className="flex items-center gap-2 text-[11px]"><Check className="size-3 text-success" /><span className="text-muted-foreground">{l}</span><span className={cn("ml-auto h-1.5 rounded-full bg-primary/40", ["w-10", "w-8", "w-12"][i])} /></div>
              ))}
            </div>
          </div>
        } />
        <Bento k="f2" icon={<ListOrdered />} visual={
          <div className="space-y-1.5">
            {[1, 2, 3].map((n) => (
              <div key={n} className="flex items-center gap-2.5 rounded-xl border border-border bg-background/70 px-2.5 py-2 transition-transform duration-300 group-hover:translate-x-1" style={{ transitionDelay: `${n * 40}ms` }}>
                <span className={cn("grid size-6 place-items-center rounded-full font-mono text-[11px] font-bold", n === 1 ? "bg-primary text-white" : "bg-muted text-muted-foreground")}>{n}</span>
                <span className="h-2 flex-1 rounded-full bg-muted" /><span className="h-2 w-8 rounded-full bg-muted" />
              </div>
            ))}
          </div>
        } />
        <Bento k="f3" icon={<CalendarRange />} className="lg:col-span-2" visual={
          <div className="space-y-2 rounded-2xl border border-border bg-background/70 p-3">
            {[[8, 40, "bg-primary/80"], [30, 45, "bg-sun"], [4, 28, "bg-info/70"]].map(([l, w, c], i) => (
              <div key={i} className="relative h-5 rounded-md bg-muted/70">
                <span className={cn("absolute inset-y-0 rounded-md transition-all duration-500 group-hover:brightness-110", c as string)} style={{ left: `${l}%`, width: `${w}%` }} />
              </div>
            ))}
          </div>
        } />
        <Bento k="f4" icon={<ReceiptIndianRupee />} visual={
          <div className="flex items-center justify-between rounded-2xl border border-border bg-background/70 p-3">
            <div><p className="font-mono text-xl font-semibold">₹ 4,800</p><p className="text-[11px] text-muted-foreground">INV-0142</p></div>
            <div className="flex gap-1.5">{["UPI", t("billing.method_cash")].map((m) => <span key={m} className="rounded-full bg-success-soft px-2 py-0.5 text-[11px] font-semibold text-success">{m}</span>)}</div>
          </div>
        } />
        <Bento k="f5" icon={<Wrench />} visual={
          <div className="rounded-2xl border border-border bg-background/70 p-3">
            <div className="flex items-center justify-between text-[11px]"><span className="font-semibold">T-01</span><span className="text-warning">{t("status.due_soon")}</span></div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted"><span className="block h-full w-[82%] rounded-full bg-gradient-to-r from-success via-sun to-warning transition-[width] duration-700 group-hover:w-[90%]" /></div>
          </div>
        } />
        <Bento k="f6" icon={<Smartphone />} className="md:col-span-2" visual={
          <div className="rounded-2xl rounded-tl-sm bg-info-soft p-3 text-[12px] leading-snug text-foreground/85">
            {t("pub.namaste")} 🙏 {t("landing.mock_sms_body")}
          </div>
        } />
      </div>
    </section>
  );
}

function Bento({ k, icon, visual, className }: { k: string; icon: React.ReactNode; visual: React.ReactNode; className?: string }) {
  const { t } = useTranslation();
  return (
    <Reveal className={className}>
      <div className="group relative flex h-full flex-col overflow-hidden rounded-3xl border border-border bg-card p-6 shadow-soft transition-[transform,box-shadow,border-color] duration-300 ease-out hover:-translate-y-1 hover:border-primary/25 hover:shadow-lift">
        <div aria-hidden className="pointer-events-none absolute -top-24 -right-24 size-56 rounded-full bg-sun/0 blur-3xl transition-colors duration-500 group-hover:bg-sun/20" />
        <span className="relative grid size-11 place-items-center rounded-2xl bg-primary-soft text-primary transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-6 [&_svg]:size-5">{icon}</span>
        <h3 className="relative mt-5 font-display text-xl font-semibold tracking-tight">{t(`landing.${k}_t`)}</h3>
        <p className="relative mt-1.5 text-[14px] leading-relaxed text-muted-foreground">{t(`landing.${k}_b`)}</p>
        <div aria-hidden className="relative mt-6 flex-1 content-end">{visual}</div>
      </div>
    </Reveal>
  );
}

/* ───────────────────────────── Steps ───────────────────────────── */

function Steps() {
  const { t } = useTranslation();
  const icons = [<Headset key="1" />, <Tractor key="2" />, <ReceiptIndianRupee key="3" />];
  return (
    <section id="how" className="relative scroll-mt-20 overflow-hidden bg-forest py-20 text-white sm:py-28">
      <div aria-hidden className="absolute inset-0 bg-furrows-light" />
      <div aria-hidden className="absolute -top-32 right-0 size-96 rounded-full bg-sun/15 blur-3xl" />
      <div className="relative mx-auto max-w-7xl px-4 sm:px-6">
        <Reveal className="mx-auto mb-14 max-w-2xl text-center">
          <Eyebrow light>{t("landing.steps_eyebrow")}</Eyebrow>
          <h2 className="mt-4 font-display text-4xl font-semibold tracking-tight sm:text-5xl">{t("landing.steps_title")}</h2>
        </Reveal>
        <div className="relative grid grid-cols-1 gap-10 md:grid-cols-3 md:gap-6">
          <svg aria-hidden className="absolute top-8 left-[16%] hidden h-4 w-[68%] md:block" viewBox="0 0 600 16" preserveAspectRatio="none">
            <motion.path d="M0 8 C 100 0, 200 16, 300 8 S 500 0, 600 8" fill="none" stroke="#efb43f" strokeOpacity=".6" strokeWidth="2" strokeDasharray="6 8"
              initial={{ pathLength: 0 }} whileInView={{ pathLength: 1 }} viewport={{ once: true }} transition={{ duration: 1.4, ease }} />
          </svg>
          {[1, 2, 3].map((n, i) => (
            <Reveal key={n} delay={i * 0.12} className="relative text-center">
              <span className="relative mx-auto grid size-16 place-items-center rounded-full bg-forest ring-1 ring-white/15 [&_svg]:size-6 [&_svg]:text-sun">
                <span className="absolute inset-1 rounded-full bg-white/[0.06]" />
                <span className="relative">{icons[i]}</span>
                <span className="absolute -top-1 -right-1 grid size-6 place-items-center rounded-full bg-sun font-mono text-[11px] font-bold text-ink">{n}</span>
              </span>
              <h3 className="mt-6 font-display text-2xl font-semibold">{t(`landing.s${n}_t`)}</h3>
              <p className="mx-auto mt-2 max-w-xs text-[14.5px] leading-relaxed text-white/70">{t(`landing.s${n}_b`)}</p>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ───────────────────────────── Roles ───────────────────────────── */

function RolesSection() {
  const { t } = useTranslation();
  const [role, setRole] = React.useState<(typeof ROLES)[number]["role"]>("staff");
  const activeRole = ROLES.find((r) => r.role === role)!;
  return (
    <section id="roles" className="mx-auto max-w-7xl scroll-mt-20 px-4 py-20 sm:px-6 sm:py-28">
      <Reveal className="mx-auto mb-12 max-w-2xl text-center">
        <Eyebrow>{t("landing.roles_eyebrow")}</Eyebrow>
        <h2 className="mt-4 font-display text-4xl font-semibold tracking-tight text-forest sm:text-5xl">{t("landing.roles_title")}</h2>
      </Reveal>
      <Reveal className="mx-auto grid max-w-5xl grid-cols-1 gap-4 md:grid-cols-[260px_1fr]">
        <div role="tablist" aria-label={t("landing.roles_title")} className="flex gap-2 overflow-x-auto pb-1 md:flex-col md:overflow-visible">
          {ROLES.map((r) => {
            const on = role === r.role;
            return (
              <button key={r.role} role="tab" aria-selected={on} onClick={() => setRole(r.role)}
                className={cn("relative flex shrink-0 items-center gap-3 rounded-2xl border px-4 py-3.5 text-left text-[14px] font-semibold transition-colors cursor-pointer [&_svg]:size-[18px]",
                  on ? "border-primary/30 text-foreground" : "border-border bg-card/60 text-muted-foreground hover:border-primary/20 hover:text-foreground")}>
                {on && <motion.span layoutId="role-pill" className="absolute inset-0 rounded-2xl bg-card shadow-lift ring-1 ring-primary/20" transition={{ type: "spring", bounce: 0.15, duration: 0.45 }} />}
                <span className={cn("relative grid size-9 place-items-center rounded-xl transition-colors", on ? "bg-brand text-white" : "bg-muted")}>{r.icon}</span>
                <span className="relative">{t(`roles.${r.role}`)}</span>
              </button>
            );
          })}
        </div>
        <div role="tabpanel" className="relative min-h-64 overflow-hidden rounded-3xl border border-border bg-card p-7 shadow-soft sm:p-9">
          <div aria-hidden className="absolute -right-8 -bottom-10 text-primary/[0.06] [&_svg]:size-64">{activeRole.icon}</div>
          <motion.div key={role} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease }} className="relative">
            <p className="font-display text-2xl leading-snug font-medium tracking-tight sm:text-[28px]">{t(`landing.r_${role}`)}</p>
            <p className="mt-8 mb-3 text-[11px] font-semibold tracking-[0.16em] text-muted-foreground uppercase">{t("landing.roles_pages")}</p>
            <div className="flex flex-wrap gap-2">
              {activeRole.pages.map((k, i) => (
                <motion.span key={k} initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.05 * i }}
                  className="rounded-full border border-border bg-background px-3 py-1.5 text-[13px] font-medium text-foreground/80">{t(k)}</motion.span>
              ))}
            </div>
          </motion.div>
        </div>
      </Reveal>
    </section>
  );
}
