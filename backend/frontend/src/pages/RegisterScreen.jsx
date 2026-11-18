import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import API from '../services/api';
import AuthShell, { Field, Notice, PasswordInput, SubmitButton, TextLink } from '../components/auth/AuthShell';
import { AUTH_COLORS as C, HEADING_FONT, inputClass, inputStyle } from '../components/auth/authTheme';

const emptyForm = {
    salonName: '',
    slug: '',
    ownerName: '',
    ownerPhone: '',
    email: '',
    password: '',
};

const sanitizeSlug = (value) =>
    value
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9-]/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '');

// أثناء الكتابة نسمح بشرطة في النهاية حتى لا تُحذف قبل كتابة الجزء التالي
const sanitizeSlugWhileTyping = (value) =>
    value
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-/, '');

const SITE_HOST = typeof window !== 'undefined' ? window.location.host.replace(/^www\./, '') : 'miqass.app';

// معاينة حية لرابط الحجز الذي سيرسله الصالون لعملائه
const BookingLinkPreview = ({ salonName, slug }) => (
    <div className="max-w-sm">
        <p className="text-sm text-white/70">هذا ما سيراه عملاؤك</p>
        <div className="mt-4 overflow-hidden rounded-2xl bg-[#F6F7F5] text-[#14211F] shadow-[0_24px_48px_-24px_rgba(0,0,0,0.5)]">
            <div className="flex items-center gap-3 px-5 py-5">
                <img src="/default-logo.png?v=2" alt="" width="44" height="44" className="h-11 w-11 rounded-xl border" style={{ borderColor: C.line }} />
                <div className="min-w-0">
                    <p className="truncate text-base font-bold" style={{ fontFamily: HEADING_FONT }}>{salonName.trim() || 'اسم صالونك'}</p>
                    <p className="text-xs" style={{ color: C.muted }}>احجز موعدك في أقل من دقيقة</p>
                </div>
            </div>
            <div className="relative border-t-2 border-dashed px-5 py-4" style={{ borderColor: C.line }}>
                <span aria-hidden="true" className="absolute -right-3 -top-3 h-6 w-6 rounded-full" style={{ background: C.petrol }} />
                <span aria-hidden="true" className="absolute -left-3 -top-3 h-6 w-6 rounded-full" style={{ background: C.petrol }} />
                <p className="text-xs" style={{ color: C.muted }}>رابط الحجز</p>
                <p dir="ltr" className="mt-1 break-all text-left text-[0.95rem] font-semibold">
                    <span style={{ color: C.muted }}>{SITE_HOST}/</span>
                    <span style={{ color: slug ? C.brass : '#9AA3A0' }}>{slug || 'your-salon'}</span>
                </p>
            </div>
        </div>
        <p className="mt-6 text-sm leading-7 text-white/70">
            تبدأ بالباقة المجانية، وتعدّل الشعار والخدمات والحلاقين من لوحة التحكم بعد الدخول.
        </p>
    </div>
);

