// src/components/ui/Input.tsx — design system v3 Input primitive
//
// 12px radius, 44px tall, focus ring at 2px offset, error and success drawn
// as a border plus a message, never as colour alone.
"use client";

import * as React from "react";
import { AlertCircle, Check, Eye, EyeOff } from "lucide-react";
import { cn } from "@/lib/utils";
import { IconButton } from "./IconButton";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  optionalTag?: string;
  helperText?: string;
  errorText?: string | null;
  successText?: string | null;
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
      successText,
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
    const invalid = Boolean(errorText);
    const valid = !invalid && Boolean(successText);
    const messageId = invalid ? `${inputId}-error` : helperText ? `${inputId}-helper` : undefined;

    return (
      <div className={cn("cd-field", invalid && "cd-field--invalid", valid && "cd-field--valid")}>
        {label && (
          <div className="cd-field__label-row">
            <label htmlFor={inputId} className="cd-field__label">
              {label}
            </label>
            {optionalTag && <span className="cd-field__optional">{optionalTag}</span>}
          </div>
        )}
        <div
          className={cn(
            "cd-field__control",
            leadingIcon ? "cd-field--with-leading" : undefined,
            isPassword || trailingSlot ? "cd-field--with-trailing" : undefined,
          )}
        >
          {leadingIcon && (
            <span aria-hidden="true" className="cd-field__leading">
              {leadingIcon}
            </span>
          )}
          <input
            ref={ref}
            id={inputId}
            type={resolvedType}
            aria-invalid={invalid || undefined}
            aria-describedby={messageId}
            className={cn("cd-field__input", className)}
            {...props}
          />
          {isPassword && (
            <div className="cd-field__trailing">
              <IconButton
                label={showPassword ? "Hide password" : "Show password"}
                size="sm"
                variant="ghost"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-pressed={showPassword}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </IconButton>
            </div>
          )}
          {!isPassword && trailingSlot && <div className="cd-field__trailing">{trailingSlot}</div>}
        </div>
        {invalid ? (
          <p
            id={`${inputId}-error`}
            role="alert"
            className="cd-field__message cd-field__message--error"
          >
            <AlertCircle size={14} aria-hidden="true" />
            <span>{errorText}</span>
          </p>
        ) : successText ? (
          <p className="cd-field__message cd-field__message--success">
            <Check size={14} aria-hidden="true" />
            <span>{successText}</span>
          </p>
        ) : helperText ? (
          <p id={`${inputId}-helper`} className="cd-field__message">
            {helperText}
          </p>
        ) : null}
      </div>
    );
  },
);
Input.displayName = "Input";
