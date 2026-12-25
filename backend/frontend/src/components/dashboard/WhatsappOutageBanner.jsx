import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Send, WifiOff, X } from 'lucide-react';
import API from '../../services/api';

const POLL_MS = 5 * 60 * 1000;
const DISMISS_KEY = 'miqass:whatsapp-outage-resend-dismissed';

const sinceText = (value) => {
    const minutes = Math.max(1, Math.round((Date.now() - new Date(value).getTime()) / 60000));
    if (minutes < 60) return `منذ ${minutes} دقيقة`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `منذ ${hours} ساعة`;
    const days = Math.round(hours / 24);
    return days === 1 ? 'منذ يوم' : days === 2 ? 'منذ يومين' : `منذ ${days} أيام`;
};

// تنبيه أعلى لوحة التحكم: رقم واتساب الصالون غير متصل، أو رسائل لم تصل أثناء الانقطاع وتنتظر إعادة الإرسال
const WhatsappOutageBanner = ({ onOpenWhatsapp }) => {
    const [outage, setOutage] = useState(null);
    const [sending, setSending] = useState(false);
    const [result, setResult] = useState('');
    const [dismissed, setDismissed] = useState(() => {
        try { return sessionStorage.getItem(DISMISS_KEY) === '1'; } catch { return false; }
    });

    const load = useCallback(() => {
        API.get('/whatsapp/outage').then((res) => setOutage(res.data)).catch(() => {});
    }, []);

    useEffect(() => {
        load();
        const timer = setInterval(load, POLL_MS);
        return () => clearInterval(timer);
    }, [load]);

    const resend = async () => {
        setSending(true);
        setResult('');
        try {
            const res = await API.post('/whatsapp/outage/resend');
            setResult(res.data.queued ? `أُضيفت ${res.data.queued} رسالة لطابور الإرسال. تابعها من سجل الرسائل.` : 'لا توجد رسائل تحتاج إعادة إرسال.');
            setOutage((prev) => ({ ...prev, resendable: 0 }));
        } catch (err) {
            setResult(err.response?.data?.message || 'تعذر إعادة الإرسال. حاول مرة أخرى.');
            load();
        } finally {
            setSending(false);
        }
    };

    const hide = () => {
        try { sessionStorage.setItem(DISMISS_KEY, '1'); } catch { /* تجاهل */ }
        setDismissed(true);
    };

    if (result) {
        return (
            <div role="status" className="mb-4 flex items-start justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-800">
                <span>{result}</span>
                <button type="button" onClick={() => setResult('')} className="shrink-0 rounded-lg p-1 hover:bg-emerald-100" aria-label="إغلاق"><X size={16} /></button>
            </div>
        );
    }

    if (outage?.disconnectedAt) {
        return (
            <div role="alert" className="mb-4 flex flex-col gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                    <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-700"><WifiOff size={18} /></span>
                    <div>
                        <p className="text-sm font-black text-red-900">رقم واتساب الصالون غير متصل {sinceText(outage.disconnectedAt)}</p>
                        <p className="mt-0.5 text-xs font-bold leading-6 text-red-800">
                            رسائل التأكيد والتذكير والتقييم لا تصل لعملائك، والحملات متوقفة. تأكد أن جوال الصالون متصل بالإنترنت ثم أعد الربط.
                        </p>
                    </div>
                </div>
                <button type="button" onClick={onOpenWhatsapp} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-red-700 px-4 py-2.5 text-sm font-black text-white hover:bg-red-800">
                    <RefreshCw size={16} /> إعادة الربط
                </button>
            </div>
        );
    }

    if (outage?.resendable > 0 && !dismissed) {
        return (
            <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <p className="text-sm font-black text-amber-900">{outage.resendable} رسالة لم تصل لعملائك أثناء انقطاع واتساب</p>
                    <p className="mt-0.5 text-xs font-bold leading-6 text-amber-800">تأكيدات وإلغاءات آخر يومين وطلبات تقييم آخر أسبوع. التذكيرات لا تُعاد لأن مواعيدها مضت.</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                    <button type="button" onClick={resend} disabled={sending} className="inline-flex items-center gap-2 rounded-xl bg-amber-700 px-4 py-2.5 text-sm font-black text-white hover:bg-amber-800 disabled:opacity-60">
                        <Send size={16} /> {sending ? 'جارٍ الإرسال…' : 'إعادة إرسالها'}
                    </button>
                    <button type="button" onClick={hide} className="rounded-xl px-3 py-2.5 text-sm font-bold text-amber-800 hover:bg-amber-100">لاحقاً</button>
                </div>
            </div>
        );
    }

    return null;
};

export default WhatsappOutageBanner;
