import React, { useEffect, useState } from 'react';
import { CheckCircle2, Link2, Loader2, RefreshCw, Save, Unplug } from 'lucide-react';
import API from '../../../services/api';

// الهوية تُرسل لهيئة الزكاة مرة واحدة عند الربط، والعنوان الوطني يمكن تعديله لاحقاً
const IDENTITY_FIELDS = [
    { key: 'legalName', label: 'الاسم القانوني للمنشأة', hint: 'كما في السجل التجاري' },
    { key: 'crNumber', label: 'رقم السجل التجاري', hint: '10 أرقام', numeric: true, maxLength: 10 },
];
const ADDRESS_FIELDS = [
    { key: 'street', label: 'الشارع' },
    { key: 'district', label: 'الحي' },
    { key: 'buildingNumber', label: 'رقم المبنى', hint: '4 أرقام', numeric: true, maxLength: 4 },
    { key: 'additionalNumber', label: 'الرقم الإضافي (اختياري)', hint: '4 أرقام', numeric: true, maxLength: 4, optional: true },
    { key: 'city', label: 'المدينة' },
    { key: 'postalCode', label: 'الرمز البريدي', hint: '5 أرقام', numeric: true, maxLength: 5 },
];
const ALL_FIELDS = [...IDENTITY_FIELDS, ...ADDRESS_FIELDS];
const EMPTY_SELLER = Object.fromEntries(ALL_FIELDS.map(({ key }) => [key, '']));
const RUNNING = ['preparing', 'activating'];

const STEPS = [
    { key: 'link', label: 'بيانات المنشأة' },
    { key: 'otp', label: 'رمز OTP من فاتورة' },
    { key: 'ready', label: 'الإرسال التلقائي' },
];
const stepIndex = (status) => (status === 'ready' ? 2 : ['awaiting_otp', 'activating'].includes(status) ? 1 : 0);

const inputClass = 'mt-1 w-full rounded-md border border-slate-300 p-2.5 text-sm font-normal read-only:bg-slate-100 focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-200';

