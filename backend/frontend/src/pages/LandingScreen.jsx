import { useEffect, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { Link } from 'react-router-dom';
import { Check, ExternalLink } from 'lucide-react';
import API from '../services/api';

// ألوان الصفحة: أخضر بترولي رسمي مع لمسة نحاسية، على خلفية فاتحة باردة
const C = {
    paper: '#F6F7F5',
    ink: '#14211F',
    muted: '#56635F',
    petrol: '#0F4C47',
    petrolSoft: '#E3EDEA',
    brass: '#A8772E',
    line: '#D8DFDB',
};

const HEADING_FONT = "'Noto Kufi Arabic', 'IBM Plex Sans Arabic', sans-serif";
const BODY_FONT = "'IBM Plex Sans Arabic', 'Tajawal', sans-serif";

const toSafeNumber = (value) => {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
};

const formatNumber = (value) => toSafeNumber(value).toLocaleString('en-US');

const PLANS = [
    {
        id: 'free',
        name: 'المجانية',
        summary: 'لبدء استقبال الحجوزات وإدارة الصالون.',
        features: [
            'صفحة حجز باسم الصالون ولوحة التحكم',
            'حتى 150 حجزاً في الشهر',
            'حتى كرسيين (حلاقين)',
            'نقطة البيع والمخزون والمصروفات',
        ],
        cta: 'إنشاء حساب مجاني',
    },
    {
        id: 'pro',
        name: 'الاحترافية',
        summary: 'للصالون الذي يريد أتمتة التواصل مع عملائه.',
        features: [
            'كل ما في الباقة المجانية',
            'حجوزات وكراسي بلا حد',
            'رسائل واتساب التلقائية',
            'العربون الإلكتروني عبر ميسر',
            'طلب التقييمات وربطها بخرائط Google',
            'نظام الولاء والمكافآت',
        ],
        cta: 'الاشتراك في الاحترافية',
        featured: true,
    },
    {
        id: 'premium',
        name: 'المميزة',
        summary: 'للتسويق وإدارة فريق أكبر.',
        features: [
            'كل ما في الباقة الاحترافية',
            'حملات واتساب التسويقية',
            'رسائل استعادة العملاء الغائبين',
            'بوابة الحلاقين برمز سري',
            'الكشك عند المدخل وشاشة الطابور',
        ],
        cta: 'الاشتراك في المميزة',
    },
];

const SectionHeading = ({ id, title, lead }) => (
    <div className="max-w-2xl">
        <h2 id={id} className="text-2xl font-bold leading-[1.5] md:text-[2rem]" style={{ fontFamily: HEADING_FONT, color: C.ink }}>{title}</h2>
        {lead && <p className="mt-4 text-base leading-8 md:text-lg" style={{ color: C.muted }}>{lead}</p>}
    </div>
);

const LandingScreen = () => {
    const [isAnnual, setIsAnnual] = useState(false);
    const [stats, setStats] = useState({ salons: 0, appointments: 0, customers: 0 });
    const [pricing, setPricing] = useState({ pro: 99, premium: 199 });
    const [discount, setDiscount] = useState({ isActive: false, percentage: 0, name: '' });

    useEffect(() => {
        API.get('/public/stats')
            .then((res) => setStats({
                salons: toSafeNumber(res.data?.salons),
                appointments: toSafeNumber(res.data?.appointments),
                customers: toSafeNumber(res.data?.customers),
            }))
            .catch(() => {});
        API.get('/public/pricing')
            .then((res) => {
                if (res.data?.pricing) setPricing(res.data.pricing);
                if (res.data?.discount) setDiscount(res.data.discount);
            })
            .catch(() => {});
    }, []);

    const priceFor = (planId) => {
        if (planId === 'free') return { final: 0, base: 0 };
        const monthly = toSafeNumber(pricing?.[planId]);
        const base = isAnnual ? monthly * 10 : monthly;
        const final = discount?.isActive ? base * (1 - toSafeNumber(discount.percentage) / 100) : base;
        return { final: Math.round(final), base };
    };

    const hasStats = stats.salons > 0 || stats.appointments > 0;

    return (
        <MotionConfig reducedMotion="user">
            <div dir="rtl" className="min-h-screen text-right antialiased" style={{ background: C.paper, color: C.ink, fontFamily: BODY_FONT }}>
                <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:right-4 focus:top-4 focus:z-[60] focus:rounded-md focus:bg-white focus:px-4 focus:py-2">تخطي إلى المحتوى</a>

                <header className="sticky top-0 z-50 border-b backdrop-blur" style={{ borderColor: C.line, background: 'rgba(246,247,245,0.92)' }}>
                    <nav className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 md:px-6" aria-label="القائمة الرئيسية">
                        <Link to="/" className="flex items-center gap-2.5 rounded-md">
                            <img src="/logo.png" alt="" className="h-10 w-auto object-contain" onError={(event) => { event.currentTarget.style.display = 'none'; }} />
                            <span className="text-lg font-bold" style={{ fontFamily: HEADING_FONT }}>مِقَص</span>
                        </Link>
                        <div className="flex items-center gap-2">
                            <Link to="/login" className="rounded-md px-3 py-2 text-sm font-semibold hover:bg-white">دخول</Link>
                            <Link to="/register" className="rounded-md px-4 py-2 text-sm font-semibold text-white hover:opacity-90" style={{ background: C.petrol }}>إنشاء حساب</Link>
                        </div>
                    </nav>
                </header>

                <main id="main">
                    {hasStats && (
                        <section aria-label="مقص بالأرقام" className="border-b bg-white" style={{ borderColor: C.line }}>
                            <div className="mx-auto max-w-6xl px-4 py-10 md:px-6">
                                <dl className="grid gap-6 sm:grid-cols-3">
                                        {[
                                            [stats.salons, 'صالون يستخدم مقص'],
                                            [stats.appointments, 'موعد أُدير عبر النظام'],
                                            [stats.customers, 'عميل مسجل لدى الصالونات'],
                                        ].map(([value, label]) => (
                                            <div key={label} className="border-r-2 pr-4" style={{ borderColor: C.brass }}>
                                                <dt className="text-sm" style={{ color: C.muted }}>{label}</dt>
                                                <dd className="mt-1 text-3xl font-bold tabular-nums" style={{ fontFamily: HEADING_FONT }}>{formatNumber(value)}</dd>
                                            </div>
                                        ))}
                                </dl>
                            </div>
                        </section>
                    )}

                    <section id="pricing" className="mx-auto max-w-6xl px-4 py-20 md:px-6" aria-labelledby="pricing-title">
                        <div className="flex flex-wrap items-end justify-between gap-6">
                            <div>
                                {discount?.isActive && (
                                    <p className="mb-4 inline-block rounded-md border px-3 py-1.5 text-sm font-semibold" style={{ borderColor: C.brass, color: C.brass }}>
                                        {discount.name ? `${discount.name}: ` : ''}خصم {toSafeNumber(discount.percentage)}% على الباقات المدفوعة
                                    </p>
                                )}
                                <SectionHeading id="pricing-title" title="الباقات" lead="ابدأ بالباقة المجانية، وانتقل إلى باقة مدفوعة عندما تحتاج الأتمتة والتسويق." />
                            </div>
                            <div role="group" aria-label="مدة الاشتراك" className="inline-flex rounded-md border bg-white p-1" style={{ borderColor: C.line }}>
                                {[[false, 'شهري'], [true, 'سنوي، بسعر 10 أشهر']].map(([annual, label]) => (
                                    <button
                                        key={label}
                                        type="button"
                                        aria-pressed={isAnnual === annual}
                                        onClick={() => setIsAnnual(annual)}
                                        className="rounded px-4 py-2 text-sm font-semibold transition-colors"
                                        style={isAnnual === annual ? { background: C.ink, color: '#fff' } : { color: C.muted }}
                                    >
                                        {label}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="mt-12 grid gap-6 lg:grid-cols-3">
                            {PLANS.map((plan) => {
                                const price = priceFor(plan.id);
                                return (
                                    <article
                                        key={plan.id}
                                        className="flex flex-col rounded-xl border bg-white p-7"
                                        style={plan.featured ? { borderColor: C.petrol, boxShadow: `inset 0 3px 0 ${C.petrol}` } : { borderColor: C.line }}
                                    >
                                        <div className="flex items-center justify-between gap-3">
                                            <h3 className="text-xl font-bold" style={{ fontFamily: HEADING_FONT }}>{plan.name}</h3>
                                            {plan.featured && <span className="rounded px-2 py-0.5 text-xs font-semibold" style={{ background: C.petrolSoft, color: C.petrol }}>الأكثر اختياراً</span>}
                                        </div>
                                        <p className="mt-2 text-sm leading-7" style={{ color: C.muted }}>{plan.summary}</p>
                                        <p className="mt-6 flex items-baseline gap-2">
                                            {plan.id !== 'free' && discount?.isActive && price.base !== price.final && (
                                                <span className="text-lg line-through" style={{ color: C.muted }}>{formatNumber(price.base)}</span>
                                            )}
                                            <span className="text-4xl font-bold tabular-nums" style={{ fontFamily: HEADING_FONT }}>{formatNumber(price.final)}</span>
                                            <span className="text-sm" style={{ color: C.muted }}>
                                                {plan.id === 'free' ? 'ريال' : isAnnual ? 'ريال سنوياً' : 'ريال شهرياً'}
                                            </span>
                                        </p>
                                        <ul className="mt-6 flex-1 space-y-3 border-t pt-6 text-[15px]" style={{ borderColor: C.line }}>
                                            {plan.features.map((feature) => (
                                                <li key={feature} className="flex gap-2.5 leading-7">
                                                    <Check size={18} aria-hidden="true" className="mt-1 shrink-0" style={{ color: C.petrol }} />
                                                    <span>{feature}</span>
                                                </li>
                                            ))}
                                        </ul>
                                        <Link
                                            to="/register"
                                            className="mt-8 rounded-md px-5 py-3 text-center font-semibold hover:opacity-90"
                                            style={plan.featured ? { background: C.petrol, color: '#fff' } : { border: `1px solid ${C.ink}`, color: C.ink }}
                                        >
                                            {plan.cta}
                                        </Link>
                                    </article>
                                );
                            })}
                        </div>
                        <p className="mt-6 text-sm leading-7" style={{ color: C.muted }}>
                            الأسعار بالريال السعودي. رسوم الخدمات المرتبطة مثل ميسر وZakaty وWhatsi تُدفع لمزود الخدمة مباشرة ولا تشملها باقات مقص.
                        </p>
                    </section>

                </main>

                <footer className="border-t" style={{ borderColor: C.line }}>
                    <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-sm md:flex-row md:items-center md:justify-between md:px-6" style={{ color: C.muted }}>
                        <p>© {new Date().getFullYear()} مِقَص. جميع الحقوق محفوظة.</p>
                        <div className="flex flex-wrap gap-5">
                            <Link to="/login" className="hover:text-[#14211F]">دخول الصالونات</Link>
                            <Link to="/register" className="hover:text-[#14211F]">إنشاء حساب</Link>
                            <a href="https://whatsi.ihussam.dev" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-[#14211F]">
                                Whatsi <ExternalLink size={13} aria-hidden="true" />
                            </a>
                        </div>
                    </div>
                </footer>
            </div>
        </MotionConfig>
    );
};

export default LandingScreen;
