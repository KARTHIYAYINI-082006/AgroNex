import * as React from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Link, Navigate, useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { motion } from "framer-motion";
import { ArrowLeft, ArrowRight, CheckCircle2, Crown, Eye, EyeOff, Headset, ShieldCheck, Tractor, Users, Wrench } from "lucide-react";
import { toast } from "sonner";
import { api, ApiError, errorText } from "@/lib/api";
import { googleEnabled, homeFor, useAuth, type Role, type User } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { Logo } from "@/components/Logo";
import { LanguageSwitch } from "@/components/LanguageSwitch";

type Mode = "signin" | "signup";
type GoogleId = { idToken: string; name: string; email: string };

/** A Google identity with no TerraIQ account yet, carried from sign-in over to sign-up. */
let pendingGoogle: GoogleId | null = null;

async function googlePopup(): Promise<GoogleId | null> {
  try {
    const { googleSignIn } = await import("@/lib/firebase");
    return await googleSignIn();
  } catch (e) {
    const code = (e as { code?: string }).code ?? "";
    if (!code.includes("popup-closed") && !code.includes("cancelled-popup")) toast.error(errorText(e));
    return null;
  }
}

/** Combined sign-in / create-account screen, served at /login and /signup. */
export default function AuthPage({ mode = "signin" }: { mode?: Mode }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  if (user) return <Navigate to={homeFor(user.role)} />;

  return (
    <div className="grid min-h-full lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      <BrandPanel />
      <div className="relative flex min-h-full flex-col px-4 sm:px-8">
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-furrows lg:hidden" />
        <header className="relative mx-auto flex h-16 w-full max-w-[440px] items-center justify-between lg:max-w-none">
          <Link to="/" className="lg:invisible"><Logo /></Link>
          <LanguageSwitch />
        </header>
        <main className="relative m-auto w-full max-w-[420px] py-8 sm:py-12">
          <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
            className="relative rounded-[28px] border border-border bg-card p-6 shadow-lift sm:p-8">
            {mode === "signin" ? <SignInForm /> : <SignUpForm />}
          </motion.div>
          <p className="mt-5 text-center text-[13.5px] text-muted-foreground">
            {t(mode === "signin" ? "auth.no_account" : "auth.have_account")}{" "}
            <Link to={mode === "signin" ? "/signup" : "/login"} className="font-semibold text-primary underline-offset-4 hover:underline">
              {t(mode === "signin" ? "auth.tab_signup" : "auth.tab_signin")}
            </Link>
          </p>
          <p className="mt-6 flex items-center justify-center gap-1.5 text-center text-[11.5px] text-muted-foreground">
            <ShieldCheck className="size-3.5 shrink-0 text-success" /> {t("auth.secure_note")}
          </p>
        </main>
      </div>
    </div>
  );
}

/** Desktop-only brand panel: dawn over the fields, with what each role gets. */
function BrandPanel() {
  const { t } = useTranslation();
  const roles = [
    { r: "owner", icon: <Crown /> }, { r: "staff", icon: <Headset /> },
    { r: "operator", icon: <Tractor /> }, { r: "mechanic", icon: <Wrench /> },
  ];
  return (
    <aside className="relative hidden overflow-hidden bg-dawn p-10 text-white lg:flex lg:flex-col xl:p-14">
      <div aria-hidden className="absolute inset-0 bg-furrows-light" />
      <div aria-hidden className="absolute top-[12%] right-[14%] size-32 rounded-full bg-gradient-to-br from-[#ffe3a1] to-sun shadow-[0_0_100px_40px_rgb(239_180_63/0.4)]" />
      <svg aria-hidden viewBox="0 0 800 200" preserveAspectRatio="none" className="absolute inset-x-0 bottom-0 h-48 w-full">
        <path d="M0 110 C 150 60, 320 60, 440 100 S 680 150, 800 90 V200 H0Z" fill="#2f8a55" fillOpacity=".5" />
        <path d="M0 150 C 200 110, 380 120, 540 148 S 720 170, 800 140 V200 H0Z" fill="#1f6b46" fillOpacity=".85" />
        <g stroke="#0f3322" strokeOpacity=".35" strokeWidth="2" fill="none"><path d="M0 165 C 220 140, 420 150, 800 158" /><path d="M0 182 C 240 162, 440 170, 800 176" /></g>
      </svg>
      <Link to="/" className="relative"><Logo tone="light" sub={t("app.business")} /></Link>
      <div className="relative mt-auto mb-40 max-w-md">
        <h2 className="font-display text-4xl leading-[1.08] font-semibold tracking-tight xl:text-5xl">
          {t("landing.title_a")} <span className="text-gradient-sun italic">{t("landing.title_b")}</span>
        </h2>
        <ul className="mt-8 grid grid-cols-2 gap-2.5">
          {roles.map(({ r, icon }, i) => (
            <motion.li key={r} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 + i * 0.08 }}
              className="flex items-center gap-2.5 rounded-2xl bg-white/[0.08] p-3 ring-1 ring-white/10 backdrop-blur [&_svg]:size-4">
              <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-sun text-ink">{icon}</span>
              <span className="text-[13px] font-semibold">{t(`roles.${r}`)}</span>
            </motion.li>
          ))}
        </ul>
      </div>
    </aside>
  );
}

