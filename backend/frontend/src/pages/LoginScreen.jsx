import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import API from '../services/api';
import AuthShell, { Field, Notice, PasswordInput, SubmitButton, TextLink } from '../components/auth/AuthShell';
import { AUTH_COLORS as C, HEADING_FONT, inputClass, inputStyle } from '../components/auth/authTheme';

const LoginAside = () => (
    <div className="max-w-sm">
        <p className="text-[1.6rem] font-bold leading-[1.6]" style={{ fontFamily: HEADING_FONT }}>
            مواعيد اليوم، والكاشير، وعملاؤك في مكان واحد.
        </p>
        <p className="mt-4 text-sm leading-7 text-white/70">
            سجّل الدخول لمتابعة صالونك من الجوال أو من جهاز الاستقبال.
        </p>
    </div>
);

const LoginScreen = () => {
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState('');
    const navigate = useNavigate();

    const handleLogin = async (event) => {
        event.preventDefault();
        setIsLoading(true);
        setError('');

        try {
            const response = await API.post('/auth/login', { email, password });
            localStorage.setItem('token', response.data.token);
            navigate('/dashboard');
        } catch (err) {
            setError(err.response?.data?.message || 'تعذر تسجيل الدخول. تحقق من الاتصال وحاول مرة أخرى.');
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <AuthShell
            title="تسجيل الدخول"
            subtitle="أدخل البريد وكلمة المرور الخاصين بحساب الصالون."
            aside={<LoginAside />}
            footer={<>ليس لديك حساب؟ <TextLink to="/register">أنشئ حساباً مجانياً</TextLink></>}
        >
            {error && <Notice>{error}</Notice>}

            <form onSubmit={handleLogin} className="space-y-5">
                <Field label="البريد الإلكتروني" htmlFor="login-email">
                    <input
                        id="login-email"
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

                <div>
                    <div className="mb-1.5 flex items-baseline justify-between gap-3">
                        <label htmlFor="login-password" className="text-sm font-semibold">كلمة المرور</label>
                        <Link to="/forgot-password" className="text-xs font-medium underline-offset-4 hover:underline" style={{ color: C.muted }}>
                            نسيت كلمة المرور؟
                        </Link>
                    </div>
                    <PasswordInput id="login-password" value={password} onChange={(event) => setPassword(event.target.value)} />
                </div>

                <div className="pt-1">
                    <SubmitButton loading={isLoading} loadingText="جارٍ التحقق…">تسجيل الدخول</SubmitButton>
                </div>
            </form>
        </AuthShell>
    );
};

export default LoginScreen;
