import React, { useRef } from 'react';
import { ImagePlus, Plus, Trash2 } from 'lucide-react';
import { Field } from '../auth/AuthShell';
import { AUTH_COLORS as C, HEADING_FONT, inputClass, inputStyle } from '../auth/authTheme';

const BRAND_SWATCHES = ['#0F4C47', '#1F3A5F', '#7A2E2E', '#3D3D3D', '#8A5A1F', '#4B3B6B'];
const SLOT_OPTIONS = [
    [15, '15 دقيقة'],
    [20, '20 دقيقة'],
    [30, '30 دقيقة'],
    [45, '45 دقيقة'],
    [60, 'ساعة'],
];
const SERVICE_SUGGESTIONS = [
    ['حلاقة شعر', 30],
    ['تحديد لحية', 15],
    ['حلاقة شعر ولحية', 45],
    ['حلاقة أطفال', 30],
    ['صبغة', 45],
    ['تنظيف بشرة', 30],
];

let keySeq = 0;
const newKey = () => { keySeq += 1; return `n${keySeq}`; };

const smallButton = 'inline-flex items-center gap-1.5 rounded-lg border bg-white px-3 py-2 text-sm font-semibold transition-colors hover:bg-[#E3EDEA] focus-visible:outline focus-visible:outline-2';

const SectionTitle = ({ children, hint }) => (
    <div className="mb-6">
        <h2 className="text-xl font-bold leading-9" style={{ fontFamily: HEADING_FONT }}>{children}</h2>
        {hint && <p className="mt-1 text-sm leading-7" style={{ color: C.muted }}>{hint}</p>}
    </div>
);

export const SalonStep = ({ value, onChange, logoPreview, onLogoFile, logoError }) => {
    const fileRef = useRef(null);
    const set = (key) => (event) => onChange({ ...value, [key]: event.target.value });
    return (
        <>
            <SectionTitle hint="هذه البيانات تظهر للعملاء في صفحة الحجز وفي رسائل التأكيد.">بيانات الصالون</SectionTitle>
            <div className="space-y-5">
                <div>
                    <span className="mb-1.5 block text-sm font-semibold">الشعار</span>
                    <div className="flex items-center gap-4">
                        <button
                            type="button"
                            onClick={() => fileRef.current?.click()}
                            className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-2xl border-2 border-dashed bg-white transition-colors hover:bg-[#E3EDEA] focus-visible:outline focus-visible:outline-2"
                            style={{ borderColor: logoPreview ? C.line : C.petrol, outlineColor: C.petrol }}
                            aria-label={logoPreview ? 'تغيير الشعار' : 'رفع الشعار'}
                        >
                            {logoPreview
                                ? <img src={logoPreview} alt="" className="h-full w-full object-contain p-1.5" />
                                : <ImagePlus size={26} style={{ color: C.petrol }} />}
                        </button>
                        <div className="text-sm leading-7" style={{ color: C.muted }}>
                            <button type="button" onClick={() => fileRef.current?.click()} className="font-semibold underline-offset-4 hover:underline" style={{ color: C.petrol }}>
                                {logoPreview ? 'تغيير الشعار' : 'ارفع شعار الصالون'}
                            </button>
                            <p>PNG أو JPG أو WebP، حتى 3 ميجابايت. يفضّل مربعاً بخلفية واضحة.</p>
                            {logoError && <p role="alert" style={{ color: '#B4432E' }}>{logoError}</p>}
                        </div>
                        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} onChange={(event) => { onLogoFile(event.target.files?.[0]); event.target.value = ''; }} />
                    </div>
                </div>

                <Field label="اسم الصالون" htmlFor="ob-salon">
                    <input id="ob-salon" value={value.salonName} onChange={set('salonName')} required maxLength={80} className={inputClass} style={inputStyle} />
                </Field>

                <div className="grid gap-5 sm:grid-cols-2">
                    <Field label="اسم المدير" htmlFor="ob-owner">
                        <input id="ob-owner" value={value.ownerName} onChange={set('ownerName')} required maxLength={60} autoComplete="name" className={inputClass} style={inputStyle} />
                    </Field>
                    <Field label="رقم التواصل للعملاء" htmlFor="ob-phone" hint="يظهر في زر الاتصال ورسائل الحجز.">
                        <input
                            id="ob-phone"
                            type="tel"
                            inputMode="numeric"
                            value={value.contactPhone}
                            onChange={(event) => onChange({ ...value, contactPhone: event.target.value.replace(/\D/g, '').slice(0, 10) })}
                            required
                            placeholder="05XXXXXXXX"
                            dir="ltr"
                            className={`${inputClass} text-left tabular-nums tracking-wider`}
                            style={inputStyle}
                        />
                    </Field>
                </div>

                <Field label="رابط الموقع على الخرائط (اختياري)" htmlFor="ob-location" hint="انسخه من زر المشاركة في خرائط Google.">
                    <input id="ob-location" type="url" inputMode="url" value={value.locationUrl} onChange={set('locationUrl')} placeholder="https://maps.app.goo.gl/…" dir="ltr" className={`${inputClass} text-left`} style={inputStyle} />
                </Field>

                <Field label="نبذة قصيرة (اختياري)" htmlFor="ob-bio">
                    <textarea id="ob-bio" rows={2} maxLength={300} value={value.bio} onChange={set('bio')} placeholder="حلاقة رجالية وأطفال في حي النرجس." className={`${inputClass} resize-none leading-7`} style={inputStyle} />
                </Field>

                <fieldset>
                    <legend className="mb-2 text-sm font-semibold">لون الصالون في صفحة الحجز</legend>
                    <div className="flex flex-wrap items-center gap-2.5">
                        {BRAND_SWATCHES.map((color) => {
                            const active = (value.primaryColor || '').toLowerCase() === color.toLowerCase();
                            return (
                                <button
                                    key={color}
                                    type="button"
                                    onClick={() => onChange({ ...value, primaryColor: color })}
                                    className="h-9 w-9 rounded-full ring-offset-2 transition-shadow focus-visible:outline focus-visible:outline-2"
                                    style={{ background: color, boxShadow: active ? `0 0 0 2px ${C.paper}, 0 0 0 4px ${color}` : 'none', outlineColor: color }}
                                    aria-label={`اللون ${color}`}
                                    aria-pressed={active}
                                />
                            );
                        })}
                        <label className="relative flex h-9 cursor-pointer items-center gap-2 rounded-full border bg-white px-3 text-xs font-semibold" style={{ borderColor: C.line, color: C.muted }}>
                            لون آخر
                            <input type="color" value={value.primaryColor || '#0F4C47'} onChange={set('primaryColor')} className="h-5 w-5 cursor-pointer rounded border-0 bg-transparent p-0" />
                        </label>
                    </div>
                </fieldset>
            </div>
        </>
    );
};