function Heading({ title, sub }: { title: string; sub: string }) {
  return (
    <div className="mb-6">
      <h1 className="font-display text-[28px] leading-tight font-semibold tracking-tight">{title}</h1>
      <p className="mt-1.5 text-[13.5px] text-muted-foreground">{sub}</p>
    </div>
  );
}

function GoogleButton({ onClick, busy }: { onClick: () => void; busy: boolean }) {
  const { t } = useTranslation();
  if (!googleEnabled) return null;
  return (
    <>
      <Button type="button" variant="outline" size="lg" className="w-full" loading={busy} onClick={onClick}>
        {!busy && (
          <svg viewBox="0 0 24 24" aria-hidden>
            <path fill="#4285F4" d="M22.6 12.2c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.6c2.1-1.9 3.3-4.8 3.3-8Z" />
            <path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.7c-1 .7-2.2 1-3.7 1-2.9 0-5.3-1.9-6.2-4.5H2.1v2.8A11 11 0 0 0 12 23Z" />
            <path fill="#FBBC05" d="M5.8 14.1a6.6 6.6 0 0 1 0-4.2V7.1H2.1a11 11 0 0 0 0 9.8l3.7-2.8Z" />
            <path fill="#EA4335" d="M12 5.4c1.6 0 3 .6 4.2 1.6l3.1-3.1A11 11 0 0 0 2.1 7.1l3.7 2.8C6.7 7.3 9.1 5.4 12 5.4Z" />
          </svg>
        )}
        {t("auth.google_button")}
      </Button>
      <div className="my-5 flex items-center gap-3 text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
        <span className="h-px flex-1 bg-border" />{t("auth.or")}<span className="h-px flex-1 bg-border" />
      </div>
    </>
  );
}