const RegisterScreen = () => {
    const navigate = useNavigate();
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');
    const [formData, setFormData] = useState(emptyForm);

    const slugPreview = useMemo(() => sanitizeSlug(formData.slug), [formData.slug]);

    const handleChange = (event) => {
        const { name, value } = event.target;
        setFormData((prev) => ({
            ...prev,
            [name]: name === 'slug'
                ? sanitizeSlugWhileTyping(value)
                : name === 'ownerPhone'
                    ? value.replace(/\D/g, '')
                    : value,
        }));
    };

    const handleRegister = async (event) => {
        event.preventDefault();
        setIsLoading(true);
        setError('');
        setSuccess('');

        const payload = {
            ...formData,
            slug: sanitizeSlug(formData.slug),
            ownerPhone: formData.ownerPhone.replace(/\D/g, ''),
        };

        if (!payload.slug) {
            setError('اكتب رابط الحجز بحروف إنجليزية أو أرقام، مثل heroes-salon.');
            setIsLoading(false);
            return;
        }

        try {
            const response = await API.post('/auth/register', payload);
            setSuccess('تم إنشاء الحساب. جارٍ فتح لوحة التحكم…');

            if (response.data.token) {
                localStorage.setItem('token', response.data.token);
            }

            setTimeout(() => {
                navigate('/dashboard');
            }, 900);
        } catch (err) {
            setError(err.response?.data?.message || 'تعذر إنشاء الحساب. راجع البيانات وحاول مرة أخرى.');
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <AuthShell
            wide
            title="إنشاء حساب صالون"
            subtitle="حساب مجاني تبدأ به استقبال الحجوزات اليوم."
            aside={<BookingLinkPreview salonName={formData.salonName} slug={slugPreview} />}
            footer={<>لديك حساب؟ <TextLink to="/login">سجّل الدخول</TextLink></>}
        >
            {error && <Notice>{error}</Notice>}
            {success && <Notice tone="success">{success}</Notice>}

            <form onSubmit={handleRegister} className="space-y-8">
                <fieldset className="space-y-5">
                    <legend className="mb-4 text-base font-bold" style={{ fontFamily: HEADING_FONT }}>الصالون</legend>

                    <Field label="اسم الصالون" htmlFor="reg-salon">
                        <input
                            id="reg-salon"
                            type="text"
                            name="salonName"
                            required
                            autoComplete="organization"
                            placeholder="صالون الأبطال"
                            value={formData.salonName}
                            onChange={handleChange}
                            className={inputClass}
                            style={inputStyle}
                        />
                    </Field>

                    <Field label="رابط الحجز" htmlFor="reg-slug" hint="حروف إنجليزية صغيرة وأرقام وشرطة فقط. ترسله لعملائك ليحجزوا منه.">
                        <div dir="ltr" className="flex w-full min-w-0 overflow-hidden rounded-lg border bg-white transition-[border-color,box-shadow] focus-within:border-[#0F4C47] focus-within:ring-[3px] focus-within:ring-[#0F4C47]/15" style={{ borderColor: C.line }}>
                            <span className="flex shrink-0 items-center border-r px-3 text-sm" style={{ borderColor: C.line, background: C.paper, color: C.muted }}>{SITE_HOST}/</span>
                            <input
                                id="reg-slug"
                                type="text"
                                size={1}
                                name="slug"
                                required
                                autoCapitalize="none"
                                autoCorrect="off"
                                spellCheck={false}
                                placeholder="heroes-salon"
                                value={formData.slug}
                                onChange={handleChange}
                                className="min-w-0 flex-1 bg-transparent px-3 py-3 text-left text-[0.95rem] outline-none placeholder:text-[#9AA3A0]"
                                style={{ color: C.ink }}
                            />
                        </div>
                    </Field>
                </fieldset>

                <div className="border-t pt-8" style={{ borderColor: C.line }}>
                <fieldset className="space-y-5">
                    <legend className="mb-4 text-base font-bold" style={{ fontFamily: HEADING_FONT }}>بيانات المدير</legend>

                    <div className="grid gap-5 sm:grid-cols-2">
                        <Field label="الاسم" htmlFor="reg-owner">
                            <input
                                id="reg-owner"
                                type="text"
                                name="ownerName"
                                required
                                autoComplete="name"
                                placeholder="عبدالله"
                                value={formData.ownerName}
                                onChange={handleChange}
                                className={inputClass}
                                style={inputStyle}
                            />
                        </Field>

                        <Field label="رقم الجوال" htmlFor="reg-phone">
                            <input
                                id="reg-phone"
                                type="tel"
                                name="ownerPhone"
                                required
                                inputMode="numeric"
                                autoComplete="tel-national"
                                placeholder="05XXXXXXXX"
                                pattern="^05[0-9]{8}$"
                                title="رقم سعودي يبدأ بـ 05 ومكوّن من 10 أرقام"
                                maxLength="10"
                                value={formData.ownerPhone}
                                onChange={handleChange}
                                className={`${inputClass} text-left tabular-nums tracking-wider`}
                                style={inputStyle}
                                dir="ltr"
                            />
                        </Field>
                    </div>

                    <Field label="البريد الإلكتروني" htmlFor="reg-email" hint="تستخدمه لتسجيل الدخول واستعادة كلمة المرور.">
                        <input
                            id="reg-email"
                            type="email"
                            name="email"
                            required
                            autoComplete="email"
                            inputMode="email"
                            placeholder="name@salon.com"
                            value={formData.email}
                            onChange={handleChange}
                            className={`${inputClass} text-left`}
                            style={inputStyle}
                            dir="ltr"
                        />
                    </Field>

                    <Field label="كلمة المرور" htmlFor="reg-password" hint="8 أحرف على الأقل.">
                        <PasswordInput
                            id="reg-password"
                            value={formData.password}
                            onChange={(event) => setFormData((prev) => ({ ...prev, password: event.target.value }))}
                            autoComplete="new-password"
                            minLength={8}
                        />
                    </Field>
                </fieldset>
                </div>

                <SubmitButton loading={isLoading} loadingText="جارٍ إنشاء الحساب…" disabled={Boolean(success)}>
                    إنشاء الحساب
                </SubmitButton>
            </form>
        </AuthShell>
    );
};

export default RegisterScreen;