const ZakatySection = ({ onTaxNumberSaved }) => {
    const [config, setConfig] = useState({ seller: EMPTY_SELLER, setupStatus: '' });
    const [taxNumber, setTaxNumber] = useState('');
    const [otp, setOtp] = useState('');
    const [service, setService] = useState({ configured: false, enabled: true, provisioning: false, environment: '' });
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');

    const applyResponse = (data) => {
        setConfig({ ...data.config, seller: { ...EMPTY_SELLER, ...data.config.seller } });
        if (data.taxNumber !== undefined) setTaxNumber(data.taxNumber || '');
        if (data.serviceConfigured !== undefined) {
            setService({
                configured: data.serviceConfigured, enabled: data.serviceEnabled !== false,
                provisioning: data.provisioningConfigured, environment: data.provisioningEnvironment || '',
            });
        }
    };

    useEffect(() => {
        let active = true;
        API.get('/zatca/zakaty/config')
            .then(({ data }) => { if (active) applyResponse(data); })
            .catch(() => { if (active) setError('تعذر تحميل إعدادات الفوترة الإلكترونية.'); })
            .finally(() => { if (active) setLoading(false); });
        return () => { active = false; };
    }, []);

    // التجهيز يعمل على الخادم؛ نتابع حالته حتى يطلب OTP أو يكتمل
    useEffect(() => {
        if (!RUNNING.includes(config.setupStatus)) return undefined;
        let active = true;
        const timer = window.setInterval(() => {
            API.get('/zatca/zakaty/config').then(({ data }) => { if (active) applyResponse(data); }).catch(() => {});
        }, 4000);
        return () => { active = false; window.clearInterval(timer); };
    }, [config.setupStatus]);

    const run = async (action, fallback) => {
        setSaving(true);
        setError('');
        setMessage('');
        try {
            const data = await action();
            if (data?.config) applyResponse(data);
            if (data?.message) setMessage(data.message);
        } catch (cause) {
            const data = cause.response?.data;
            if (data?.config) applyResponse(data);
            setError(data?.message || fallback);
        } finally {
            setSaving(false);
        }
    };

    const setField = (key, value) => setConfig((current) => ({ ...current, seller: { ...current.seller, [key]: value } }));

    const start = (event) => {
        event.preventDefault();
        if (!window.confirm('ربط المنشأة بهيئة الزكاة ببياناتها الضريبية الحقيقية؟\nالاسم القانوني والسجل والرقم الضريبي لا تتغير بعد الربط إلا بإلغائه.')) return;
        run(async () => {
            const { data } = await API.post('/zatca/zakaty/setup', { taxNumber: taxNumber.trim(), seller: config.seller });
            onTaxNumberSaved?.(taxNumber.trim());
            return data;
        }, 'تعذر بدء ربط الصالون.');
    };

    const submitOtp = (event) => {
        event.preventDefault();
        run(async () => {
            const { data } = await API.post('/zatca/zakaty/setup/otp', { otp: otp.trim() });
            setOtp('');
            return data;
        }, 'تعذر تأكيد رمز OTP.');
    };

    const saveAddress = () => run(async () => (await API.put('/zatca/zakaty/config', { seller: config.seller })).data, 'تعذر حفظ العنوان.');

    const disconnect = () => {
        if (!window.confirm('إلغاء الربط مع هيئة الزكاة؟\n\n• يتوقف إرسال الفواتير الجديدة.\n• تبقى الفواتير المرسلة سابقاً كما هي.\n• يبقى الرقم الضريبي والعنوان على الفاتورة المطبوعة.\n• يمكنك الربط من جديد لاحقاً.')) return;
        run(async () => (await API.delete('/zatca/zakaty/config')).data, 'تعذر إلغاء الربط.');
    };

    const status = config.setupStatus;
    const isRunning = RUNNING.includes(status);
    const isReady = status === 'ready';
    const hasManualKey = config.hasApiKey && !config.isProvisioned && !status;
    const identityLocked = config.isProvisioned || isRunning || status === 'awaiting_otp' || isReady;
    const isLinked = config.isProvisioned || config.hasApiKey || Boolean(status);
    const canStart = service.configured && service.provisioning && service.enabled;
    const current = stepIndex(status);

    return (
        <section className="mt-6 border-t border-slate-200 pt-6" aria-labelledby="zakaty-title">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h3 id="zakaty-title" className="text-base font-black text-slate-800">الربط مع هيئة الزكاة (فاتورة)</h3>
                    <p className="mt-0.5 text-xs font-bold text-slate-500">عبر Zakaty. بعد الربط تُرسل كل فاتورة مدفوعة تلقائياً خلال دقائق.</p>
                </div>
                {isReady && <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-sm font-bold text-emerald-700"><CheckCircle2 size={16} />الربط مكتمل</span>}
                {isRunning && <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-sm font-bold text-slate-600"><Loader2 size={16} className="animate-spin" />{status === 'preparing' ? 'تجهيز الجهاز' : 'تفعيل الجهاز'}</span>}
            </div>

            {loading ? <p className="text-sm text-slate-500">جاري تحميل الإعدادات...</p> : (
                <div className="space-y-5">
                    {!service.enabled ? <p role="alert" className="rounded-md bg-amber-50 p-3 text-sm font-bold text-amber-800">الربط مع هيئة الزكاة متوقف حالياً على الخادم.</p>
                        : !canStart && <p role="alert" className="rounded-md bg-amber-50 p-3 text-sm font-bold text-amber-800">خدمة الربط غير مجهزة على خادم مقص بعد.</p>}
                    {service.environment && service.environment !== 'production' && (
                        <p className="rounded-md bg-slate-100 p-3 text-xs font-bold text-slate-600">بيئة الربط الحالية: {service.environment === 'simulation' ? 'المحاكاة' : 'التجريبية'}. الفواتير لا تُحتسب لدى الهيئة.</p>
                    )}

                    {(status || config.isProvisioned) && (
                        <ol className="grid grid-cols-3 gap-2" aria-label="مراحل الربط">
                            {STEPS.map((step, index) => {
                                const done = index < current || isReady;
                                const active = index === current && !isReady;
                                return (
                                    <li key={step.key} aria-current={active ? 'step' : undefined} className={`rounded-md border px-3 py-2 text-xs font-bold ${done ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : active ? 'border-slate-900 bg-white text-slate-900' : 'border-slate-200 bg-slate-50 text-slate-400'}`}>
                                        <span className="tabular-nums">{index + 1}.</span> {step.label}
                                    </li>
                                );
                            })}
                        </ol>
                    )}

                    <form onSubmit={start} className="space-y-4">
                        <fieldset className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <legend className="mb-1 text-sm font-black text-slate-700">هوية المنشأة</legend>
                            <label className="block text-sm font-bold text-slate-700">
                                الرقم الضريبي <span className="font-normal text-slate-400">15 رقماً</span>
                                <input required readOnly={identityLocked} dir="ltr" inputMode="numeric" maxLength={15} value={taxNumber} onChange={(event) => setTaxNumber(event.target.value)} className={inputClass} />
                            </label>
                            {IDENTITY_FIELDS.map(({ key, label, hint, numeric, maxLength }) => (
                                <label key={key} className="block text-sm font-bold text-slate-700">
                                    {label} {hint && <span className="font-normal text-slate-400">{hint}</span>}
                                    <input required readOnly={identityLocked} dir={numeric ? 'ltr' : undefined} inputMode={numeric ? 'numeric' : undefined} maxLength={maxLength} value={config.seller?.[key] || ''} onChange={(event) => setField(key, event.target.value)} className={inputClass} />
                                </label>
                            ))}
                        </fieldset>

                        <fieldset className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <legend className="mb-1 text-sm font-black text-slate-700">العنوان الوطني <span className="font-bold text-slate-400">كما في سبل</span></legend>
                            {ADDRESS_FIELDS.map(({ key, label, hint, numeric, maxLength, optional }) => (
                                <label key={key} className="block text-sm font-bold text-slate-700">
                                    {label} {hint && <span className="font-normal text-slate-400">{hint}</span>}
                                    <input required={!optional} readOnly={isRunning} dir={numeric ? 'ltr' : undefined} inputMode={numeric ? 'numeric' : undefined} maxLength={maxLength} value={config.seller?.[key] || ''} onChange={(event) => setField(key, event.target.value)} className={inputClass} />
                                </label>
                            ))}
                        </fieldset>

                        {config.sellerProfilePending && isReady && (
                            <p role="status" className="rounded-md bg-amber-50 p-3 text-sm font-bold text-amber-800">أكمل الحي واحفظ العنوان ليُحفظ في Zakaty. الإرسال يعمل حتى ذلك الحين.</p>
                        )}

                        <div className="flex flex-wrap gap-3">
                            {!status && !hasManualKey && (
                                <button type="submit" disabled={saving || !canStart} className="inline-flex items-center gap-2 rounded-md bg-slate-900 px-4 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50"><Link2 size={16} />ربط الصالون</button>
                            )}
                            {status === 'attention' && !config.keyIssuePending && (
                                <button type="submit" disabled={saving || !canStart} className="inline-flex items-center gap-2 rounded-md bg-slate-900 px-4 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50"><RefreshCw size={16} />إعادة المحاولة</button>
                            )}
                            {(config.isProvisioned || hasManualKey) && !isRunning && (
                                <button type="button" onClick={saveAddress} disabled={saving} className="inline-flex items-center gap-2 rounded-md border border-slate-300 px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><Save size={16} />حفظ العنوان</button>
                            )}
                            {isLinked && (
                                <button type="button" onClick={disconnect} disabled={saving || config.keyIssuePending || isRunning} className="inline-flex items-center gap-2 rounded-md border border-red-200 px-4 py-2.5 text-sm font-bold text-red-600 hover:bg-red-50 disabled:opacity-50"><Unplug size={16} />إلغاء الربط</button>
                            )}
                        </div>
                    </form>

                    {status === 'awaiting_otp' && (
                        <form onSubmit={submitOtp} className="rounded-md border border-slate-900 p-4">
                            <p className="text-sm font-black text-slate-800">أدخل رمز OTP لتفعيل جهاز الفوترة</p>
                            <p className="mt-1 text-xs font-bold leading-6 text-slate-500">من بوابة فاتورة (fatoora.zatca.gov.sa) ← إنشاء رمز OTP. الرمز صالح ساعة واحدة، والتفعيل قد يستغرق دقيقة.</p>
                            <div className="mt-3 flex flex-wrap items-end gap-3">
                                <label className="text-sm font-bold text-slate-700">رمز OTP
                                    <input type="text" dir="ltr" autoComplete="one-time-code" inputMode="numeric" maxLength={20} value={otp} onChange={(event) => setOtp(event.target.value)} className="mt-1 block w-44 rounded-md border border-slate-300 p-2.5 font-normal tabular-nums tracking-widest focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-200" />
                                </label>
                                <button type="submit" disabled={saving || otp.trim().length < 4} className="inline-flex items-center gap-2 rounded-md bg-slate-900 px-4 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50">
                                    {saving && <Loader2 size={16} className="animate-spin" />}{saving ? 'جارٍ التفعيل…' : 'تفعيل الجهاز'}
                                </button>
                            </div>
                        </form>
                    )}

                    {isRunning && <p role="status" className="text-sm text-slate-600">يستمر التجهيز على الخادم حتى بعد إغلاق الصفحة.</p>}
                    {hasManualKey && <p className="text-sm font-bold text-amber-700">يوجد مفتاح يدوي من الإصدار السابق. ألغِ الربط ثم اربط الصالون من جديد.</p>}
                    {config.keyIssuePending && <p role="alert" className="text-sm font-bold text-amber-700">نتيجة إصدار المفتاح غير مؤكدة. يلزم مراجعة مسؤول Zakaty.</p>}
                    {config.setupError && <p role="alert" className="rounded-md bg-red-50 p-3 text-sm font-bold text-red-700">{config.setupError}</p>}
                    {message && <p role="status" className="text-sm font-bold text-emerald-700">{message}</p>}
                    {error && error !== config.setupError && <p role="alert" className="text-sm font-bold text-red-600">{error}</p>}
                </div>
            )}
        </section>
    );
};

export default ZakatySection;