/** Input with a show/hide toggle for passwords. */
const PasswordInput = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>((p, ref) => {
  const { t } = useTranslation();
  const [show, setShow] = React.useState(false);
  return (
    <div className="relative">
      <Input ref={ref} type={show ? "text" : "password"} className="h-11 pr-11" {...p} />
      <button type="button" onClick={() => setShow((s) => !s)} aria-label={t(show ? "auth.hide_password" : "auth.show_password")}
        className="absolute right-1.5 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer">
        {show ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
      </button>
    </div>
  );
});
PasswordInput.displayName = "PasswordInput";

type RoleOption = { value: Role; icon: React.ReactNode };

/** Big tappable role cards (radio group), shared by sign-in and sign-up. */
function RolePicker({ legend, options, value, onChange, name }: {
  legend: string; options: readonly RoleOption[]; value: Role; onChange: (r: Role) => void; name: string;
}) {
  const { t } = useTranslation();
  return (
    <fieldset>
      <legend className="mb-1 text-xs font-medium text-muted-foreground">{legend}</legend>
      <div className={cn("grid gap-1.5", options.length === 4 ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3")}>
        {options.map((r) => (
          <label key={r.value}
            className={cn("flex cursor-pointer flex-col items-center gap-1.5 rounded-2xl border py-3 text-xs font-semibold transition-all duration-200 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary/40 [&_svg]:size-5",
              value === r.value ? "border-primary/50 bg-primary-soft text-primary shadow-[0_0_0_3px_rgb(31_107_70/0.08)]" : "border-border text-muted-foreground hover:border-primary/25 hover:text-foreground")}>
            <input type="radio" name={name} value={r.value} checked={value === r.value} onChange={() => onChange(r.value)} className="sr-only" />
            {r.icon}{t(`roles.${r.value}`)}
          </label>
        ))}
      </div>
      <p className="mt-1 text-[11px] text-muted-foreground">{t(`auth.role_${value}_hint`)}</p>
    </fieldset>
  );
}

/** Staff, operator and mechanic first (the people who sign in every day), then the owner. */
const SIGNIN_ROLES = [
  { value: "staff", icon: <Users /> },
  { value: "operator", icon: <Tractor /> },
  { value: "mechanic", icon: <Wrench /> },
  { value: "owner", icon: <Crown /> },
] as const satisfies readonly RoleOption[];

const LAST_ROLE_KEY = "terraiq.lastRole";
const lastRole = (): Role => {
  const r = localStorage.getItem(LAST_ROLE_KEY);
  return SIGNIN_ROLES.some((o) => o.value === r) ? (r as Role) : "staff";
};

const signInSchema = z.object({ login: z.string().trim().min(3), password: z.string().min(1) });

function SignInForm() {
  const { t } = useTranslation();
  const { login, loginWithGoogle } = useAuth();
  const nav = useNavigate();
  const [busy, setBusy] = React.useState(false);
  const [role, setRole] = React.useState<Role>(lastRole);
  const form = useForm<z.infer<typeof signInSchema>>({ resolver: zodResolver(signInSchema), defaultValues: { login: "", password: "" } });
  const err = form.formState.errors;

  const enter = (u: User) => {
    localStorage.setItem(LAST_ROLE_KEY, u.role);
    toast.success(t("auth.welcome", { name: u.name }));
    void nav({ to: homeFor(u.role) });
  };
  const onSubmit = form.handleSubmit(async (v) => {
    try { enter(await login(v.login, v.password, role)); } catch (e) { toast.error(errorText(e)); }
  });
  const onGoogle = async () => {
    setBusy(true);
    const g = await googlePopup();
    try {
      if (g) enter(await loginWithGoogle(g.idToken, role));
    } catch (e) {
      if (g && e instanceof ApiError && e.code === "google_no_account") {
        pendingGoogle = g;
        toast.info(errorText(e));
        void nav({ to: "/signup" });
      } else toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Heading title={t("auth.title")} sub={t("auth.subtitle")} />
      <div className="mb-5">
        <RolePicker legend={t("auth.role_signin")} options={SIGNIN_ROLES} value={role} onChange={setRole} name="signin-role" />
      </div>
      <GoogleButton onClick={() => void onGoogle()} busy={busy} />
      <form onSubmit={onSubmit} className="flex flex-col gap-3.5">
        <Field label={t("auth.login_id")} error={err.login && t("validation.required")}>
          <Input className="h-11" autoComplete="username" inputMode="email" placeholder={t("auth.login_placeholder")} {...form.register("login")} />
        </Field>
        <Field label={t("auth.password")} error={err.password && t("validation.required")}>
          <PasswordInput autoComplete="current-password" {...form.register("password")} />
        </Field>
        <Button type="submit" size="lg" className="group mt-1 w-full" loading={form.formState.isSubmitting}>
          {t("auth.sign_in")} <ArrowRight className="transition-transform group-hover:translate-x-0.5" />
        </Button>
      </form>
    </>
  );
}

const ROLES = [
  { value: "staff", icon: <Users /> },
  { value: "operator", icon: <Tractor /> },
  { value: "mechanic", icon: <Wrench /> },
] as const satisfies readonly RoleOption[];
type SignUpRole = (typeof ROLES)[number]["value"];

/** Password is required unless the account is being created with Google. */
const signUpSchema = z.object({
  name: z.string().trim().min(2),
  phone: z.string().trim().regex(/^(\+?91)?[6-9]\d{9}$/),
  email: z.union([z.literal(""), z.string().trim().email()]),
  role: z.enum(["staff", "operator", "mechanic"]),
  google: z.boolean(),
  password: z.string(),
  confirm: z.string(),
})
  .refine((v) => v.google || v.password.length >= 8, { path: ["password"] })
  .refine((v) => v.google || v.password === v.confirm, { path: ["confirm"] });

function SignUpForm() {
  const { t, i18n } = useTranslation();
  const [google, setGoogle] = React.useState<GoogleId | null>(() => { const g = pendingGoogle; pendingGoogle = null; return g; });
  const [busy, setBusy] = React.useState(false);
  const [done, setDone] = React.useState(false);
  const form = useForm<z.infer<typeof signUpSchema>>({
    resolver: zodResolver(signUpSchema),
    defaultValues: { name: google?.name ?? "", phone: "", email: google?.email ?? "", role: "operator", google: !!google, password: "", confirm: "" },
  });
  const err = form.formState.errors;
  const role = form.watch("role");

  const onGoogle = async () => {
    setBusy(true);
    const g = await googlePopup();
    setBusy(false);
    if (!g) return;
    setGoogle(g);
    form.setValue("name", form.getValues("name") || g.name);
    form.setValue("email", g.email);
    form.setValue("google", true);
  };
  const onSubmit = form.handleSubmit(async ({ confirm: _c, google: _g, email, password, ...v }) => {
    try {
      await api("/auth/signup", {
        body: {
          ...v, email: email || null, preferred_language: i18n.language === "hi" ? "hi" : "en",
          ...(google ? { google_token: google.idToken } : { password }),
        },
      });
      setDone(true);
    } catch (e) {
      toast.error(errorText(e));
    }
  });

  if (done) {
    return (
      <div className="flex flex-col items-center py-4 text-center">
        <motion.div initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", bounce: 0.5 }}
          className="grid size-14 place-items-center rounded-2xl bg-success-soft text-success ring-1 ring-success/30">
          <CheckCircle2 className="size-7" />
        </motion.div>
        <h1 className="mt-5 font-display text-2xl font-semibold">{t("auth.signup_done_title")}</h1>
        <p className="mt-1.5 text-[13px] text-muted-foreground">{t("auth.signup_done_body")}</p>
        <Button asChild variant="outline" className="mt-5"><Link to="/login"><ArrowLeft /> {t("auth.back_to_signin")}</Link></Button>
      </div>
    );
  }

  return (
    <>
      <Heading title={t("auth.signup_title")} sub={t("auth.signup_subtitle")} />
      {google ? (
        <p className="mb-4 rounded-xl border border-success/30 bg-success-soft px-3 py-2 text-xs text-success">{t("auth.google_prefilled", { email: google.email })}</p>
      ) : (
        <GoogleButton onClick={() => void onGoogle()} busy={busy} />
      )}
      <form onSubmit={onSubmit} className="flex flex-col gap-3.5">
        <RolePicker legend={t("auth.role_pick")} options={ROLES} value={role} name="signup-role"
          onChange={(r) => form.setValue("role", r as SignUpRole)} />
        <Field label={t("auth.full_name")} error={err.name && t("validation.required")}>
          <Input className="h-11" autoComplete="name" {...form.register("name")} />
        </Field>
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <Field label={t("common.phone")} error={err.phone && t("validation.invalid_phone")}>
            <Input className="h-11" type="tel" inputMode="tel" autoComplete="tel" placeholder={t("auth.phone_placeholder")} {...form.register("phone")} />
          </Field>
          <Field label={`${t("common.email")} (${t("common.optional")})`} error={err.email && t("validation.invalid_email")}>
            <Input className="h-11" type="email" autoComplete="email" readOnly={!!google} {...form.register("email")} />
          </Field>
        </div>
        {!google && (
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <Field label={t("auth.password")} error={err.password && t("auth.password_hint")}>
              <PasswordInput autoComplete="new-password" placeholder={t("auth.password_hint")} {...form.register("password")} />
            </Field>
            <Field label={t("auth.confirm_password")} error={err.confirm && t("auth.password_mismatch")}>
              <PasswordInput autoComplete="new-password" {...form.register("confirm")} />
            </Field>
          </div>
        )}
        <Button type="submit" size="lg" className="group mt-1 w-full" loading={form.formState.isSubmitting}>
          {t("auth.create_account")} <ArrowRight className="transition-transform group-hover:translate-x-0.5" />
        </Button>
      </form>
    </>
  );
}
