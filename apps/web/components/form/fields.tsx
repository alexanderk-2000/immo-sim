'use client';

import { useEffect, useId, useState, type ReactNode } from 'react';
import { getIn, pathKey, type Path } from '@/lib/paths';
import { useForm } from './form-context';

const inputClass =
  'w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm tabular-nums shadow-sm focus:border-sky-600 focus:outline-2 focus:outline-sky-600 aria-[invalid=true]:border-red-500';

export function Help({ text }: { text: string }) {
  const id = useId();
  return (
    <span className="group relative inline-block">
      <button
        type="button"
        aria-label="Hilfe"
        aria-describedby={id}
        className="ml-1 inline-flex h-4 w-4 items-center justify-center rounded-full bg-slate-200 text-[10px] font-bold text-slate-700 hover:bg-slate-300 focus-visible:outline-2 focus-visible:outline-sky-600"
      >
        ?
      </button>
      <span
        id={id}
        role="tooltip"
        className="invisible absolute top-5 left-0 z-20 w-64 rounded-md bg-slate-900 p-2 text-xs font-normal text-white shadow-lg group-focus-within:visible group-hover:visible"
      >
        {text}
      </span>
    </span>
  );
}

interface FrameProps {
  label: string;
  unit?: string;
  help?: string;
  hint?: ReactNode;
  errors?: string[];
  htmlFor: string;
  errorId: string;
  children: ReactNode;
}

function Frame({ label, unit, help, hint, errors, htmlFor, errorId, children }: FrameProps) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={htmlFor} className="text-sm font-medium text-slate-800">
        {label}
        {unit ? <span className="ml-1 font-normal text-slate-500">({unit})</span> : null}
        {help ? <Help text={help} /> : null}
      </label>
      {children}
      {hint ? <p className="text-xs text-slate-500">{hint}</p> : null}
      {errors && errors.length > 0 ? (
        <p id={errorId} role="alert" className="text-xs text-red-700">
          {errors.join(' · ')}
        </p>
      ) : null}
    </div>
  );
}

function useFieldIssues(path: Path): string[] | undefined {
  const { issues } = useForm();
  return issues.get(pathKey(path));
}

const fmtInput = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 6, useGrouping: false });

export function parseDe(text: string): number | null {
  const t = text.trim().replace(/\s/g, '').replace(/\./g, '').replace(',', '.');
  if (t === '' || t === '-') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

interface CommonProps {
  path: Path;
  label: string;
  unit?: string;
  help?: string;
  hint?: ReactNode;
}

interface NumFieldProps extends CommonProps {
  /** Display factor: 100 for rates stored as decimals and shown in percent. */
  scale?: number;
  optional?: boolean;
  placeholder?: string;
}

export function NumField({
  path,
  label,
  unit,
  help,
  hint,
  scale = 1,
  optional,
  placeholder,
}: NumFieldProps) {
  const { scenario, set } = useForm();
  const id = useId();
  const errors = useFieldIssues(path);
  const stored = getIn(scenario, path);
  const external = typeof stored === 'number' ? Number((stored * scale).toPrecision(12)) : null;
  const [text, setText] = useState(external === null ? '' : fmtInput.format(external));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (focused) return;
    setText(external === null ? '' : fmtInput.format(external));
  }, [external, focused]);

  return (
    <Frame
      label={label}
      unit={unit}
      help={help}
      hint={hint}
      errors={errors}
      htmlFor={id}
      errorId={`${id}-err`}
    >
      <input
        id={id}
        type="text"
        inputMode="decimal"
        value={text}
        placeholder={placeholder}
        aria-invalid={errors ? true : undefined}
        aria-describedby={errors ? `${id}-err` : undefined}
        className={inputClass}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(e) => {
          setText(e.target.value);
          const n = parseDe(e.target.value);
          if (n === null) {
            if (optional && e.target.value.trim() === '') set(path, undefined);
            return;
          }
          set(path, Number((n / scale).toPrecision(12)));
        }}
      />
    </Frame>
  );
}

export function TextField({ path, label, unit, help, hint }: CommonProps) {
  const { scenario, set } = useForm();
  const id = useId();
  const errors = useFieldIssues(path);
  const v = getIn(scenario, path);
  return (
    <Frame
      label={label}
      unit={unit}
      help={help}
      hint={hint}
      errors={errors}
      htmlFor={id}
      errorId={`${id}-err`}
    >
      <input
        id={id}
        type="text"
        value={typeof v === 'string' ? v : ''}
        aria-invalid={errors ? true : undefined}
        aria-describedby={errors ? `${id}-err` : undefined}
        className={inputClass}
        onChange={(e) => set(path, e.target.value)}
      />
    </Frame>
  );
}

