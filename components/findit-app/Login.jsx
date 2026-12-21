"use client";

import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { ArrowRight, User, Store, X, AlertTriangle } from "lucide-react";
import { Logo, Field } from "./shared";
import { IconButton } from "./sharedMotion";
import { api } from "./api";
import { getPendingReferralCode, clearPendingReferralCode } from "./referral";
import { useBusinessNameTakenWarning } from "./useBusinessNameCheck";
import OtpInput from "./OtpInput";
import { DURATION, EASE, SPRING_BOUNCY, press, wiggleIn } from "./motion";

// Login is an auth screen (Group B) — the logo and role-selector chips get
// a livelier scale-only pop for personality, but every submit action below
// (log in, create account, verify code, reset password) keeps its plain
// press feedback untouched, same reasoning as this session's Checkout.jsx
// edits.
const bouncyPress = { whileTap: { scale: 0.95 }, transition: SPRING_BOUNCY };

function formatMMSS(totalSeconds) {
  const s = Math.max(0, totalSeconds);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

export default function Login({ onDone, showToast, initialMode = "login", onDismiss }) {
  const [mode, setMode] = useState(initialMode); // login | signup | reset
  const [step, setStep] = useState("form"); // form | code | newPassword
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [name, setName] = useState("");
  const [role, setRole] = useState("buyer");
  const [businessName, setBusinessName] = useState("");
  const businessNameTaken = useBusinessNameTakenWarning(businessName, {
    skip: !(mode === "signup" && role === "seller"),
  });
  const [email, setEmail] = useState("");
  // Reset mode only — lets "phone" (the same single field reset's form
  // reuses) hold an email instead, as a backup when SMS isn't available
  // (see app/api/auth/send-otp/route.ts). Cleared on toggle so a half-typed
  // phone/email never gets sent as the other kind by mistake.
  const [resetUseEmail, setResetUseEmail] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [resending, setResending] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [newPassword, setNewPassword] = useState("");
  const [newPasswordConfirm, setNewPasswordConfirm] = useState("");
  const [expiresAt, setExpiresAt] = useState(null);
  const [resendAvailableAt, setResendAvailableAt] = useState(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (step !== "code") return;
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [step]);

  const secondsLeft = expiresAt ? Math.max(0, Math.round((expiresAt - now) / 1000)) : 0;
  const resendSecondsLeft = resendAvailableAt ? Math.max(0, Math.round((resendAvailableAt - now) / 1000)) : 0;
  const codeExpired = step === "code" && expiresAt !== null && secondsLeft <= 0;
  // Only reset mode ever sends an email instead of a phone — see api.js's
  // identifierType param.
  const identifierType = mode === "reset" && resetUseEmail ? "email" : "phone";
  const resetIdentifierValid = resetUseEmail ? phone.trim().includes("@") : phone.trim().length >= 10;

  const applyOtpTimers = (otpResult) => {
    const expiresIn = otpResult?.expiresIn ?? 600;
    const resendIn = otpResult?.resendAvailableIn ?? 60;
    setExpiresAt(Date.now() + expiresIn * 1000);
    setResendAvailableAt(Date.now() + resendIn * 1000);
  };

  // Signup's real minimum is enforced server-side (app/api/auth/signup/route.ts,
  // 8+ characters) — matching it here means a too-short password gets caught
  // before the OTP step, not after a real SMS was already sent and verified.
  // Login keeps its looser bar: an existing account could in principle have
  // been created before this rule, and this is a login attempt, not a place
  // to newly enforce a password policy.
  const passwordMinLength = mode === "signup" ? 8 : 4;
  const valid =
    phone.trim().length >= 10 &&
    password.length >= passwordMinLength &&
    (mode === "login" || (name.trim() && (role === "buyer" || businessName.trim())));

  const doSignup = async () => {
    const referralCode = getPendingReferralCode() || undefined;
    const user = await api.signup({ phone, password, name, role, businessName, email: email.trim() || undefined, referralCode });
    // One attribution attempt per code per device, win or lose (an unknown
    // or self-referencing code is a silent no-op server-side) — see
    // components/findit-app/referral.js.
    clearPendingReferralCode();
    return user;
  };

  const submit = async () => {
    if (!valid || loading) return;
    setLoading(true);
    setError(null);
    try {
      if (mode === "login") {
        onDone(await api.login({ phone, password }));
        return;
      }
      // Signup: try to send a verification code first. If phone
      // verification isn't enabled yet, this returns { enabled: false }
      // and we fall straight through to creating the account as before.
      const otpResult = await api.sendOtp(phone);
      if (otpResult.enabled === false) {
        onDone(await doSignup());
        return;
      }
      applyOtpTimers(otpResult);
      setStep("code");
    } catch (err) {
      setError(err.message || "Something went wrong — try again.");
    } finally {
      setLoading(false);
    }
  };

  const verifyCode = async () => {
    if (!/^\d{6}$/.test(otpCode) || loading || codeExpired) return;
    setLoading(true);
    setError(null);
    try {
      try {
        await api.verifyOtp(phone, otpCode.trim(), mode === "reset" ? "reset" : "signup", identifierType);
      } catch (err) {
        // Clear the boxes so the next attempt starts from a clean field rather
        // than leaving the rejected digits in place for the user to delete.
        // Only on a rejected code: if the code was accepted and signup then
        // failed, wiping it would leave the user unable to retry.
        setOtpCode("");
        throw err;
      }
      if (mode === "reset") {
        setStep("newPassword");
      } else {
        onDone(await doSignup());
      }
    } catch (err) {
      setError(err.message || "Something went wrong — try again.");
    } finally {
      setLoading(false);
    }
  };

  const resendCode = async () => {
    if (resending || resendSecondsLeft > 0) return;
    setResending(true);
    setError(null);
    try {
      const otpResult = await api.resendOtp(phone, mode === "reset" ? "reset" : "signup", identifierType);
      applyOtpTimers(otpResult);
      setOtpCode("");
      showToast?.("Code resent.", "success");
    } catch (err) {
      // A cooldown rejection carries retryAfter — sync the timer to it
      // rather than just showing an error, so the button reflects reality
      // even if the client's own countdown drifted from the server's.
      if (typeof err.retryAfter === "number") {
        setResendAvailableAt(Date.now() + err.retryAfter * 1000);
      }
      setError(err.message || "Couldn't resend the code — try again.");
    } finally {
      setResending(false);
    }
  };

  const sendResetCode = async () => {
    if (!resetIdentifierValid || loading) return;
    setLoading(true);
    setError(null);
    try {
      const otpResult = await api.sendOtp(phone, "reset", identifierType);
      if (otpResult.enabled === false) {
        showToast?.(
          resetUseEmail
            ? "Email reset isn't available yet — try your phone number instead."
            : "Password reset isn't available yet — contact support.",
          "error"
        );
        if (!resetUseEmail) setMode("login");
        return;
      }
      applyOtpTimers(otpResult);
      setStep("code");
    } catch (err) {
      setError(err.message || "Something went wrong — try again.");
    } finally {
      setLoading(false);
    }
  };

  const submitNewPassword = async () => {
    // Matches resetPasswordForPhone's own 8-character minimum (lib/auth.ts) —
    // same reasoning as signup's passwordMinLength above.
    if (newPassword.length < 8 || newPassword !== newPasswordConfirm || loading) return;
    setLoading(true);
    setError(null);
    try {
      await api.resetPassword(phone, newPassword, identifierType);
      showToast?.("Password updated — log in with your new password.", "success");
      setMode("login");
      setStep("form");
      setPassword("");
      // Login's own phone field reuses this same state — an email left over
      // from reset-by-email would silently break login, so only clear it in
      // that case; reset-by-phone keeps its nice "already filled in" login.
      if (resetUseEmail) setPhone("");
      setNewPassword("");
      setNewPasswordConfirm("");
      setOtpCode("");
      setResetUseEmail(false);
    } catch (err) {
      setError(err.message || "Something went wrong — try again.");
    } finally {
      setLoading(false);
    }
  };

  let stepContent;
  if (mode === "reset" && step === "form") {
    stepContent = (
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: DURATION.base, ease: EASE }}
        className="fixed inset-0 z-50 bg-[#FAFAFF] flex flex-col px-6 pt-10 pb-8 overflow-y-auto"
      >
        <div className="flex flex-col items-center mb-8">
          <motion.div initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} transition={SPRING_BOUNCY}>
            <Logo size={44} />
          </motion.div>
          <h1 className="text-[22px] font-bold text-[#1E1B4B] mt-4" style={{ fontFamily: "var(--font-fraunces), Fraunces, serif" }}>
            Reset your password
          </h1>
          <p className="text-[13px] text-[#6B6483] mt-1 text-center">
            {resetUseEmail
              ? "Enter your account's email and we'll send you a code."
              : "Enter your phone number and we'll send you a code."}
          </p>
        </div>

        <Field label={resetUseEmail ? "Email address" : "Phone number"}>
          <input
            type={resetUseEmail ? "email" : "tel"}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder={resetUseEmail ? "you@gmail.com" : "080X XXX XXXX"}
            className="input"
          />
        </Field>

        <motion.button
          type="button"
          onClick={() => { setResetUseEmail((v) => !v); setPhone(""); setError(null); }}
          {...bouncyPress}
          className="text-center text-[12px] font-semibold text-[#7C3AED] mt-3"
        >
          {resetUseEmail ? "Use phone number instead" : "No access to your phone? Use email instead"}
        </motion.button>

        <AnimatePresence>
          {error && (
            <motion.p
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: DURATION.fast, ease: EASE }}
              className="text-[12px] text-[#E64980] mt-3"
            >
              {error}
            </motion.p>
          )}
        </AnimatePresence>

        <motion.button
          onClick={sendResetCode}
          disabled={!resetIdentifierValid || loading}
          {...press}
          className={`w-full text-white text-[14px] font-semibold py-3.5 rounded-xl flex items-center justify-center gap-2 mt-6 mb-4 ${
            !resetIdentifierValid || loading ? "opacity-40" : "shadow-lg shadow-[#7C3AED]/25"
          }`}
          style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
        >
          {loading ? "Sending…" : "Send code"}
          {!loading && <ArrowRight size={16} />}
        </motion.button>

        <motion.button
          type="button"
          onClick={() => { setMode("login"); setError(null); setResetUseEmail(false); setPhone(""); }}
          {...bouncyPress}
          className="text-center text-[13px] font-semibold text-[#7C3AED] mt-auto"
        >
          ← Back to log in
        </motion.button>

        <style>{`.input{width:100%;background:white;border:1px solid #ECE9F7;border-radius:10px;padding:11px 13px;font-size:13px;color:#1E1B4B;outline:none} .input:focus{border-color:#7C3AED}`}</style>
      </motion.div>
    );
  } else if (mode === "reset" && step === "newPassword") {
    const validNewPassword = newPassword.length >= 8 && newPassword === newPasswordConfirm;
    stepContent = (
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: DURATION.base, ease: EASE }}
        className="fixed inset-0 z-50 bg-[#FAFAFF] flex flex-col px-6 pt-10 pb-8 overflow-y-auto"
      >
        <div className="flex flex-col items-center mb-8">
          <motion.div initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} transition={SPRING_BOUNCY}>
            <Logo size={44} />
          </motion.div>
          <h1 className="text-[22px] font-bold text-[#1E1B4B] mt-4" style={{ fontFamily: "var(--font-fraunces), Fraunces, serif" }}>
            Choose a new password
          </h1>
          <p className="text-[13px] text-[#6B6483] mt-1 text-center">
            {resetUseEmail ? "Your email is verified." : "Your phone number is verified."}
          </p>
        </div>

        <div className="space-y-4">
          <Field label="New password">
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="At least 8 characters"
              className="input"
            />
          </Field>
          <Field label="Confirm new password">
            <input
              type="password"
              value={newPasswordConfirm}
              onChange={(e) => setNewPasswordConfirm(e.target.value)}
              className="input"
            />
          </Field>
        </div>

        <AnimatePresence>
          {newPassword && newPasswordConfirm && newPassword !== newPasswordConfirm && (
            <motion.p
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: DURATION.fast, ease: EASE }}
              className="text-[12px] text-[#E64980] mt-3"
            >
              Passwords don't match.
            </motion.p>
          )}
        </AnimatePresence>
        <AnimatePresence>
          {error && (
            <motion.p
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: DURATION.fast, ease: EASE }}
              className="text-[12px] text-[#E64980] mt-3"
            >
              {error}
            </motion.p>
          )}
        </AnimatePresence>

        <motion.button
          onClick={submitNewPassword}
          disabled={!validNewPassword || loading}
          {...press}
          className={`w-full text-white text-[14px] font-semibold py-3.5 rounded-xl flex items-center justify-center gap-2 mt-6 ${
            !validNewPassword || loading ? "opacity-40" : "shadow-lg shadow-[#7C3AED]/25"
          }`}
          style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
        >
          {loading ? "Saving…" : "Reset password"}
          {!loading && <ArrowRight size={16} />}
        </motion.button>

        <style>{`.input{width:100%;background:white;border:1px solid #ECE9F7;border-radius:10px;padding:11px 13px;font-size:13px;color:#1E1B4B;outline:none} .input:focus{border-color:#7C3AED}`}</style>
      </motion.div>
    );
  } else if (step === "code") {
    const maskedIdentifier =
      mode === "reset" && resetUseEmail
        ? (() => {
            const at = phone.indexOf("@");
            if (at <= 1) return phone;
            return `${phone.slice(0, 2)}${"•".repeat(Math.max(1, at - 2))}${phone.slice(at)}`;
          })()
        : phone.length > 4
        ? `${phone.slice(0, -4).replace(/./g, "•")}${phone.slice(-4)}`
        : phone;
    stepContent = (
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: DURATION.base, ease: EASE }}
        className="fixed inset-0 z-50 bg-[#FAFAFF] flex flex-col px-6 pt-10 pb-8 overflow-y-auto"
      >
        <div className="flex flex-col items-center mb-8">
          <motion.div initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} transition={SPRING_BOUNCY}>
            <Logo size={44} />
          </motion.div>
          <h1 className="text-[22px] font-bold text-[#1E1B4B] mt-4" style={{ fontFamily: "var(--font-fraunces), Fraunces, serif" }}>
            {mode === "reset" && resetUseEmail ? "Verify your email" : "Verify your phone"}
          </h1>
          <p className="text-[13px] text-[#6B6483] mt-1 text-center">
            We sent a 6-digit code to {maskedIdentifier}.
          </p>
        </div>

        <OtpInput value={otpCode} onChange={setOtpCode} disabled={loading || codeExpired} />

        <p className={`text-center text-[12px] mt-4 ${codeExpired ? "text-[#E64980] font-medium" : "text-[#8A8372]"}`}>
          {codeExpired ? "This code has expired. Please request a new one." : `Code expires in ${formatMMSS(secondsLeft)}`}
        </p>

        <AnimatePresence>
          {error && (
            <motion.p
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: DURATION.fast, ease: EASE }}
              className="text-[12px] text-[#E64980] text-center mt-3"
            >
              {error}
            </motion.p>
          )}
        </AnimatePresence>

        <div className="text-center mt-3 mb-6">
          {resendSecondsLeft > 0 ? (
            <span className="text-[12px] text-[#8A8372]">Resend available in {formatMMSS(resendSecondsLeft)}</span>
          ) : (
            <motion.button
              type="button"
              onClick={resendCode}
              disabled={resending}
              {...press}
              className="text-[12px] font-semibold text-[#7C3AED] disabled:opacity-40"
            >
              {resending ? "Resending…" : "Resend code"}
            </motion.button>
          )}
        </div>

        <motion.button
          onClick={verifyCode}
          disabled={!/^\d{6}$/.test(otpCode) || loading || codeExpired}
          {...press}
          className={`w-full text-white text-[14px] font-semibold py-3.5 rounded-xl flex items-center justify-center gap-2 mb-4 ${
            !/^\d{6}$/.test(otpCode) || loading || codeExpired ? "opacity-40" : "shadow-lg shadow-[#7C3AED]/25"
          }`}
          style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
        >
          {loading ? "Verifying…" : mode === "reset" ? "Verify code" : "Verify & create account"}
          {!loading && <ArrowRight size={16} />}
        </motion.button>

        <motion.button
          type="button"
          onClick={() => { setStep("form"); setOtpCode(""); setError(null); setExpiresAt(null); setResendAvailableAt(null); }}
          {...bouncyPress}
          className="text-center text-[13px] font-semibold text-[#7C3AED] mt-auto"
        >
          ← {mode === "reset" && resetUseEmail ? "Change email" : "Change phone number"}
        </motion.button>

        <style>{`.input{width:100%;background:white;border:1px solid #ECE9F7;border-radius:10px;padding:11px 13px;font-size:13px;color:#1E1B4B;outline:none} .input:focus{border-color:#7C3AED}`}</style>
      </motion.div>
    );
  } else {
    stepContent = (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: DURATION.base, ease: EASE }}
      className="fixed inset-0 z-50 bg-[#FAFAFF] flex flex-col px-6 pt-10 pb-8 overflow-y-auto"
    >
      <div className="flex flex-col items-center mb-8">
        <motion.div initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} transition={SPRING_BOUNCY}>
          <Logo size={44} />
        </motion.div>
        <h1 className="text-[22px] font-bold text-[#1E1B4B] mt-4" style={{ fontFamily: "var(--font-fraunces), Fraunces, serif" }}>
          {mode === "login" ? "Welcome back" : "Create your account"}
        </h1>
        <p className="text-[13px] text-[#6B6483] mt-1 text-center">
          {mode === "login" ? "Log in to track requests and orders." : "Join FindIt to start requesting hard-to-find items."}
        </p>
      </div>

      {mode === "signup" && (
        <div className="flex gap-2 mb-4">
          {[
            ["buyer", "I'm buying", User],
            ["seller", "I'm selling", Store],
          ].map(([key, label, Icon]) => (
            <motion.button
              key={key}
              type="button"
              onClick={() => setRole(key)}
              {...bouncyPress}
              className={`flex-1 flex items-center justify-center gap-1.5 rounded-xl py-2.5 border text-[12.5px] font-medium transition-colors duration-150 ${
                role === key ? "border-[#7C3AED] bg-[#F5F2FC] text-[#7C3AED]" : "border-[#ECE9F7] text-[#514B67]"
              }`}
            >
              <Icon size={13} /> {label}
            </motion.button>
          ))}
        </div>
      )}

      <div className="space-y-4 mb-2">
        {mode === "signup" && (
          <Field label="Your name">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Amaka Okafor" className="input" />
          </Field>
        )}
        {mode === "signup" && role === "seller" && (
          <Field label="Business name">
            <input value={businessName} onChange={(e) => setBusinessName(e.target.value)} placeholder="e.g. Terra Gadgets" className="input" />
            {businessNameTaken && (
              <p className="flex items-start gap-1.5 text-[11px] text-[#B45309] mt-1.5">
                <AlertTriangle size={12} className="shrink-0 mt-0.5" />
                This name&apos;s already in use by another seller — you can still use it, but a more distinct name
                helps buyers tell you apart.
              </p>
            )}
          </Field>
        )}
        {mode === "signup" && role === "seller" && (
          <Field label="Email (optional)">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="input"
            />
          </Field>
        )}
        <Field label="Phone number">
          <input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="080X XXX XXXX"
            className="input"
          />
        </Field>
        <Field label="Password">
          <div className="relative">
            <input
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Your password"
              className="input pr-10"
            />
            <motion.button type="button" onClick={() => setShowPassword((s) => !s)} {...press} className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-medium text-[#7C3AED]">
              {showPassword ? "Hide" : "Show"}
            </motion.button>
          </div>
        </Field>
      </div>

      <AnimatePresence>
        {error && (
          <motion.p
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: DURATION.fast, ease: EASE }}
            className="text-[12px] text-[#E64980] mb-3"
          >
            {error}
          </motion.p>
        )}
      </AnimatePresence>

      {mode === "login" && (
        <motion.button
          type="button"
          onClick={() => { setMode("reset"); setStep("form"); setError(null); }}
          {...bouncyPress}
          className="text-[12px] font-medium text-[#7C3AED] text-right mb-6 self-end"
        >
          Forgot password?
        </motion.button>
      )}
      {mode === "signup" && <div className="mb-6" />}

      <motion.button
        onClick={submit}
        disabled={!valid || loading}
        {...press}
        className={`w-full text-white text-[14px] font-semibold py-3.5 rounded-xl flex items-center justify-center gap-2 mb-4 ${!valid || loading ? "opacity-40" : "shadow-lg shadow-[#7C3AED]/25"}`}
        style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
      >
        {loading ? "Please wait…" : mode === "login" ? "Log in" : "Create account"}
        {!loading && <ArrowRight size={16} />}
      </motion.button>

      <p className="text-center text-[13px] text-[#6B6483] mt-auto">
        {mode === "login" ? "New to FindIt?" : "Already have an account?"}{" "}
        <motion.button onClick={() => { setMode((m) => (m === "login" ? "signup" : "login")); setError(null); }} {...bouncyPress} className="font-semibold text-[#7C3AED]">
          {mode === "login" ? "Create account" : "Log in"}
        </motion.button>
      </p>

      <style>{`.input{width:100%;background:white;border:1px solid #ECE9F7;border-radius:10px;padding:11px 13px;font-size:13px;color:#1E1B4B;outline:none} .input:focus{border-color:#7C3AED}`}</style>
    </motion.div>
    );
  }

  // onDismiss is only passed when Login appears as an interruption to
  // someone already browsing as a guest (see App.jsx's requireAuth) — it
  // backs all the way out to guest browsing regardless of which step above
  // is showing, since every step is its own full-screen fixed overlay and
  // this sits on top of all of them as one consistent escape hatch.
  return (
    <>
      {stepContent}
      {onDismiss && (
        <div className="fixed top-4 right-4 z-[60]">
          <IconButton onClick={onDismiss} aria-label="Continue browsing without an account">
            <X size={18} className="text-[#1E1B4B]" />
          </IconButton>
        </div>
      )}
    </>
  );
}
