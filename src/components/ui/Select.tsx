// src/components/ui/Select.tsx — design system v3 Select primitive
//
// A native select, restyled: the browser keeps its keyboard and mobile
// behaviour, the system draws the box and the chevron.
"use client";

import * as React from "react";
import { AlertCircle, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  optionalTag?: string;
  helperText?: string;
  errorText?: string | null;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ id, label, optionalTag, helperText, errorText, className, children, ...props }, ref) => {
    const autoId = React.useId();
    const fieldId = id ?? autoId;
    const invalid = Boolean(errorText);
    const messageId = invalid ? `${fieldId}-error` : helperText ? `${fieldId}-helper` : undefined;

    return (
      <div className={cn("cd-field", invalid && "cd-field--invalid")}>
        {label && (
          <div className="cd-field__label-row">
            <label htmlFor={fieldId} className="cd-field__label">
              {label}
            </label>
            {optionalTag && <span className="cd-field__optional">{optionalTag}</span>}
          </div>
        )}
        <div className="cd-field__control">
          <select
            ref={ref}
            id={fieldId}
            aria-invalid={invalid || undefined}
            aria-describedby={messageId}
            className={cn("cd-field__input cd-field__select", className)}
            {...props}
          >
            {children}
          </select>
          <span aria-hidden="true" className="cd-field__chevron">
            <ChevronDown size={18} />
          </span>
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
        ) : helperText ? (
          <p id={`${fieldId}-helper`} className="cd-field__message">
            {helperText}
          </p>
        ) : null}
      </div>
    );
  },
);
Select.displayName = "Select";
