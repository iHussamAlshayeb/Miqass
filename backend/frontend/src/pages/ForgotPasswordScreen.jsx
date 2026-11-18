import React, { useState } from 'react';
import API from '../services/api';
import AuthShell, { Field, Notice, SubmitButton, TextLink } from '../components/auth/AuthShell';
import { HEADING_FONT, inputClass, inputStyle } from '../components/auth/authTheme';

const ForgotPasswordScreen = () => {
    const [email, setEmail] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');

    const handleSubmit = async (event) => {
        event.preventDefault();
        setIsLoading(true);
        setMessage('');
        setError('');

        try {
            const res = await API.post('/auth/forgot-password', { email });
            setMessage(res.data.message);
        } catch (err) {
            setError(err.response?.data?.message || 'تعذر إرسال الرابط. حاول مرة أخرى بعد قليل.');
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <AuthShell
            title="استعادة كلمة المرور"
            subtitle="اكتب البريد المسجّل في حساب الصالون، وسنرسل إليه رابطاً لتعيين كلمة مرور جديدة."
            aside={<p className="max-w-sm text-[1.6rem] font-bold leading-[1.6]" style={{ fontFamily: HEADING_FONT }}>الرابط يصلك على بريدك ويعمل لمدة ساعة.</p>}
            footer={<>تذكرت كلمة المرور؟ <TextLink to="/login">العودة لتسجيل الدخول</TextLink></>}
        >
            {message && <Notice tone="success">{message}</Notice>}
            {error && <Notice>{error}</Notice>}

            {!message && (
                <form onSubmit={handleSubmit} className="space-y-5">
                    <Field label="البريد الإلكتروني" htmlFor="forgot-email">
                        <input
                            id="forgot-email"
                            type="email"
                            required
                            autoComplete="email"
                            inputMode="email"
                            value={email}
                            onChange={(event) => setEmail(event.target.value)}
                            className={`${inputClass} text-left`}
                            style={inputStyle}
                            placeholder="name@salon.com"
                            dir="ltr"
                        />
                    </Field>
                    <SubmitButton loading={isLoading} loadingText="جارٍ الإرسال…">إرسال رابط الاستعادة</SubmitButton>
                </form>
            )}
        </AuthShell>
    );
};

export default ForgotPasswordScreen;
