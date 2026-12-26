import React, { useMemo, useState } from 'react';
import { MessageSquareText, Scissors, Search, Star, X } from 'lucide-react';

const PAGE_SIZE = 20;
const DAY = 24 * 60 * 60 * 1000;

const VIEWS = [
    { key: 'all', label: 'الكل' },
    { key: 'low', label: 'تحتاج اهتمام', hint: 'نجمة إلى 3 نجوم' },
    { key: 'high', label: 'راضون', hint: '4 و5 نجوم' },
    { key: 'comment', label: 'فيها تعليق' },
];
const PERIODS = [
    { key: 'all', label: 'كل الوقت' },
    { key: '7', label: 'آخر 7 أيام' },
    { key: '30', label: 'آخر 30 يوماً' },
    { key: '90', label: 'آخر 90 يوماً' },
];
const SORTS = [
    { key: 'newest', label: 'الأحدث أولاً' },
    { key: 'oldest', label: 'الأقدم أولاً' },
    { key: 'lowest', label: 'الأقل تقييماً أولاً' },
    { key: 'highest', label: 'الأعلى تقييماً أولاً' },
];

const average = (list) => (list.length ? list.reduce((sum, r) => sum + r.rating, 0) / list.length : 0);
const fmt = (n) => n.toLocaleString('en-US', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const formatDate = (value) => new Date(value).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', {
    year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
});

const Stars = ({ rating, size = 15 }) => (
    <span className="inline-flex gap-0.5" aria-label={`${rating} من 5`}>
        {[1, 2, 3, 4, 5].map((star) => (
            <Star key={star} size={size} className={rating >= star ? 'fill-amber-400 text-amber-400' : 'text-slate-200'} aria-hidden="true" />
        ))}
    </span>
);

const selectClass = 'h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-700 outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200';

