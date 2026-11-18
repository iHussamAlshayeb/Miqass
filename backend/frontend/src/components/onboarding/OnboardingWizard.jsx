import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Copy, LogOut } from 'lucide-react';
import API from '../../services/api';
import { Notice, SubmitButton } from '../auth/AuthShell';
import { AUTH_COLORS as C, BODY_FONT, HEADING_FONT } from '../auth/authTheme';
import { HoursStep, SalonStep, ServicesStep, TeamStep } from './OnboardingSteps';

const STEPS = [
    { id: 'salon', label: 'بيانات الصالون' },
    { id: 'hours', label: 'ساعات العمل' },
    { id: 'team', label: 'الحلاقون' },
    { id: 'services', label: 'الخدمات' },
    { id: 'done', label: 'جاهز للحجز' },
];

// الربط بالخدمات الخارجية خارج التهيئة: نذكر مكانه فقط
const LATER = [
    ['رسائل واتساب للعملاء', 'الإعدادات ← واتساب'],
    ['العربون الإلكتروني عند الحجز', 'الإعدادات ← العربون'],
    ['الفوترة الإلكترونية', 'الإعدادات ← الفوترة الإلكترونية'],
    ['طلب تقييمات Google بعد الزيارة', 'الإعدادات ← الرسائل التلقائية'],
    ['حسابات الكاشير ونقطة البيع', 'الإعدادات ← الكاشير'],
    ['الكشك وشاشة الطابور', 'الإعدادات ← الكشك'],
];

const MAX_LOGO_BYTES = 3 * 1024 * 1024;
const SITE_HOST = typeof window !== 'undefined' ? window.location.host.replace(/^www\./, '') : 'miqass.app';

const fromServer = (data) => ({
    salon: { ...data.salon, contactPhone: data.salon.contactPhone || data.salon.ownerPhone || '', primaryColor: data.salon.primaryColor || '' },
    hours: { ...data.hours, showBreak: Boolean(data.hours.breakStart) },
    barbers: data.barbers.length ? data.barbers : [{ key: 'n0', name: '' }],
    services: data.services.length
        ? data.services.map((s) => ({ ...s, price: String(s.price) }))
        : [{ key: 'n0', name: '', price: '', duration: 30 }],
});

const firstOpenStep = (checklist) => {
    const index = ['salon', 'hours', 'team', 'services'].findIndex((id) => !checklist[id]);
    return index === -1 ? 4 : index;
};

const formatTime = (value) => {
    if (!value) return '';
    const [h, m] = value.split(':').map(Number);
    const period = h < 12 ? 'ص' : 'م';
    const hour = h % 12 === 0 ? 12 : h % 12;
    return `${hour}:${String(m).padStart(2, '0')} ${period}`;
};

