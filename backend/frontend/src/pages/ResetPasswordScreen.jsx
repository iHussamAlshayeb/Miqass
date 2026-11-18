import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import API from '../services/api';
import AuthShell, { Field, Notice, PasswordInput, SubmitButton, TextLink } from '../components/auth/AuthShell';
import { HEADING_FONT } from '../components/auth/authTheme';

const ResetPasswordScreen = () => {
    const { token } = useParams();
    const navigate = useNavigate();

    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState('');
    const [done, setDone] = useState(false);

    const handleSubmit = async (event) => {
        event.preventDefault();

        if (newPassword.length < 8) {
            setError('كلمة المرور يجب أن تكون 8 أحرف على الأقل.');
            return;
        }

        if (newPassword !== confirmPassword) {
            setError('كلمتا المرور غير متطابقتين.');
            return;
        }

        setIsLoading(true);
        setError('');

        try {
            await API.post(`/auth/reset-password/${token}`, { newPassword });
            setDone(true);
            setTimeout(() => navigate('/login'), 1800);
        } catch (err) {
            setError(err.response?.data?.message || 'الرابط غير صالح أو انتهت صلاحيته. اطلب رابطاً جديداً.');
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <AuthShell
            title="كلمة مرور جديدة"
            subtitle="اختر كلمة مرور من 8 أحرف على الأقل."
            aside={<p className="max-w-sm text-[1.6rem] font-bold leading-[1.6]" style={{ fontFamily: HEADING_FONT }}>بعد الحفظ تدخل بكلمة المرور الجديدة مباشرة.</p>}
            footer={<>انتهت صلاحية الرابط؟ <TextLink to="/forgot-password">اطلب رابطاً جديداً</TextLink></>}
        >
            {done && <Notice tone="success">تم حفظ كلمة المرور. جارٍ تحويلك لتسجيل الدخول…</Notice>}
            {error && <Notice>{error}</Notice>}

            {!done && (
                <form onSubmit={handleSubmit} className="space-y-5">
                    <Field label="كلمة المرور الجديدة" htmlFor="reset-new">
                        <PasswordInput id="reset-new" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} autoComplete="new-password" minLength={8} />
                    </Field>
                    <Field label="تأكيد كلمة المرور" htmlFor="reset-confirm">
                        <PasswordInput id="reset-confirm" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} autoComplete="new-password" minLength={8} />
                    </Field>
                    <SubmitButton loading={isLoading} loadingText="جارٍ الحفظ…">حفظ كلمة المرور</SubmitButton>
                </form>
            )}
        </AuthShell>
    );
};

export default ResetPasswordScreen;
