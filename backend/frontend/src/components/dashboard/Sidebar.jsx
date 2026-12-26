import React, { useState } from 'react';
import API from '../../services/api';
import {
    BarChart3,
    CalendarDays,
    ClipboardList,
    Check,
    Copy,
    ExternalLink,
    Headphones,
    LayoutDashboard,
    Lock,
    Megaphone,
    Monitor,
    Package,
    Receipt,
    ScanBarcode,
    Scissors,
    Settings,
    Smartphone,
    Star,
    UsersRound,
    WalletCards,
    Warehouse,
    X,
} from 'lucide-react';
import UpgradeModal from './UpgradeModal';

const UPCOMING_LIMIT = 200;

const DOT_TONES = { ok: 'bg-emerald-500', warn: 'bg-amber-500', bad: 'bg-red-500', idle: 'bg-slate-300' };
const VALUE_TONES = { ok: 'text-slate-700', warn: 'text-amber-700', bad: 'text-red-700', idle: 'text-slate-500' };

const StatusDot = ({ tone, label, value }) => (
    <span className="inline-flex items-center gap-1.5">
        <span aria-hidden="true" className={`h-2 w-2 rounded-full ${DOT_TONES[tone]}`} />
        <span className="text-slate-500">{label}</span>
        <span className={VALUE_TONES[tone]}>{value}</span>
    </span>
);

const navSections = [
    {
        title: 'التشغيل',
        items: [
            { id: 'statistics', label: 'لوحة الأداء', icon: BarChart3 },
            { id: 'appointments', label: 'مواعيد اليوم', icon: CalendarDays, metric: 'todayBooked' },
            { id: 'all', label: 'سجل الحجوزات', icon: ClipboardList, metric: 'upcoming' },
        ],
    },
    {
        title: 'الإدارة المالية',
        items: [
            { id: 'pos', label: 'نقطة البيع', icon: ScanBarcode, href: '/pos' },
            { id: 'sales', label: 'سجل المبيعات', icon: Receipt },
            { id: 'services', label: 'الخدمات', icon: Scissors },
            { id: 'products', label: 'المنتجات', icon: Package },
            { id: 'inventory', label: 'المخزون', icon: Warehouse },
            { id: 'expenses', label: 'المصروفات', icon: WalletCards },
        ],
    },
    {
        title: 'العلاقات والنظام',
        items: [
            { id: 'reviews', label: 'التقييمات', icon: Star },
            { id: 'customers', label: 'العملاء والولاء', icon: UsersRound },
            { id: 'broadcasts', label: 'الحملات', icon: Megaphone, premium: true },
            { id: 'settings', label: 'الإعدادات', icon: Settings },
        ],
    },
];