// معاينة مصغرة لصفحة الحجز تتحدث مع كل خطوة
const LivePreview = ({ salon, hours, barbers, services, slug }) => {
    const named = barbers.filter((b) => b.name.trim());
    const namedServices = services.filter((s) => s.name.trim());
    const accent = salon.primaryColor || C.petrol;
    return (
        <div className="overflow-hidden rounded-2xl bg-[#F6F7F5] text-[#14211F] shadow-[0_24px_48px_-24px_rgba(0,0,0,0.5)]">
            <div className="h-1.5" style={{ background: accent }} />
            <div className="flex items-center gap-3 px-5 pb-4 pt-5">
                <img src={salon.logoPreview || '/default-logo.png?v=2'} alt="" className="h-12 w-12 shrink-0 rounded-xl border bg-white object-contain p-0.5" style={{ borderColor: C.line }} />
                <div className="min-w-0">
                    <p className="truncate text-base font-bold" style={{ fontFamily: HEADING_FONT }}>{salon.salonName.trim() || 'اسم الصالون'}</p>
                    <p dir="ltr" className="truncate text-right text-xs" style={{ color: C.muted }}>{SITE_HOST}/{slug}</p>
                </div>
            </div>
            <dl className="space-y-3 border-t px-5 py-4 text-sm" style={{ borderColor: C.line }}>
                <div className="flex justify-between gap-3">
                    <dt style={{ color: C.muted }}>الدوام</dt>
                    <dd className="tabular-nums">{hours.startTime && hours.endTime ? `${formatTime(hours.startTime)} – ${formatTime(hours.endTime)}` : '—'}</dd>
                </div>
                <div className="flex justify-between gap-3">
                    <dt style={{ color: C.muted }}>الحلاقون</dt>
                    <dd className="truncate">{named.length ? named.map((b) => b.name.trim()).join('، ') : '—'}</dd>
                </div>
                <div className="flex justify-between gap-3">
                    <dt style={{ color: C.muted }}>الخدمات</dt>
                    <dd>{namedServices.length ? `${namedServices.length} ${namedServices.length === 1 ? 'خدمة' : namedServices.length === 2 ? 'خدمتان' : 'خدمات'}` : '—'}</dd>
                </div>
            </dl>
            <div className="px-5 pb-5">
                <div className="rounded-xl py-2.5 text-center text-sm font-semibold text-white" style={{ background: accent }}>احجز موعدك</div>
            </div>
        </div>
    );
};

const StepList = ({ current, checklist, onSelect, light }) => (
    <ol className="space-y-1">
        {STEPS.map((step, index) => {
            const done = index < 4 ? checklist?.[step.id] : false;
            const active = index === current;
            const reachable = index <= firstOpenStep(checklist || {});
            return (
                <li key={step.id}>
                    <button
                        type="button"
                        disabled={!reachable}
                        onClick={() => onSelect(index)}
                        aria-current={active ? 'step' : undefined}
                        className={`flex w-full items-center gap-3 rounded-lg px-2 py-2 text-right text-sm transition-colors disabled:cursor-default ${light ? 'hover:bg-white/10 disabled:hover:bg-transparent' : ''}`}
                    >
                        <span
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-bold tabular-nums"
                            style={active
                                ? { background: C.paper, color: C.petrol, borderColor: C.paper }
                                : done
                                    ? { background: C.brass, color: '#fff', borderColor: C.brass }
                                    : { borderColor: 'rgba(246,247,245,0.35)', color: 'rgba(246,247,245,0.7)' }}
                        >
                            {done && !active ? <Check size={14} strokeWidth={3} /> : index + 1}
                        </span>
                        <span className={active ? 'font-semibold text-white' : reachable ? 'text-white/80' : 'text-white/45'}>{step.label}</span>
                    </button>
                </li>
            );
        })}
    </ol>
);

