// src/components/ui/Textarea.tsx — design system v3 Textarea primitive
//
// Same field anatomy as Input: label row, 12px radius, focus ring at 2px
// offset, error and success drawn.
"use client";

import * as React from "react";
import { AlertCircle, Check } from "lucide-react";
import { cn } from "@/lib/utils";

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  optionalTag?: string;
  helperText?: string;
  errorText?: string | null;
  successText?: string | null;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  (
    { id, label, optionalTag, helperText, errorText, successText, className, rows = 4, ...props },
    ref,
  ) => {
    const autoId = React.useId();
    const fieldId = id ?? autoId;
    const invalid = Boolean(errorText);
    const valid = !invalid && Boolean(successText);
    const messageId = invalid ? `${fieldId}-error` : helperText ? `${fieldId}-helper` : undefined;

    return (
      <div className={cn("cd-field", invalid && "cd-field--invalid", valid && "cd-field--valid")}>
        {label && (
          <div className="cd-field__label-row">
            <label htmlFor={fieldId} className="cd-field__label">
              {label}
            </label>
            {optionalTag && <span className="cd-field__optional">{optionalTag}</span>}
          </div>
        )}
        <div className="cd-field__control">
          <textarea
            ref={ref}
            id={fieldId}
            rows={rows}
            aria-invalid={invalid || undefined}
            aria-describedby={messageId}
            className={cn("cd-field__input cd-field__textarea", className)}
            {...props}
          />
        </div>
        {invalid ? (
          <p
            id={`${fieldId}-error`}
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
          <p id={`${fieldId}-helper`} className="cd-field__message">
            {helperText}
          </p>
        ) : null}
      </div>
    );
  },
);
Textarea.displayName = "Textarea";
