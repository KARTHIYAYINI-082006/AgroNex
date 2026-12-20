import * as React from "react";
import * as LabelPrimitive from "@radix-ui/react-label";
import { cn } from "@/lib/utils";

const fieldBase =
  "w-full rounded-[10px] border border-input bg-card px-3 text-sm text-foreground shadow-[inset_0_1px_2px_rgb(22_32_26/0.04)] transition-[border-color,box-shadow,background-color] duration-150 placeholder:text-muted-foreground/70 hover:border-muted-foreground/45 focus:outline-none focus:border-primary/70 focus:ring-4 focus:ring-primary/12 disabled:opacity-50 disabled:cursor-not-allowed read-only:bg-muted/50";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => <input ref={ref} className={cn(fieldBase, "h-10", className)} {...props} />,
);
Input.displayName = "Input";

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => <textarea ref={ref} className={cn(fieldBase, "min-h-20 py-2 leading-relaxed", className)} {...props} />,
);
Textarea.displayName = "Textarea";

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, children, ...props }, ref) => (
    <select ref={ref} className={cn(fieldBase, "h-10 pr-9 cursor-pointer", className)} {...props}>
      {children}
    </select>
  ),
);
Select.displayName = "Select";

export const Label = React.forwardRef<
  React.ElementRef<typeof LabelPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof LabelPrimitive.Root>
>(({ className, ...props }, ref) => (
  <LabelPrimitive.Root ref={ref} className={cn("text-xs font-medium text-foreground/75", className)} {...props} />
));
Label.displayName = "Label";

export function Field({ label, error, hint, children, className }: {
  label?: React.ReactNode; error?: string; hint?: React.ReactNode; children: React.ReactNode; className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className, error && "[&_input]:border-destructive/60 [&_select]:border-destructive/60 [&_textarea]:border-destructive/60")}>
      {label && <Label>{label}</Label>}
      {children}
      {hint && !error && <p className="text-[11.5px] text-muted-foreground">{hint}</p>}
      {error && <p role="alert" className="animate-fade-in text-[11.5px] font-medium text-destructive">{error}</p>}
    </div>
  );
}

export function Checkbox({ label, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { label: React.ReactNode }) {
  return (
    <label className="inline-flex min-h-8 items-center gap-2.5 text-[13px] cursor-pointer select-none">
      <input type="checkbox" className="size-[18px] rounded-md accent-[var(--color-primary)] cursor-pointer" {...props} />
      {label}
    </label>
  );
}
