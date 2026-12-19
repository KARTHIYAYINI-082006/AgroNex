import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Navigate, useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { motion } from "framer-motion";
import { Sprout, Tractor, Wheat } from "lucide-react";
import { toast } from "sonner";
import { errorText } from "@/lib/api";
import { homeFor, useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { LanguageSwitch } from "@/components/LanguageSwitch";

const schema = z.object({ login: z.string().min(3), password: z.string().min(1) });
type F = z.infer<typeof schema>;

export default function Login() {
  const { t } = useTranslation();
  const { user, login } = useAuth();
  const nav = useNavigate();
  const form = useForm<F>({ resolver: zodResolver(schema), defaultValues: { login: "", password: "" } });

  if (user) return <Navigate to={homeFor(user.role)} />;

  const onSubmit = form.handleSubmit(async (v) => {
    try {
      const u = await login(v.login.trim(), v.password);
      toast.success(t("auth.welcome", { name: u.name }));
      void nav({ to: homeFor(u.role) });
    } catch (e) {
      toast.error(errorText(e));
    }
  });

  return (
    <div className="grid min-h-full lg:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-primary p-10 text-primary-foreground lg:flex lg:flex-col lg:justify-between">
        <div className="flex items-center gap-2 text-lg font-semibold"><Sprout className="text-accent" /> TerraIQ</div>
        <div>
          <h2 className="text-3xl font-semibold leading-snug">{t("auth.hero_title")}</h2>
          <p className="mt-3 max-w-md text-primary-foreground/80">{t("auth.hero_sub")}</p>
          <div className="mt-8 flex gap-6 text-accent">
            <Tractor className="size-10" /><Wheat className="size-10" /><Sprout className="size-10" />
          </div>
        </div>
        <p className="text-sm text-primary-foreground/60">{t("app.business")} · Indore</p>
        <div className="pointer-events-none absolute -bottom-24 -right-24 size-80 rounded-full bg-accent/15" />
      </div>
      <div className="flex flex-col p-5 sm:p-10">
        <div className="flex justify-end"><LanguageSwitch /></div>
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="m-auto w-full max-w-sm">
          <div className="mb-6 flex items-center gap-2 lg:hidden">
            <span className="grid size-10 place-items-center rounded-lg bg-primary text-accent"><Sprout /></span>
            <span className="text-lg font-semibold">TerraIQ</span>
          </div>
          <h1 className="text-2xl font-semibold">{t("auth.title")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("auth.subtitle")}</p>
          <form onSubmit={onSubmit} className="mt-6 flex flex-col gap-4">
            <Field label={t("auth.login_id")} error={form.formState.errors.login && t("validation.required")}>
              <Input autoComplete="username" inputMode="email" placeholder={t("auth.login_placeholder")} {...form.register("login")} />
            </Field>
            <Field label={t("auth.password")} error={form.formState.errors.password && t("validation.required")}>
              <Input type="password" autoComplete="current-password" {...form.register("password")} />
            </Field>
            <Button type="submit" size="lg" loading={form.formState.isSubmitting}>{t("auth.sign_in")}</Button>
          </form>
        </motion.div>
      </div>
    </div>
  );
}