const OnboardingWizard = ({ onComplete, onLogout }) => {
    const [data, setData] = useState(null);
    const [form, setForm] = useState(null);
    const [step, setStep] = useState(0);
    const [error, setError] = useState('');
    const [loadError, setLoadError] = useState('');
    const [saving, setSaving] = useState(false);
    const [logoError, setLogoError] = useState('');
    const [copied, setCopied] = useState(false);

    const apply = useCallback((next, { moveTo } = {}) => {
        setData(next);
        setForm((prev) => {
            const fresh = fromServer(next);
            return { ...fresh, salon: { ...fresh.salon, logoPreview: prev?.salon?.logoPreview && !next.salon.logoUrl ? prev.salon.logoPreview : next.salon.logoUrl } };
        });
        if (moveTo !== undefined) setStep(moveTo);
    }, []);

    const load = useCallback(async () => {
        setLoadError('');
        try {
            const res = await API.get('/onboarding');
            apply(res.data, { moveTo: firstOpenStep(res.data.checklist) });
        } catch {
            setLoadError('تعذر تحميل بيانات الصالون. تحقق من الاتصال وحاول مرة أخرى.');
        }
    }, [apply]);

    useEffect(() => { load(); }, [load]);
    useEffect(() => { window.scrollTo({ top: 0 }); setError(''); }, [step]);
    // رسالة الخطأ أعلى النموذج: نرجع لها حتى لا تمر دون أن يراها المالك
    useEffect(() => { if (error) window.scrollTo({ top: 0, behavior: 'smooth' }); }, [error]);

    const slug = data?.slug || '';
    const bookingUrl = useMemo(() => (typeof window !== 'undefined' ? `${window.location.origin}/${slug}` : `/${slug}`), [slug]);

    const handleLogoFile = (file) => {
        setLogoError('');
        if (!file) return;
        if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) return setLogoError('الصيغة غير مدعومة. استخدم PNG أو JPG أو WebP.');
        if (file.size > MAX_LOGO_BYTES) return setLogoError('حجم الصورة أكبر من 3 ميجابايت.');
        const reader = new FileReader();
        reader.onload = () => setForm((prev) => ({ ...prev, salon: { ...prev.salon, logoPreview: reader.result, logoData: reader.result } }));
        reader.onerror = () => setLogoError('تعذر قراءة الصورة. جرّب صورة أخرى.');
        reader.readAsDataURL(file);
    };

    const validate = () => {
        if (step === 0) {
            const s = form.salon;
            if (!s.logoPreview) return 'ارفع شعار الصالون.';
            if (!s.salonName.trim()) return 'اكتب اسم الصالون.';
            if (!s.ownerName.trim()) return 'اكتب اسم المدير.';
            if (!/^05\d{8}$/.test(s.contactPhone)) return 'رقم التواصل يجب أن يبدأ بـ 05 ويتكون من 10 أرقام.';
        }
        if (step === 1) {
            const h = form.hours;
            if (!h.startTime || !h.endTime) return 'حدّد وقت بداية الدوام ونهايته.';
            if (h.startTime === h.endTime) return 'وقت النهاية يجب أن يختلف عن وقت البداية.';
            if (h.showBreak && (!h.breakStart || !h.breakEnd)) return 'حدّد بداية الاستراحة ونهايتها، أو ألغِ الاستراحة.';
        }
        if (step === 2 && form.barbers.some((b) => !b.name.trim())) return 'اكتب اسم كل حلاق، أو احذف الحقل الفارغ.';
        if (step === 3) {
            if (form.services.some((s) => !s.name.trim())) return 'اكتب اسم كل خدمة، أو احذف الحقل الفارغ.';
            if (form.services.some((s) => s.price === '' || Number(s.price) < 0)) return 'اكتب سعر كل خدمة.';
            if (form.services.some((s) => !(Number(s.duration) >= 5))) return 'مدة كل خدمة 5 دقائق على الأقل.';
        }
        return '';
    };

    const saveStep = async (event) => {
        event.preventDefault();
        const problem = validate();
        if (problem) { setError(problem); return; }
        setSaving(true);
        setError('');
        try {
            let res;
            if (step === 0) {
                const { logoData, salonName, ownerName, contactPhone, locationUrl, bio, primaryColor } = form.salon;
                res = await API.put('/onboarding/salon', { salonName, ownerName, contactPhone, locationUrl, bio, primaryColor, ...(logoData ? { logo: logoData } : {}) });
            } else if (step === 1) {
                const { startTime, endTime, slotDuration, breakStart, breakEnd, showBreak } = form.hours;
                res = await API.put('/onboarding/hours', { startTime, endTime, slotDuration, breakStart: showBreak ? breakStart : '', breakEnd: showBreak ? breakEnd : '' });
            } else if (step === 2) {
                res = await API.put('/onboarding/team', { barbers: form.barbers.map(({ _id, name }) => ({ _id, name })) });
            } else if (step === 3) {
                res = await API.put('/onboarding/services', { services: form.services.map(({ _id, name, price, duration }) => ({ _id, name, price: Number(price), duration: Number(duration) })) });
            }
            apply(res.data, { moveTo: step + 1 });
        } catch (err) {
            setError(err.response?.data?.message || 'تعذر الحفظ. تحقق من الاتصال وحاول مرة أخرى.');
        } finally {
            setSaving(false);
        }
    };

    const finish = async () => {
        setSaving(true);
        setError('');
        try {
            const res = await API.post('/onboarding/complete');
            if (res.data.pending) throw new Error('pending');
            onComplete();
        } catch (err) {
            if (err.response?.data?.checklist) setStep(firstOpenStep(err.response.data.checklist));
            setError(err.response?.data?.message || 'تعذر الإنهاء. حاول مرة أخرى.');
            setSaving(false);
        }
    };

    const copyLink = async () => {
        try {
            await navigator.clipboard.writeText(bookingUrl);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch { /* المتصفح منع النسخ: الرابط ظاهر ويمكن تحديده يدوياً */ }
    };

    if (!form) {
        return (
            <div dir="rtl" className="flex min-h-screen items-center justify-center p-6 text-center" style={{ background: C.paper, color: C.ink, fontFamily: BODY_FONT }}>
                {loadError ? (
                    <div>
                        <p className="text-sm" style={{ color: C.muted }}>{loadError}</p>
                        <button type="button" onClick={load} className="mt-4 rounded-lg px-4 py-2.5 text-sm font-semibold text-white" style={{ background: C.petrol }}>إعادة المحاولة</button>
                    </div>
                ) : (
                    <div className="h-8 w-8 animate-spin rounded-full border-[3px] border-[#D8DFDB]" style={{ borderTopColor: C.petrol }} aria-label="جارٍ التحميل" />
                )}
            </div>
        );
    }

    const isDone = step === 4;
    const stepView = [
        <SalonStep key="salon" value={form.salon} onChange={(salon) => setForm({ ...form, salon })} logoPreview={form.salon.logoPreview} onLogoFile={handleLogoFile} logoError={logoError} />,
        <HoursStep key="hours" value={form.hours} onChange={(hours) => setForm({ ...form, hours })} />,
        <TeamStep key="team" barbers={form.barbers} onChange={(barbers) => setForm({ ...form, barbers })} maxBarbers={data.maxBarbers} plan={data.plan} />,
        <ServicesStep key="services" services={form.services} onChange={(services) => setForm({ ...form, services })} />,
    ][step];

    return (
        <div dir="rtl" className="min-h-screen text-right antialiased lg:grid lg:grid-cols-[minmax(0,1fr)_400px]" style={{ background: C.paper, color: C.ink, fontFamily: BODY_FONT }}>
            <main className="flex min-h-screen min-w-0 flex-col">
                <header className="flex items-center justify-between gap-3 border-b px-4 py-3 sm:px-8 lg:border-0 lg:px-14 lg:pt-8" style={{ borderColor: C.line }}>
                    <div className="flex items-center gap-2.5 lg:hidden">
                        <img src="/logo.svg?v=2" alt="" width="32" height="32" className="h-8 w-8" />
                        <span className="text-sm font-semibold" style={{ color: C.muted }}>
                            {isDone ? 'الخطوة الأخيرة' : `الخطوة ${step + 1} من 4`}
                        </span>
                    </div>
                    <p className="hidden text-sm lg:block" style={{ color: C.muted }}>تجهيز صالونك قبل استقبال أول حجز</p>
                    <button type="button" onClick={onLogout} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm hover:bg-[#E3EDEA]" style={{ color: C.muted }}>
                        <LogOut size={16} /> خروج
                    </button>
                </header>
                <div className="h-1 lg:hidden" style={{ background: C.line }}>
                    <div className="h-1 transition-[width] duration-300" style={{ width: `${((step + 1) / 5) * 100}%`, background: C.petrol }} />
                </div>

                <div className="mx-auto w-full max-w-xl flex-1 px-4 py-8 sm:px-8 lg:py-12">
                    {error && <Notice>{error}</Notice>}

                    {isDone ? (
                        <section>
                            <h1 className="text-[1.65rem] font-bold leading-[1.45]" style={{ fontFamily: HEADING_FONT }}>صالونك جاهز لاستقبال الحجوزات</h1>
                            <p className="mt-2 leading-7" style={{ color: C.muted }}>أرسل هذا الرابط لعملائك، أو ضعه في حساباتك على وسائل التواصل.</p>

                            <div className="mt-6 flex items-stretch overflow-hidden rounded-xl border bg-white" style={{ borderColor: C.line }}>
                                <p dir="ltr" className="min-w-0 flex-1 select-all truncate px-4 py-3.5 text-left font-semibold">{bookingUrl.replace(/^https?:\/\//, '')}</p>
                                <button type="button" onClick={copyLink} className="inline-flex shrink-0 items-center gap-1.5 border-r px-4 text-sm font-semibold hover:bg-[#E3EDEA]" style={{ borderColor: C.line, color: C.petrol }}>
                                    {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? 'نُسخ' : 'نسخ'}
                                </button>
                            </div>

                            <div className="mt-6">
                                <button
                                    type="button"
                                    onClick={finish}
                                    disabled={saving}
                                    className="flex w-full items-center justify-center rounded-lg px-4 py-3.5 text-[0.95rem] font-semibold text-white transition-colors hover:bg-[#0B3A36] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-70"
                                    style={{ background: C.petrol, outlineColor: C.petrol }}
                                >
                                    {saving ? 'جارٍ الفتح…' : 'ابدأ استقبال الحجوزات'}
                                </button>
                            </div>

                            <div className="mt-10 border-t pt-8" style={{ borderColor: C.line }}>
                                <h2 className="text-base font-bold" style={{ fontFamily: HEADING_FONT }}>تربطها متى احتجت</h2>
                                <p className="mt-1 text-sm leading-7" style={{ color: C.muted }}>الحجز يعمل بدونها. كل واحدة لها صفحتها في لوحة التحكم، وبعضها حسب الباقة.</p>
                                <ul className="mt-4 divide-y rounded-xl border bg-white" style={{ borderColor: C.line }}>
                                    {LATER.map(([title, where]) => (
                                        <li key={title} className="flex flex-col gap-0.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4" style={{ borderColor: C.line }}>
                                            <span className="text-sm font-semibold">{title}</span>
                                            <span className="text-xs" style={{ color: C.muted }}>{where}</span>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        </section>
                    ) : (
                        <form onSubmit={saveStep} noValidate>
                            {stepView}
                            <div className="mt-10 flex items-center gap-3">
                                {step > 0 && (
                                    <button type="button" onClick={() => setStep(step - 1)} className="rounded-lg border bg-white px-5 py-3.5 text-[0.95rem] font-semibold hover:bg-[#E3EDEA]" style={{ borderColor: C.line }}>
                                        السابق
                                    </button>
                                )}
                                <div className="flex-1">
                                    <SubmitButton loading={saving} loadingText="جارٍ الحفظ…">
                                        {step === 3 ? 'حفظ وإنهاء' : 'حفظ ومتابعة'}
                                    </SubmitButton>
                                </div>
                            </div>
                        </form>
                    )}
                </div>
            </main>

            <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:gap-10 lg:overflow-y-auto lg:p-10" style={{ background: C.petrol, color: C.paper }}>
                <div className="flex items-center gap-2.5">
                    <img src="/logo.svg?v=2" alt="" width="36" height="36" className="h-9 w-9 rounded-[10px] ring-1 ring-white/20" />
                    <span className="text-lg font-bold" style={{ fontFamily: HEADING_FONT }}>مِقَص</span>
                </div>
                <StepList current={step} checklist={data.checklist} onSelect={setStep} light />
                <div className="mt-auto">
                    <p className="mb-3 text-sm text-white/70">صفحة الحجز كما ستظهر لعملائك</p>
                    <LivePreview salon={form.salon} hours={form.hours} barbers={form.barbers} services={form.services} slug={slug} />
                </div>
            </aside>
        </div>
    );
};

export default OnboardingWizard;