export function DateField({ optional, ...p }: CommonProps & { optional?: boolean }) {
  const { scenario, set } = useForm();
  const id = useId();
  const errors = useFieldIssues(p.path);
  const v = getIn(scenario, p.path);
  return (
    <Frame {...p} errors={errors} htmlFor={id} errorId={`${id}-err`}>
      <input
        id={id}
        type="date"
        value={typeof v === 'string' ? v : ''}
        aria-invalid={errors ? true : undefined}
        aria-describedby={errors ? `${id}-err` : undefined}
        className={inputClass}
        onChange={(e) =>
          set(p.path, e.target.value === '' && optional ? undefined : e.target.value)
        }
      />
    </Frame>
  );
}

export function SelectField<T extends string | number>({
  options,
  parse,
  value: valueOverride,
  onChange,
  ...p
}: CommonProps & {
  options: ReadonlyArray<{ value: T; label: string }>;
  /** Convert option string back to value (default: identity). */
  parse?: (raw: string) => T;
  /** Override the displayed value (for derived selections). */
  value?: T;
  onChange?: (v: T) => void;
}) {
  const { scenario, set } = useForm();
  const id = useId();
  const errors = useFieldIssues(p.path);
  const v = valueOverride ?? (getIn(scenario, p.path) as T | undefined);
  return (
    <Frame {...p} errors={errors} htmlFor={id} errorId={`${id}-err`}>
      <select
        id={id}
        value={v === undefined ? '' : String(v)}
        aria-invalid={errors ? true : undefined}
        aria-describedby={errors ? `${id}-err` : undefined}
        className={inputClass}
        onChange={(e) => {
          const next = parse ? parse(e.target.value) : (e.target.value as T);
          if (onChange) onChange(next);
          else set(p.path, next);
        }}
      >
        {options.map((o) => (
          <option key={String(o.value)} value={String(o.value)}>
            {o.label}
          </option>
        ))}
      </select>
    </Frame>
  );
}

export function CheckField({
  path,
  label,
  help,
  hint,
  onChange,
}: CommonProps & { onChange?: (checked: boolean) => void }) {
  const { scenario, set } = useForm();
  const id = useId();
  const errors = useFieldIssues(path);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <input
          id={id}
          type="checkbox"
          checked={getIn(scenario, path) === true}
          className="h-4 w-4 rounded border-slate-300 accent-sky-700"
          onChange={(e) => (onChange ? onChange(e.target.checked) : set(path, e.target.checked))}
        />
        <label htmlFor={id} className="text-sm font-medium text-slate-800">
          {label}
          {help ? <Help text={help} /> : null}
        </label>
      </div>
      {hint ? <p className="text-xs text-slate-500">{hint}</p> : null}
      {errors ? (
        <p role="alert" className="text-xs text-red-700">
          {errors.join(' · ')}
        </p>
      ) : null}
    </div>
  );
}

export function Grid({ children, cols = 3 }: { children: ReactNode; cols?: 2 | 3 | 4 }) {
  const c = {
    2: 'sm:grid-cols-2',
    3: 'sm:grid-cols-2 lg:grid-cols-3',
    4: 'sm:grid-cols-2 lg:grid-cols-4',
  }[cols];
  return <div className={`grid grid-cols-1 gap-4 ${c}`}>{children}</div>;
}

export function Section({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-h`}
      className="scroll-mt-6 rounded-lg border border-slate-200 bg-white p-6"
    >
      <h2 id={`${id}-h`} className="text-lg font-semibold">
        {title}
      </h2>
      {description ? <p className="mt-1 text-sm text-slate-600">{description}</p> : null}
      <div className="mt-4 space-y-5">{children}</div>
    </section>
  );
}

export function SmallButton({
  children,
  onClick,
  danger,
  disabled,
  type = 'button',
}: {
  children: ReactNode;
  onClick?: () => void;
  danger?: boolean;
  disabled?: boolean;
  type?: 'button' | 'submit';
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`rounded-md border px-3 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 disabled:cursor-not-allowed disabled:opacity-50 ${
        danger
          ? 'border-red-300 text-red-700 hover:bg-red-50'
          : 'border-slate-300 text-slate-800 hover:bg-slate-100'
      }`}
    >
      {children}
    </button>
  );
}
