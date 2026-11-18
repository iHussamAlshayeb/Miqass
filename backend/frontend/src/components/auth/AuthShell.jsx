import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';

import { AUTH_COLORS, BODY_FONT, HEADING_FONT, inputClass, inputStyle } from './authTheme';

const C = AUTH_COLORS;

const Brand = ({ light = false }) => (
    <Link to="/" className="inline-flex items-center gap-2.5 rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4" style={{ outlineColor: light ? C.paper : C.petrol }}>
        <img src="/logo.svg?v=2" alt="" width="36" height="36" className={`h-9 w-9 ${light ? 'rounded-[10px] ring-1 ring-white/20' : ''}`} />
        <span className="text-lg font-bold" style={{ fontFamily: HEADING_FONT, color: light ? C.paper : C.ink }}>مِقَص</span>
    </Link>
);

/**
 * إطار صفحات الحساب: لوحة جانبية بترولية على الشاشات الكبيرة، والنموذج على خلفية فاتحة.
 * على الجوال تختفي اللوحة ويبقى الشعار أعلى النموذج.
 */
const AuthShell = ({ title, subtitle, aside, footer, children, wide = false }) => (
    <div dir="rtl" className="min-h-screen text-right antialiased lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(380px,40%)]" style={{ background: C.paper, color: C.ink, fontFamily: BODY_FONT }}>
        <main id="main" className="flex min-h-screen min-w-0 flex-col px-4 py-6 sm:px-8 lg:px-14">
            <div className="lg:hidden">
                <Brand />
            </div>

            <div className={`mx-auto flex w-full min-w-0 flex-1 flex-col justify-center py-10 ${wide ? 'max-w-xl' : 'max-w-sm'}`}>
                <h1 className="text-[1.65rem] font-bold leading-[1.45]" style={{ fontFamily: HEADING_FONT }}>{title}</h1>
                {subtitle && <p className="mt-2 text-[0.95rem] leading-7" style={{ color: C.muted }}>{subtitle}</p>}
                <div className="mt-8">{children}</div>
                {footer && <div className="mt-8 border-t pt-6 text-sm" style={{ borderColor: C.line, color: C.muted }}>{footer}</div>}
            </div>
        </main>

        <aside className="relative hidden overflow-hidden lg:flex lg:min-h-screen lg:flex-col lg:justify-between lg:p-12" style={{ background: C.petrol, color: C.paper }}>
            {/* خطوط شفرتي المقص الكبيرة كخلفية هادئة */}
            <svg aria-hidden="true" viewBox="0 0 512 512" className="pointer-events-none absolute -left-32 -top-20 h-[560px] w-[560px] rotate-[-18deg] opacity-[0.06]">
                <g fill={C.paper}>
                    <path d="M196 318 C214 334 236 344 262 348 L360 104 C368 86 352 80 342 94 Z" />
                    <path d="M316 318 C298 334 276 344 250 348 L152 104 C144 86 160 80 170 94 Z" />
                </g>
                <g fill="none" stroke={C.paper} strokeWidth="36">
                    <circle cx="186" cy="376" r="48" />
                    <circle cx="326" cy="376" r="48" />
                </g>
            </svg>
            <Brand light />
            <div className="relative">{aside}</div>
        </aside>
    </div>
);

export const Field = ({ label, hint, htmlFor, children }) => (
    <div>
        <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-semibold">{label}</label>
        {children}
        {hint && <p className="mt-1.5 text-xs leading-5" style={{ color: C.muted }}>{hint}</p>}
    </div>
);


export const PasswordInput = ({ id, value, onChange, autoComplete = 'current-password', minLength, placeholder = '••••••••' }) => {
    const [visible, setVisible] = useState(false);
    return (
        <div className="relative">
            <input
                id={id}
                type={visible ? 'text' : 'password'}
                required
                minLength={minLength}
                value={value}
                onChange={onChange}
                autoComplete={autoComplete}
                placeholder={placeholder}
                dir="ltr"
                className={`${inputClass} pl-12 text-left`}
                style={inputStyle}
            />
            <button
                type="button"
                onClick={() => setVisible((v) => !v)}
                className="absolute left-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md hover:bg-[#E3EDEA] focus-visible:outline focus-visible:outline-2"
                style={{ color: C.muted, outlineColor: C.petrol }}
                aria-label={visible ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                aria-pressed={visible}
            >
                {visible ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
        </div>
    );
};

export const SubmitButton = ({ loading, loadingText, children, disabled }) => (
    <button
        type="submit"
        disabled={loading || disabled}
        className="flex w-full items-center justify-center rounded-lg px-4 py-3.5 text-[0.95rem] font-semibold text-white transition-colors hover:bg-[#0B3A36] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-70"
        style={{ background: C.petrol, outlineColor: C.petrol }}
    >
        {loading ? loadingText : children}
    </button>
);

export const Notice = ({ tone = 'error', children }) => {
    const isError = tone === 'error';
    return (
        <div
            role={isError ? 'alert' : 'status'}
            className="mb-6 rounded-lg border-r-[3px] px-4 py-3 text-sm leading-6"
            style={isError
                ? { background: '#FBEFEC', borderColor: '#B4432E', color: '#7A2A1C' }
                : { background: C.petrolSoft, borderColor: C.petrol, color: C.petrolDeep }}
        >
            {children}
        </div>
    );
};

export const TextLink = ({ to, children }) => (
    <Link to={to} className="font-semibold underline-offset-4 hover:underline" style={{ color: C.petrol }}>{children}</Link>
);

export default AuthShell;
