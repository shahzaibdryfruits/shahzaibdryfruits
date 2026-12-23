import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { useAuth } from "../context/AuthContext.jsx";
import { useApp } from "../context/AppContext.jsx";
import { mapAuthError } from "../services/authService.js";
import { Mail, Lock, Globe, Wifi, WifiOff, Eye, EyeOff, ShoppingBasket } from "lucide-react";

function Login() {
 const { t, setLanguage, language, isOnline, storeInfo } = useApp();
 const { login, profile, authLoading } = useAuth();
 const navigate = useNavigate();
 const [email, setEmail] = useState("");
 const [password, setPassword] = useState("");
 const [rememberMe, setRememberMe] = useState(false);
 const [showPassword, setShowPassword] = useState(false);
 const [error, setError] = useState("");
 const [loading, setLoading] = useState(false);
 const [forgotSent, setForgotSent] = useState(false);

 useEffect(() => {
 if (authLoading || !profile) return;
 if (profile.role === "admin") {
 navigate("/admin/dashboard", { replace: true });
 } else if (profile.role === "employee") {
 navigate("/employee/pos", { replace: true });
 }
 }, [authLoading, profile, navigate]);

 const handleLogin = async (e) => {
 e.preventDefault();
 setError("");
 setLoading(true);

 try {
 const role = await login(email, password);
 if (role === "admin") {
 navigate("/admin/dashboard", { replace: true });
 } else if (role === "employee") {
 navigate("/employee/pos", { replace: true });
 } else {
 setError("Unauthorized account");
 }
 } catch (err) {
 const message = err instanceof Error ? err.message : mapAuthError(err);
 setError(message === "Unauthorized account" ? "Unauthorized account" : message);
 } finally {
 setLoading(false);
 }
 };

 const handleForgot = (e) => {
 e.preventDefault();
 if (!email) {
 setError("Enter your email address first.");
 return;
 }
 setForgotSent(true);
 setTimeout(() => setForgotSent(false), 4000);
 };

 if (authLoading) {
 return (
 <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-green-50 via-white to-emerald-50">
 <div className="flex flex-col items-center gap-3">
 <svg className="animate-spin h-8 w-8 text-green-600" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
 <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
 <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
 </svg>
 <p className="text-sm text-gray-500">Loading session...</p>
 </div>
 </div>
 );
 }

 return (
 <div className="min-h-screen bg-gradient-to-br from-green-50 via-white to-emerald-50 flex flex-col">
 <header className="flex items-center justify-between px-6 py-4">
 <div className="flex items-center gap-2.5">
 <div className="w-9 h-9 bg-green-600 rounded-xl flex items-center justify-center shadow-sm">
 <ShoppingBasket size={20} className="text-white" />
 </div>
 <span className="font-bold text-green-800 text-base">{storeInfo.name}</span>
 </div>
 <div className="flex items-center gap-3">
 <span
 className={`hidden sm:flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-full ${isOnline ? "bg-green-100 text-green-700" : "bg-red-100 text-red-500"}`}
 >
 {isOnline ? <Wifi size={12} /> : <WifiOff size={12} />}
 {isOnline ? t("online") : t("offline")}
 </span>
 <button
 onClick={() => setLanguage(language === "en" ? "ur" : "en")}
 className="flex items-center gap-1.5 border border-gray-200 bg-white hover:bg-gray-50 rounded-xl px-3 py-2 text-sm font-medium text-gray-600 shadow-sm transition-colors"
 >
 <Globe size={15} className="text-green-600" />
 {language === "en" ? "اردو" : "English"}
 </button>
 </div>
 </header>

 <div className="flex-1 flex items-center justify-center px-4 pb-8">
 <div className="w-full max-w-sm">
 <div className="text-center mb-8">
 <div className="inline-flex items-center justify-center w-16 h-16 bg-green-600 rounded-2xl shadow-lg mb-4">
 <ShoppingBasket size={32} className="text-white" />
 </div>
 <h1 className="text-2xl font-bold text-gray-900">Welcome back</h1>
 <p className="text-gray-500 mt-1 text-sm">{storeInfo.name} — Staff Portal</p>
 </div>

 <div className="bg-white rounded-3xl shadow-xl border border-gray-100 p-7">
 <form onSubmit={handleLogin} className="space-y-4">
 <div>
 <label className="block text-sm font-semibold text-gray-700 mb-1.5">Email Address</label>
 <div className="relative">
 <Mail size={17} className="absolute start-3.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
 <input
 type="email"
 value={email}
 onChange={(e) => setEmail(e.target.value)}
 className="w-full ps-10 pe-4 py-3 border border-gray-200 rounded-xl focus:border-green-500 focus:ring-2 focus:ring-green-100 focus:outline-none transition-all bg-gray-50 focus:bg-white text-sm"
 placeholder="your@email.com"
 autoComplete="email"
 required
 />
 </div>
 </div>

 <div>
 <div className="flex items-center justify-between mb-1.5">
 <label className="block text-sm font-semibold text-gray-700">{t("password")}</label>
 <button type="button" onClick={handleForgot} className="text-xs text-green-600 hover:text-green-700 font-medium hover:underline">
 Forgot Password?
 </button>
 </div>
 <div className="relative">
 <Lock size={17} className="absolute start-3.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
 <input
 type={showPassword ? "text" : "password"}
 value={password}
 onChange={(e) => setPassword(e.target.value)}
 className="w-full px-10 py-3 border border-gray-200 rounded-xl focus:border-green-500 focus:ring-2 focus:ring-green-100 focus:outline-none transition-all bg-gray-50 focus:bg-white text-sm"
 placeholder="••••••••"
 autoComplete="current-password"
 required
 />
 <button
 type="button"
 onClick={() => setShowPassword(!showPassword)}
 className="absolute end-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
 >
 {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
 </button>
 </div>
 </div>

 <label className="flex items-center gap-2.5 cursor-pointer select-none">
 <div
 onClick={() => setRememberMe(!rememberMe)}
 className={`w-5 h-5 rounded-md border-2 flex items-center justify-center transition-all cursor-pointer flex-shrink-0 ${rememberMe ? "bg-green-600 border-green-600" : "border-gray-300"}`}
 >
 {rememberMe && (
 <svg width="11" height="9" viewBox="0 0 11 9" fill="none">
 <path d="M1 4L4 7L10 1" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
 </svg>
 )}
 </div>
 <span className="text-sm text-gray-600">{t("rememberMe")}</span>
 </label>

 {error && (
 <div className="bg-red-50 border border-red-200 text-red-600 rounded-xl px-4 py-3 text-sm">{error}</div>
 )}

 {forgotSent && (
 <div className="bg-green-50 border border-green-200 text-green-700 rounded-xl px-4 py-3 text-sm">
 Password reset link sent to {email}
 </div>
 )}

 <button
 type="submit"
 disabled={loading}
 className="w-full bg-green-600 hover:bg-green-700 active:bg-green-800 disabled:bg-green-400 text-white py-3.5 rounded-xl font-bold transition-all shadow-md hover:shadow-lg text-sm mt-2 flex items-center justify-center gap-2"
 >
 {loading ? (
 <>
 <svg className="animate-spin h-4 w-4 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
 <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
 <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
 </svg>
 Signing in...
 </>
 ) : (
 t("login")
 )}
 </button>
 </form>
 </div>

 
 </div>
 </div>
 </div>
 );
}

export { Login };
