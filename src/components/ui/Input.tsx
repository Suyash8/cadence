// src/components/ui/Input.tsx — Cadence 2.0 C02 Text, Email & Password Input
"use client";

import * as React from "react";
import { AlertCircle, Eye, EyeOff } from "lucide-react";
import { cn } from "@/lib/utils";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  optionalTag?: string;
  helperText?: string;
  errorText?: string | null;
  leadingIcon?: React.ReactNode;
  trailingSlot?: React.ReactNode;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  (
    {
      id,
      type = "text",
      label,
      optionalTag,
      helperText,
      errorText,
      leadingIcon,
      trailingSlot,
      className,
      ...props
    },
    ref,
  ) => {
    const autoId = React.useId();
    const inputId = id ?? autoId;
    const isPassword = type === "password";
    const [showPassword, setShowPassword] = React.useState(false);
    const resolvedType = isPassword ? (showPassword ? "text" : "password") : type;
    const describedBy = errorText
      ? `${inputId}-error`
      : helperText
        ? `${inputId}-helper`
        : undefined;

    return (
      <div className="w-full">
        {label && (
          <div className="mb-1 flex items-center justify-between gap-2">
            <label
              htmlFor={inputId}
              className="block text-[12px] font-medium leading-[16px] text-[var(--text-muted)]"
            >
              {label}
            </label>
            {optionalTag && (
              <span className="font-mono-tabular text-[10.5px] text-[var(--text-muted)]">
                {optionalTag}
              </span>
            )}
          </div>
        )}
        <div className="relative flex items-center">
          {leadingIcon && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute left-2.5 flex items-center text-[var(--text-muted)]"
            >
              {leadingIcon}
            </span>
          )}
          <input
            ref={ref}
            id={inputId}
            type={resolvedType}
            aria-invalid={errorText ? true : undefined}
            aria-describedby={describedBy}
            className={cn(
              "h-9 max-md:h-[44px] w-full rounded-[3px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 text-[13.5px] max-md:text-[16px] text-[var(--text-ink)] placeholder:text-[var(--text-muted)]",
              "transition-[border-color,background-color] duration-120 ease-[var(--ease-out)]",
              "hover:border-[var(--text-muted)] focus:outline-none focus:border-[var(--text-ink)] focus:bg-[var(--bg-canvas)]",
              "disabled:bg-[var(--bg-subtle)] disabled:text-[var(--text-disabled)] disabled:cursor-not-allowed",
              errorText && "border-[var(--brand-fill)]",
              leadingIcon ? "pl-8" : "",
              isPassword || trailingSlot ? "pr-9" : "",
              className,
            )}
            {...props}
          />
          {isPassword && (
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-pressed={showPassword}
              className="absolute right-1.5 flex h-7 w-7 items-center justify-center rounded-[2px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-ink)] bg-transparent border-0 cursor-pointer"
            >
              {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          )}
          {!isPassword && trailingSlot && (
            <div className="absolute right-2 flex items-center">{trailingSlot}</div>
          )}
        </div>
        {errorText ? (
          <p
            id={`${inputId}-error`}
            role="alert"
            className="mt-1.5 flex min-h-4 items-center gap-1.5 border-l-2 border-[var(--brand-fill)] pl-2 text-[11.5px] text-[var(--brand-text)] m-0"
          >
            <AlertCircle size={12} className="shrink-0" aria-hidden="true" />
            <span>{errorText}</span>
          </p>
        ) : helperText ? (
          <p
            id={`${inputId}-helper`}
            className="mt-1 min-h-4 text-[11.5px] text-[var(--text-muted)] m-0"
          >
            {helperText}
          </p>
        ) : null}
      </div>
    );
  },
);
Input.displayName = "Input";