const ReviewsTab = ({ reviews = [], isLoading }) => {
    const [view, setView] = useState('all');
    const [stars, setStars] = useState(null);
    const [barber, setBarber] = useState('all');
    const [period, setPeriod] = useState('all');
    const [sort, setSort] = useState('newest');
    const [query, setQuery] = useState('');
    const [visible, setVisible] = useState(PAGE_SIZE);
    // مرجع زمني ثابت لفترات الفرز (الصفحة تُفتح لدقائق، فلا حاجة لتحديثه)
    const [now] = useState(() => Date.now());

    // الإحصاءات والفرز على نفس الفترة والحلاق، حتى تتطابق الأرقام مع القائمة
    const scoped = useMemo(() => {
        const since = period === 'all' ? 0 : now - Number(period) * DAY;
        return reviews.filter((r) => (barber === 'all' || r.barberName === barber) && new Date(r.createdAt).getTime() >= since);
    }, [reviews, barber, period, now]);

    const barbers = useMemo(() => {
        const map = new Map();
        for (const r of reviews) {
            if (!r.barberName || r.barberName === 'غير محدد') continue;
            const entry = map.get(r.barberName) || [];
            entry.push(r);
            map.set(r.barberName, entry);
        }
        return [...map.entries()].map(([name, list]) => ({ name, count: list.length, avg: average(list) })).sort((a, b) => b.count - a.count);
    }, [reviews]);

    const distribution = useMemo(() => [5, 4, 3, 2, 1].map((value) => ({ value, count: scoped.filter((r) => r.rating === value).length })), [scoped]);

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        const list = scoped.filter((r) => {
            if (stars && r.rating !== stars) return false;
            if (view === 'low' && r.rating > 3) return false;
            if (view === 'high' && r.rating < 4) return false;
            if (view === 'comment' && !String(r.comment || '').trim()) return false;
            if (q && !`${r.customerName || ''} ${r.comment || ''}`.toLowerCase().includes(q)) return false;
            return true;
        });
        const time = (r) => new Date(r.createdAt).getTime();
        const sorters = {
            newest: (a, b) => time(b) - time(a),
            oldest: (a, b) => time(a) - time(b),
            lowest: (a, b) => a.rating - b.rating || time(b) - time(a),
            highest: (a, b) => b.rating - a.rating || time(b) - time(a),
        };
        return list.sort(sorters[sort]);
    }, [scoped, stars, view, query, sort]);

    const viewCounts = useMemo(() => ({
        all: scoped.length,
        low: scoped.filter((r) => r.rating <= 3).length,
        high: scoped.filter((r) => r.rating >= 4).length,
        comment: scoped.filter((r) => String(r.comment || '').trim()).length,
    }), [scoped]);

    const resetPage = () => setVisible(PAGE_SIZE);
    const hasFilters = view !== 'all' || stars || barber !== 'all' || period !== 'all' || query.trim() || sort !== 'newest';
    const clearAll = () => { setView('all'); setStars(null); setBarber('all'); setPeriod('all'); setSort('newest'); setQuery(''); resetPage(); };

    if (isLoading) {
        return <div className="animate-pulse p-10 text-center font-bold text-slate-400">جاري تحميل التقييمات...</div>;
    }

    if (!reviews.length) {
        return (
            <div className="flex flex-col items-center rounded-2xl border border-slate-100 bg-white p-16 text-center">
                <MessageSquareText size={42} className="mb-4 text-slate-300" />
                <h4 className="mb-1 text-lg font-black text-slate-600">لا توجد تقييمات بعد</h4>
                <p className="text-sm font-bold text-slate-400">تظهر آراء العملاء هنا بعد أن يقيّموا زيارتهم من رابط التقييم.</p>
            </div>
        );
    }

    const avg = average(scoped);
    const maxBar = Math.max(1, ...distribution.map((d) => d.count));

    return (
        <div className="space-y-5">
            {/* الملخص: المتوسط وتوزيع النجوم (الضغط على سطر يعرض تقييماته فقط) */}
            <section className="grid gap-4 rounded-2xl border border-slate-100 bg-white p-5 shadow-sm md:grid-cols-[220px_minmax(0,1fr)]">
                <div className="flex flex-col justify-center gap-1.5 border-slate-100 md:border-l md:pl-5">
                    <p className="text-xs font-bold text-slate-400">متوسط التقييم{period !== 'all' || barber !== 'all' ? ' للفترة المختارة' : ''}</p>
                    <p className="text-4xl font-black tabular-nums text-slate-900">{scoped.length ? fmt(avg) : '—'}</p>
                    <Stars rating={Math.round(avg)} size={18} />
                    <p className="text-xs font-bold text-slate-500">{scoped.length} تقييم</p>
                </div>
                <div className="space-y-1.5">
                    {distribution.map(({ value, count }) => {
                        const active = stars === value;
                        return (
                            <button
                                key={value}
                                type="button"
                                onClick={() => { setStars(active ? null : value); resetPage(); }}
                                aria-pressed={active}
                                disabled={!count && !active}
                                className={`grid w-full grid-cols-[56px_minmax(0,1fr)_40px] items-center gap-3 rounded-lg px-2 py-1.5 text-sm transition-colors disabled:cursor-default disabled:opacity-50 ${active ? 'bg-amber-50 ring-1 ring-amber-300' : 'hover:bg-slate-50'}`}
                            >
                                <span className="flex items-center gap-1 font-black text-slate-700 tabular-nums">{value} <Star size={13} className="fill-amber-400 text-amber-400" /></span>
                                <span className="h-2.5 overflow-hidden rounded-full bg-slate-100">
                                    <span className={`block h-full rounded-full ${value <= 3 ? 'bg-red-400' : 'bg-amber-400'}`} style={{ width: `${(count / maxBar) * 100}%` }} />
                                </span>
                                <span className="text-left text-xs font-bold tabular-nums text-slate-500">{count}</span>
                            </button>
                        );
                    })}
                </div>
            </section>

            {/* الحلاقون: متوسط كل حلاق، والضغط يحصر القائمة عليه */}
            {barbers.length > 1 && (
                <section className="flex gap-2 overflow-x-auto pb-1" aria-label="تقييمات الحلاقين">
                    {barbers.map((b) => {
                        const active = barber === b.name;
                        return (
                            <button
                                key={b.name}
                                type="button"
                                onClick={() => { setBarber(active ? 'all' : b.name); resetPage(); }}
                                aria-pressed={active}
                                className={`flex shrink-0 items-center gap-2 rounded-xl border px-3 py-2 text-sm font-bold transition-colors ${active ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'}`}
                            >
                                <Scissors size={14} className={active ? 'text-white/70' : 'text-slate-400'} />
                                {b.name}
                                <span className={`tabular-nums ${active ? 'text-amber-300' : b.avg < 4 ? 'text-red-600' : 'text-amber-600'}`}>{fmt(b.avg)} ★</span>
                                <span className={`text-xs ${active ? 'text-white/60' : 'text-slate-400'}`}>({b.count})</span>
                            </button>
                        );
                    })}
                </section>
            )}

            <section className="overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm">
                {/* أدوات الفرز */}
                <div className="space-y-3 border-b border-slate-100 p-4">
                    <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="نوع التقييمات">
                        {VIEWS.map((item) => {
                            const active = view === item.key;
                            return (
                                <button
                                    key={item.key}
                                    type="button"
                                    role="tab"
                                    aria-selected={active}
                                    title={item.hint}
                                    onClick={() => { setView(item.key); setStars(null); resetPage(); }}
                                    className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-black transition-colors ${active ? (item.key === 'low' ? 'bg-red-600 text-white' : 'bg-slate-900 text-white') : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                                >
                                    {item.label}
                                    <span className={`rounded-md px-1.5 text-xs tabular-nums ${active ? 'bg-white/20' : item.key === 'low' && viewCounts.low ? 'bg-red-100 text-red-700' : 'bg-white text-slate-500'}`}>{viewCounts[item.key]}</span>
                                </button>
                            );
                        })}
                    </div>
                    <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto]">
                        <label className="relative">
                            <span className="sr-only">بحث</span>
                            <Search size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                                type="search"
                                value={query}
                                onChange={(e) => { setQuery(e.target.value); resetPage(); }}
                                placeholder="ابحث باسم العميل أو كلمة في التعليق"
                                className={`${selectClass} w-full pr-9`}
                            />
                        </label>
                        <label>
                            <span className="sr-only">الحلاق</span>
                            <select value={barber} onChange={(e) => { setBarber(e.target.value); resetPage(); }} className={`${selectClass} w-full`}>
                                <option value="all">كل الحلاقين</option>
                                {barbers.map((b) => <option key={b.name} value={b.name}>{b.name}</option>)}
                            </select>
                        </label>
                        <label>
                            <span className="sr-only">الفترة</span>
                            <select value={period} onChange={(e) => { setPeriod(e.target.value); resetPage(); }} className={`${selectClass} w-full`}>
                                {PERIODS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
                            </select>
                        </label>
                        <label>
                            <span className="sr-only">الترتيب</span>
                            <select value={sort} onChange={(e) => setSort(e.target.value)} className={`${selectClass} w-full`}>
                                {SORTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                            </select>
                        </label>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-500">
                        <span>{filtered.length === scoped.length ? `${filtered.length} تقييم` : `${filtered.length} من ${scoped.length} تقييم`}{stars ? ` · ${stars} نجوم فقط` : ''}</span>
                        {hasFilters && (
                            <button type="button" onClick={clearAll} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-slate-600 hover:bg-slate-100">
                                <X size={13} /> مسح الفرز
                            </button>
                        )}
                    </div>
                </div>

                {filtered.length ? (
                    <ul className="divide-y divide-slate-100">
                        {filtered.slice(0, visible).map((review) => {
                            const low = review.rating <= 3;
                            const comment = String(review.comment || '').trim();
                            return (
                                <li key={review._id} className={`p-4 sm:px-5 ${low ? 'bg-red-50/30' : ''}`}>
                                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <h4 className="font-black text-slate-800">{review.customerName || 'عميل'}</h4>
                                            {review.barberName && review.barberName !== 'غير محدد' && (
                                                <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-500">
                                                    <Scissors size={11} /> {review.barberName}
                                                </span>
                                            )}
                                        </div>
                                        <Stars rating={review.rating} />
                                    </div>
                                    <p className="mt-0.5 text-xs font-bold text-slate-400">{formatDate(review.createdAt)}</p>
                                    {comment ? (
                                        <p className={`mt-2.5 rounded-xl px-3.5 py-2.5 text-sm font-bold leading-7 ${low ? 'bg-red-50 text-red-800' : 'bg-slate-50 text-slate-700'}`}>{comment}</p>
                                    ) : (
                                        <p className="mt-2 text-xs font-bold text-slate-400">بدون تعليق</p>
                                    )}
                                    {review.reply && (
                                        <div className="mt-2.5 rounded-xl border border-blue-100 bg-blue-50/60 px-3.5 py-2.5">
                                            <p className="mb-0.5 text-[11px] font-black text-blue-600">رد الإدارة</p>
                                            <p className="text-sm font-bold text-blue-900">{review.reply}</p>
                                        </div>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                ) : (
                    <div className="p-12 text-center">
                        <p className="font-black text-slate-600">لا توجد تقييمات تطابق هذا الفرز</p>
                        <button type="button" onClick={clearAll} className="mt-3 rounded-xl bg-slate-100 px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-200">عرض كل التقييمات</button>
                    </div>
                )}

                {filtered.length > visible && (
                    <div className="border-t border-slate-100 p-4 text-center">
                        <button type="button" onClick={() => setVisible((v) => v + PAGE_SIZE)} className="rounded-xl bg-slate-100 px-5 py-2.5 text-sm font-black text-slate-700 hover:bg-slate-200">
                            عرض المزيد ({filtered.length - visible} متبقية)
                        </button>
                    </div>
                )}
            </section>
        </div>
    );
};

export default ReviewsTab;