export const HoursStep = ({ value, onChange }) => {
    const set = (key) => (event) => onChange({ ...value, [key]: event.target.value });
    const hasBreak = Boolean(value.breakStart || value.breakEnd || value.showBreak);
    const overnight = value.startTime && value.endTime && value.endTime <= value.startTime;
    return (
        <>
            <SectionTitle hint="منها تُبنى الأوقات المتاحة للحجز كل يوم.">ساعات العمل</SectionTitle>
            <div className="space-y-6">
                <div className="grid grid-cols-2 gap-4">
                    <Field label="يبدأ الدوام" htmlFor="ob-start">
                        <input id="ob-start" type="time" value={value.startTime} onChange={set('startTime')} required className={`${inputClass} tabular-nums`} style={inputStyle} />
                    </Field>
                    <Field label="ينتهي الدوام" htmlFor="ob-end">
                        <input id="ob-end" type="time" value={value.endTime} onChange={set('endTime')} required className={`${inputClass} tabular-nums`} style={inputStyle} />
                    </Field>
                </div>
                {overnight && (
                    <p className="-mt-3 text-xs leading-6" style={{ color: C.muted }}>ينتهي الدوام بعد منتصف الليل، في اليوم التالي.</p>
                )}

                <fieldset>
                    <legend className="mb-2 text-sm font-semibold">مدة الموعد الواحد</legend>
                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                        {SLOT_OPTIONS.map(([minutes, label]) => {
                            const active = Number(value.slotDuration) === minutes;
                            return (
                                <button
                                    key={minutes}
                                    type="button"
                                    onClick={() => onChange({ ...value, slotDuration: minutes })}
                                    aria-pressed={active}
                                    className="rounded-lg border px-2 py-2.5 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2"
                                    style={active
                                        ? { background: C.petrol, borderColor: C.petrol, color: '#fff', outlineColor: C.petrol }
                                        : { background: '#fff', borderColor: C.line, color: C.ink, outlineColor: C.petrol }}
                                >
                                    {label}
                                </button>
                            );
                        })}
                    </div>
                </fieldset>

                <div className="rounded-xl border bg-white p-4" style={{ borderColor: C.line }}>
                    <label className="flex cursor-pointer items-center justify-between gap-3">
                        <span>
                            <span className="block text-sm font-semibold">استراحة خلال الدوام</span>
                            <span className="block text-xs leading-6" style={{ color: C.muted }}>مثل وقت الصلاة أو الغداء. لا تظهر أوقاتها للحجز.</span>
                        </span>
                        <input
                            type="checkbox"
                            checked={hasBreak}
                            onChange={(event) => onChange(event.target.checked
                                ? { ...value, showBreak: true }
                                : { ...value, showBreak: false, breakStart: '', breakEnd: '' })}
                            className="h-5 w-5 shrink-0 accent-[#0F4C47]"
                        />
                    </label>
                    {hasBreak && (
                        <div className="mt-4 grid grid-cols-2 gap-4">
                            <Field label="من" htmlFor="ob-break-start">
                                <input id="ob-break-start" type="time" value={value.breakStart} onChange={set('breakStart')} required className={`${inputClass} tabular-nums`} style={inputStyle} />
                            </Field>
                            <Field label="إلى" htmlFor="ob-break-end">
                                <input id="ob-break-end" type="time" value={value.breakEnd} onChange={set('breakEnd')} required className={`${inputClass} tabular-nums`} style={inputStyle} />
                            </Field>
                        </div>
                    )}
                </div>

                <p className="text-xs leading-6" style={{ color: C.muted }}>
                    أيام الإغلاق والإجازات وآخر تاريخ مسموح للحجز تضبطها لاحقاً من الإعدادات ← ساعات العمل والحجز.
                </p>
            </div>
        </>
    );
};