const Sidebar = ({
    activeTab,
    setActiveTab,
    appointments,
    allAppointments,
    apiStatus,
    whatsappSettings,
    slug,
    subscription,
    salonName,
    logoUrl,
    isOpen,
    onClose,
    onOpenWhatsapp,
}) => {
    const [upsellConfig, setUpsellConfig] = useState({ isOpen: false, featureName: '', requiredPlan: '', icon: '' });
    const currentPlan = subscription?.plan || 'Free';
    const todayBooked = appointments?.filter((appointment) => appointment.status === 'Booked').length || 0;
    const upcomingCount = allAppointments?.length || 0;

    // رقم صغير بجانب القسم فقط عندما يدل على شيء ينتظر؛ "+200" لأن السجل يجلب أول 200 موعد
    const metrics = {
        todayBooked: { value: todayBooked, label: String(todayBooked), title: 'بانتظار الخدمة', tone: 'bg-amber-100 text-amber-800' },
        upcoming: { value: upcomingCount, label: upcomingCount >= UPCOMING_LIMIT ? `${UPCOMING_LIMIT}+` : String(upcomingCount), title: 'حجوزات قادمة', tone: 'bg-slate-100 text-slate-500' },
    };

    const [copied, setCopied] = useState('');
    const whatsappDown = Boolean(whatsappSettings?.isEnabled && whatsappSettings?.disconnectedAt);
    const whatsappTone = !whatsappSettings?.isEnabled ? 'idle' : whatsappDown ? 'bad' : 'ok';
    const whatsappLabel = !whatsappSettings?.isEnabled ? 'غير مفعّل' : whatsappDown ? 'غير متصل' : 'متصل';

    const selectTab = (item) => {
        if (item.premium && currentPlan !== 'Premium') {
            setUpsellConfig({
                isOpen: true,
                featureName: 'حملات الواتساب التسويقية',
                requiredPlan: 'Premium',
                icon: 'Premium',
            });
            return;
        }

        // نقطة البيع شاشة مستقلة باللمس وليست تبويباً داخل اللوحة
        if (item.href) {
            window.location.assign(item.href);
            return;
        }

        setActiveTab(item.id);
        onClose?.();
    };

    // يفتح الكشك على هذا الجهاز بعد تفعيله، ليعرض الأسماء المحفوظة للعملاء دون رمز تحقق
    const openKiosk = async () => {
        if (currentPlan !== 'Premium') {
            setUpsellConfig({ isOpen: true, featureName: 'وضع الكشك', requiredPlan: 'Premium', icon: 'Premium' });
            return;
        }
        const kioskWindow = window.open('', '_blank');
        try {
            const res = await API.post('/appointments/kiosk/activate');
            const url = `/kiosk/${slug}#activate=${encodeURIComponent(res.data.token)}`;
            if (kioskWindow) kioskWindow.location.href = url;
            else window.location.href = url;
        } catch {
            kioskWindow?.close();
            alert('تعذر تفعيل جهاز الكشك، حاول مرة أخرى.');
        }
    };

    const copyLink = async (id, value) => {
        try {
            await navigator.clipboard.writeText(value);
            setCopied(id);
            setTimeout(() => setCopied((current) => (current === id ? '' : current)), 2000);
        } catch {
            window.prompt('انسخ الرابط:', value);
        }
    };

    const openPremiumLink = (url, featureName) => {
        if (currentPlan !== 'Premium') {
            setUpsellConfig({
                isOpen: true,
                featureName,
                requiredPlan: 'Premium',
                icon: 'Premium',
            });
            return;
        }

        window.open(url, '_blank');
    };

    const quickLinks = [
        { id: 'booking', label: 'رابط الحجز', icon: CalendarDays, actionIcon: Copy, title: 'نسخ رابط الحجز لإرساله للعملاء', onClick: () => copyLink('booking', `https://www.miqass.app/${slug}`) },
        { id: 'tv', label: 'شاشة الانتظار', icon: Monitor, actionIcon: ExternalLink, premium: true, title: 'فتح شاشة التلفزيون', onClick: () => openPremiumLink(`/tv/${slug}`, 'شاشة التلفزيون التفاعلية') },
        { id: 'kiosk', label: 'بوابة الكشك', icon: Smartphone, actionIcon: ExternalLink, premium: true, title: 'يفتح الكشك على هذا الجهاز ويفعّله لعرض الأسماء المحفوظة للعملاء', onClick: openKiosk },
        {
            id: 'staff', label: 'بوابة الطاقم', icon: UsersRound, actionIcon: Copy, premium: true, title: 'نسخ رابط بوابة الحلاقين',
            onClick: () => (currentPlan !== 'Premium' ? openPremiumLink('', 'بوابة الطاقم') : copyLink('staff', `https://www.miqass.app/barber/${slug}`)),
        },
    ];

    return (
        <>
            <aside
                className={`fixed inset-y-0 right-0 z-[90] flex h-dvh w-[min(88vw,320px)] flex-col border-l border-slate-200 bg-white shadow-xl transition-transform duration-200 lg:sticky lg:top-0 lg:z-20 lg:w-72 lg:translate-x-0 lg:shadow-none ${isOpen ? 'translate-x-0' : 'translate-x-full'}`}
            >
                <div className="flex h-16 items-center justify-between border-b border-slate-200 px-4">
                    <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 overflow-hidden">
                            {logoUrl ? (
                                <img src={logoUrl} alt="" className="h-full w-full object-cover" />
                            ) : (
                                <LayoutDashboard size={20} className="text-slate-700" />
                            )}
                        </div>
                        <div className="min-w-0">
                            <p className="truncate text-sm font-black text-slate-900">{salonName || 'إدارة الصالون'}</p>
                            <p className="text-xs font-bold text-slate-500">{currentPlan}</p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 lg:hidden"
                        aria-label="إغلاق القائمة"
                    >
                        <X size={18} />
                    </button>
                </div>

                <div className="flex-1 overflow-y-auto overscroll-contain px-3 py-4 [scrollbar-color:theme(colors.slate.300)_transparent] [scrollbar-width:thin]">
                    <nav className="tour-tabs space-y-5" aria-label="أقسام لوحة التحكم">
                        {navSections.map((section) => (
                            <section key={section.title} aria-labelledby={`nav-${section.title}`}>
                                <h2 id={`nav-${section.title}`} className="mb-1.5 px-3 text-[11px] font-bold text-slate-400">{section.title}</h2>
                                <ul className="space-y-0.5">
                                    {section.items.map((item) => {
                                        const Icon = item.icon;
                                        const isActive = activeTab === item.id;
                                        const isLocked = item.premium && currentPlan !== 'Premium';
                                        const metric = item.metric ? metrics[item.metric] : null;
                                        const showMetric = metric !== null && metric.value > 0;

                                        return (
                                            <li key={item.id}>
                                                <button
                                                    type="button"
                                                    onClick={() => selectTab(item)}
                                                    aria-current={isActive ? 'page' : undefined}
                                                    className={`group flex h-10 w-full items-center gap-3 rounded-lg px-3 text-sm font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-slate-900 ${isActive
                                                        ? 'bg-slate-900 text-white'
                                                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                                                        }`}
                                                >
                                                    <Icon size={18} aria-hidden="true" className={`shrink-0 ${isActive ? 'text-white' : 'text-slate-400 group-hover:text-slate-600'}`} />
                                                    <span className="min-w-0 flex-1 truncate text-right">{item.label}</span>
                                                    {showMetric && (
                                                        <span
                                                            title={metric.title}
                                                            dir="ltr"
                                                            className={`min-w-6 rounded-md px-1.5 py-0.5 text-center text-[11px] font-black tabular-nums ${isActive ? 'bg-white/15 text-white' : metric.tone}`}
                                                        >
                                                            {metric.label}
                                                        </span>
                                                    )}
                                                    {item.href && <ExternalLink size={14} aria-hidden="true" className={isActive ? 'text-white/60' : 'text-slate-300 group-hover:text-slate-400'} />}
                                                    {isLocked && <Lock size={14} aria-label="ضمن باقة Premium" className={isActive ? 'text-white' : 'text-slate-400'} />}
                                                </button>
                                            </li>
                                        );
                                    })}
                                </ul>
                            </section>
                        ))}

                        {slug && (
                            <section className="tour-link" aria-labelledby="nav-links">
                                <h2 id="nav-links" className="mb-1.5 px-3 text-[11px] font-bold text-slate-400">روابط الصالون</h2>
                                <ul className="space-y-0.5">
                                    {quickLinks.map((link) => {
                                        const Icon = link.icon;
                                        const isCopied = copied === link.id;
                                        const isLocked = link.premium && currentPlan !== 'Premium';
                                        return (
                                            <li key={link.id}>
                                                <button
                                                    type="button"
                                                    onClick={link.onClick}
                                                    title={link.title}
                                                    className="group flex h-10 w-full items-center gap-3 rounded-lg px-3 text-sm font-bold text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-slate-900"
                                                >
                                                    <Icon size={18} aria-hidden="true" className="shrink-0 text-slate-400 group-hover:text-slate-600" />
                                                    <span className="min-w-0 flex-1 truncate text-right">{link.label}</span>
                                                    {isLocked ? (
                                                        <Lock size={14} aria-label="ضمن باقة Premium" className="text-slate-400" />
                                                    ) : (
                                                        <span className={`inline-flex items-center gap-1 text-[11px] font-bold ${isCopied ? 'text-emerald-700' : 'text-slate-300 group-hover:text-slate-500'}`} aria-live="polite">
                                                            {isCopied ? <><Check size={14} aria-hidden="true" /> نُسخ</> : <link.actionIcon size={14} aria-hidden="true" />}
                                                        </span>
                                                    )}
                                                </button>
                                            </li>
                                        );
                                    })}
                                </ul>
                            </section>
                        )}
                    </nav>
                </div>

                <div className="space-y-2 border-t border-slate-200 p-3">
                    <div className="tour-whatsapp flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs font-bold">
                        <StatusDot tone={apiStatus === 'ONLINE' ? 'ok' : apiStatus === 'CHECKING' ? 'idle' : 'warn'} label="النظام" value={apiStatus === 'ONLINE' ? 'متصل' : apiStatus === 'CHECKING' ? 'جارٍ الفحص' : 'تحقق'} />
                        <span aria-hidden="true" className="h-3.5 w-px bg-slate-200" />
                        <button
                            type="button"
                            onClick={() => { onOpenWhatsapp?.(); onClose?.(); }}
                            className="rounded-md px-1 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-slate-900"
                            title="إعدادات واتساب"
                        >
                            <StatusDot tone={whatsappTone} label="واتساب" value={whatsappLabel} />
                        </button>
                    </div>
                    <a
                        href="https://wa.me/966541993290"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex h-10 items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 text-sm font-bold text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-slate-900"
                    >
                        <Headphones size={16} aria-hidden="true" />
                        الدعم الفني
                    </a>
                </div>
            </aside>

            <UpgradeModal
                isOpen={upsellConfig.isOpen}
                onClose={() => setUpsellConfig({ ...upsellConfig, isOpen: false })}
                requiredPlan={upsellConfig.requiredPlan}
                featureName={upsellConfig.featureName}
                featureIcon={upsellConfig.icon}
            />
        </>
    );
};

export default Sidebar;