export const TeamStep = ({ barbers, onChange, maxBarbers, plan }) => {
    const update = (index, name) => onChange(barbers.map((b, i) => (i === index ? { ...b, name } : b)));
    const remove = (index) => onChange(barbers.filter((_, i) => i !== index));
    const canAdd = barbers.length < maxBarbers;
    return (
        <>
            <SectionTitle hint="يختار العميل الحلاق عند الحجز، ولكل حلاق جدول مواعيده.">الحلاقون</SectionTitle>
            <ul className="space-y-3">
                {barbers.map((barber, index) => (
                    <li key={barber._id || barber.key} className="flex items-center gap-2">
                        <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-bold" style={{ background: C.petrolSoft, color: C.petrol }}>
                            {(barber.name.trim() || '؟').charAt(0)}
                        </span>
                        <label className="sr-only" htmlFor={`ob-barber-${index}`}>اسم الحلاق {index + 1}</label>
                        <input
                            id={`ob-barber-${index}`}
                            value={barber.name}
                            onChange={(event) => update(index, event.target.value)}
                            maxLength={40}
                            placeholder="اسم الحلاق"
                            className={inputClass}
                            style={inputStyle}
                            autoFocus={!barber._id && index === barbers.length - 1 && index > 0}
                        />
                        <button
                            type="button"
                            onClick={() => remove(index)}
                            disabled={barbers.length === 1}
                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg hover:bg-[#FBEFEC] disabled:invisible"
                            style={{ color: '#B4432E' }}
                            aria-label={`حذف ${barber.name || 'الحلاق'}`}
                        >
                            <Trash2 size={18} />
                        </button>
                    </li>
                ))}
            </ul>
            {canAdd ? (
                <button type="button" onClick={() => onChange([...barbers, { key: newKey(), name: '' }])} className={`${smallButton} mt-4`} style={{ borderColor: C.line, color: C.petrol, outlineColor: C.petrol }}>
                    <Plus size={16} /> إضافة حلاق
                </button>
            ) : (
                <p className="mt-4 text-xs leading-6" style={{ color: C.muted }}>
                    {plan === 'Free' ? 'الباقة المجانية تشمل حلاقين اثنين. يمكنك الترقية لاحقاً من الإعدادات ← الاشتراك.' : 'وصلت للحد الأقصى.'}
                </p>
            )}
            <p className="mt-6 text-xs leading-6" style={{ color: C.muted }}>
                ألوان الحلاقين ورموز دخولهم وإجازاتهم تضبطها لاحقاً من الإعدادات ← الحلاقون.
            </p>
        </>
    );
};

export const ServicesStep = ({ services, onChange }) => {
    const update = (index, patch) => onChange(services.map((s, i) => (i === index ? { ...s, ...patch } : s)));
    const remove = (index) => onChange(services.filter((_, i) => i !== index));
    const existing = new Set(services.map((s) => s.name.trim()));
    const suggestions = SERVICE_SUGGESTIONS.filter(([name]) => !existing.has(name));
    const addService = (name = '', duration = 30) => {
        const blankIndex = services.findIndex((s) => !s.name.trim() && s.price === '');
        const item = { key: newKey(), name, price: '', duration };
        onChange(blankIndex >= 0 && name ? services.map((s, i) => (i === blankIndex ? item : s)) : [...services, item]);
    };
    return (
        <>
            <SectionTitle hint="تظهر في صفحة الحجز ونقطة البيع. السعر بالريال والمدة بالدقائق.">الخدمات والأسعار</SectionTitle>

            {suggestions.length > 0 && (
                <div className="mb-5">
                    <p className="mb-2 text-xs" style={{ color: C.muted }}>إضافة سريعة</p>
                    <div className="flex flex-wrap gap-2">
                        {suggestions.map(([name, duration]) => (
                            <button key={name} type="button" onClick={() => addService(name, duration)} className="rounded-full border bg-white px-3 py-1.5 text-sm transition-colors hover:bg-[#E3EDEA] focus-visible:outline focus-visible:outline-2" style={{ borderColor: C.line, outlineColor: C.petrol }}>
                                + {name}
                            </button>
                        ))}
                    </div>
                </div>
            )}

            <div className="hidden grid-cols-[minmax(0,1fr)_96px_96px_44px] gap-2 px-1 pb-1.5 text-xs font-semibold sm:grid" style={{ color: C.muted }}>
                <span>الخدمة</span><span>السعر</span><span>المدة</span><span />
            </div>
            <ul className="space-y-3">
                {services.map((service, index) => (
                    <li key={service._id || service.key} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_44px] gap-2 rounded-xl border bg-white p-3 sm:grid-cols-[minmax(0,1fr)_96px_96px_44px] sm:border-0 sm:bg-transparent sm:p-0" style={{ borderColor: C.line }}>
                        <div className="col-span-3 sm:col-span-1">
                            <label className="sr-only" htmlFor={`ob-svc-${index}`}>اسم الخدمة</label>
                            <input id={`ob-svc-${index}`} value={service.name} onChange={(event) => update(index, { name: event.target.value })} maxLength={60} placeholder="اسم الخدمة" className={inputClass} style={inputStyle} />
                        </div>
                        <div className="relative">
                            <label className="sr-only" htmlFor={`ob-price-${index}`}>السعر بالريال</label>
                            <input id={`ob-price-${index}`} type="number" inputMode="decimal" min="0" step="0.01" value={service.price} onChange={(event) => update(index, { price: event.target.value })} placeholder="0" dir="ltr" className={`${inputClass} pr-9 text-left tabular-nums`} style={inputStyle} />
                            <span aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs" style={{ color: C.muted }}>ر.س</span>
                        </div>
                        <div className="relative">
                            <label className="sr-only" htmlFor={`ob-dur-${index}`}>المدة بالدقائق</label>
                            <input id={`ob-dur-${index}`} type="number" inputMode="numeric" min="5" max="480" step="5" value={service.duration} onChange={(event) => update(index, { duration: event.target.value })} dir="ltr" className={`${inputClass} pr-9 text-left tabular-nums`} style={inputStyle} />
                            <span aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs" style={{ color: C.muted }}>د</span>
                        </div>
                        <button type="button" onClick={() => remove(index)} disabled={services.length === 1} className="flex h-full min-h-11 w-11 items-center justify-center rounded-lg hover:bg-[#FBEFEC] disabled:invisible" style={{ color: '#B4432E' }} aria-label={`حذف ${service.name || 'الخدمة'}`}>
                            <Trash2 size={18} />
                        </button>
                    </li>
                ))}
            </ul>
            <button type="button" onClick={() => addService()} className={`${smallButton} mt-4`} style={{ borderColor: C.line, color: C.petrol, outlineColor: C.petrol }}>
                <Plus size={16} /> خدمة أخرى
            </button>
            <p className="mt-6 text-xs leading-6" style={{ color: C.muted }}>
                التصنيفات والوصف وسعر خاص لكل حلاق تضبطها لاحقاً من الإدارة المالية ← الخدمات.
            </p>
        </>
    );
};
