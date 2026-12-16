import { FormEvent, useState } from 'react';
import {
  ApiError,
  changeInfoAfterSignup,
  checkVerifyCode,
  getVerifyCode,
  login,
  signup,
} from '../api';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import type { Role, Session } from '../types';
import {
  VALIDATION_MESSAGES,
  validateAuthCredentials,
  validateUsername,
  validateVerifyCode,
} from '../utils/validation';

interface AuthScreenProps {
  onAuthenticated: (session: Session) => void;
}

type SignupStep = 'form' | 'verify';

function formatAuthError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.kind === 'timeout' || error.kind === 'network') {
      return error.message;
    }
    if (error.code === '9996') return 'This phone number is already registered.';
    if (error.code === '9995') return 'Account not found or not yet verified.';
    if (error.code === '9993') return 'The verification code is incorrect.';
    if (error.code === '1012') return 'This account has been locked.';
    if (error.code === '1004') return VALIDATION_MESSAGES.PASSWORD_INVALID;
    return error.message;
  }
  if (error instanceof Error) return error.message;
  return 'Something went wrong. Please try again.';
}

const authRolePaths = {
  GV: 'M3 5h6l3 2 3-2h6v13h-6l-3 2-3-2H3z M12 7v13',
  HV: 'm2 9 10-5 10 5-10 5z M6 11v5c4 3 8 3 12 0v-5',
  ADMIN: 'm12 3 8 3v5c0 5-4 8-8 10-4-2-8-5-8-10V6z m-3 9 2 2 4-4',
};

function AuthRoleIcon({ role }: { role: keyof typeof authRolePaths }) {
  return <svg className="auth-role-icon" viewBox="0 0 24 24" aria-hidden="true"><path d={authRolePaths[role]} /></svg>;
}

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const isOnline = useOnlineStatus();

  // Login form state
  const [loginPhone, setLoginPhone] = useState('0900000001');
  const [loginPassword, setLoginPassword] = useState('Dance123');
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState('');

  // Signup modal state
  const [signupOpen, setSignupOpen] = useState(false);
  const [signupStep, setSignupStep] = useState<SignupStep>('form');
  const [signupName, setSignupName] = useState('');
  const [signupPhone, setSignupPhone] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [signupRole, setSignupRole] = useState<Role>('HV');
  const [verifyCode, setVerifyCode] = useState('');
  const [issuedCodeHint, setIssuedCodeHint] = useState('');
  const [signupLoading, setSignupLoading] = useState(false);
  const [resendingCode, setResendingCode] = useState(false);
  const [signupError, setSignupError] = useState('');
  const [signupInfo, setSignupInfo] = useState('');

  function fillDemoAccount(role: Role) {
    const demoPhones: Record<Role, string> = {
      GV: '0900000001',
      HV: '0900000002',
      ADMIN: '0900000099',
    };
    setLoginPhone(demoPhones[role]);
    setLoginPassword('Dance123');
    setLoginError('');
  }

  function openSignupModal() {
    setSignupOpen(true);
    setSignupError('');
    setSignupInfo('');
  }

  function closeSignupModal() {
    if (signupLoading) return;
    setSignupOpen(false);
    setSignupError('');
    setSignupInfo('');
  }

  async function handleLoginSubmit(event: FormEvent) {
    event.preventDefault();
    setLoginError('');

    // Slide 34: ALWAYS validate input format BEFORE checking navigator.onLine
    const validationError = validateAuthCredentials(loginPhone, loginPassword);
    if (validationError) {
      setLoginError(validationError);
      return;
    }

    if (!navigator.onLine) {
      setLoginError(VALIDATION_MESSAGES.OFFLINE);
      return;
    }

    setLoginLoading(true);
    try {
      const session = await login(loginPhone, loginPassword);
      onAuthenticated(session);
    } catch (cause) {
      setLoginError(formatAuthError(cause));
    } finally {
      setLoginLoading(false);
    }
  }

  async function handleSignupFormSubmit(event: FormEvent) {
    event.preventDefault();
    setSignupError('');
    setSignupInfo('');

    // Slide 34: Run identical shared validation BEFORE checking navigator.onLine
    const nameError = validateUsername(signupName, signupPhone);
    if (nameError) {
      setSignupError(nameError);
      return;
    }

    const credentialsError = validateAuthCredentials(signupPhone, signupPassword);
    if (credentialsError) {
      setSignupError(credentialsError);
      return;
    }

    if (!navigator.onLine) {
      setSignupError(VALIDATION_MESSAGES.OFFLINE);
      return;
    }

    setSignupLoading(true);
    try {
      const result = await signup(signupPhone, signupPassword, signupRole);
      setIssuedCodeHint(result.verifyCode || '');
      setVerifyCode(result.verifyCode || '');
      setSignupStep('verify');
      setSignupInfo('Account created. Enter the verification code below to finish signing up.');
    } catch (cause) {
      setSignupError(formatAuthError(cause));
    } finally {
      setSignupLoading(false);
    }
  }

  async function handleVerifySubmit(event: FormEvent) {
    event.preventDefault();
    setSignupError('');
    setSignupInfo('');

    // Slide 34: Validate verification code BEFORE checking navigator.onLine
    const codeError = validateVerifyCode(verifyCode);
    if (codeError) {
      setSignupError(codeError);
      return;
    }

    if (!navigator.onLine) {
      setSignupError(VALIDATION_MESSAGES.OFFLINE);
      return;
    }

    setSignupLoading(true);
    try {
      const verified = await checkVerifyCode(signupPhone, verifyCode);
      const profile = await changeInfoAfterSignup(verified.token, signupName);
      onAuthenticated({
        id: profile.id || verified.id,
        username: profile.username || signupName.trim(),
        token: verified.token,
        avatar: profile.avatar || '',
        role: signupRole,
      });
    } catch (cause) {
      setSignupError(formatAuthError(cause));
    } finally {
      setSignupLoading(false);
    }
  }

  async function handleResendCode() {
    setSignupError('');
    setSignupInfo('');

    const credentialsError = validateAuthCredentials(signupPhone, signupPassword);
    if (credentialsError) {
      setSignupError(credentialsError);
      return;
    }

    if (!navigator.onLine) {
      setSignupError(VALIDATION_MESSAGES.OFFLINE);
      return;
    }

    setResendingCode(true);
    try {
      const result = await getVerifyCode(signupPhone);
      setIssuedCodeHint(result.verifyCode || '');
      setVerifyCode(result.verifyCode || '');
      setSignupInfo('A new verification code has been issued.');
    } catch (cause) {
      setSignupError(formatAuthError(cause));
    } finally {
      setResendingCode(false);
    }
  }

  return (
    <main className="fb-auth-page">
      {!isOnline && (
        <div className="fb-offline-strip" role="alert">
          <strong>You are offline.</strong> Input format validation still works, but an internet
          connection is required to sign in or create an account.
        </div>
      )}

      <div className="fb-auth-container">
        {/* Left Column: Brand Story & Quick Demo Accounts */}
        <section className="fb-auth-intro">
          <div className="fb-auth-intro-content">
          <h1 className="fb-brand-title">SkillSocial</h1>
          <p className="fb-auth-headline">Move better.<br />Learn smarter.<br />Grow with AI.</p>
          <figure className="fb-auth-comparison">
          <div className="fb-auth-pose-labels"><span>Reference</span><span>Learner</span></div>
          <svg className="fb-auth-pose" viewBox="0 0 320 120" aria-hidden="true">
            <g className="pose-reference">
            <path d="M79 37l-8 27 16 20m-16-20-24 15-19 23m59-18 38 17M79 37l-29 3-24-17m53 14 26-13 21 11" />
            <circle cx="85" cy="19" r="10" />
            <circle cx="79" cy="37" r="3" />
            <circle cx="71" cy="64" r="3" />
            <circle cx="47" cy="79" r="3" />
            <circle cx="87" cy="84" r="3" />
            </g>
            <path className="pose-divider" d="M160 12v96" />
            <g className="pose-learner" transform="translate(160)">
              <path d="M79 37l-3 28 12 17m-12-17-25 14-19 25m56-22 34 21M79 37l-26 4-27-15m53 11 29-10 19 12" />
              <circle cx="85" cy="19" r="10" />
              <circle cx="79" cy="37" r="3" />
              <circle cx="76" cy="65" r="3" />
              <circle cx="51" cy="79" r="3" />
              <circle cx="88" cy="82" r="3" />
            </g>
          </svg>
          </figure>
          <p className="fb-brand-subtitle">
            AI-Assisted 3D Movement &amp; Skill Learning Platform
          </p>

          <ul className="fb-highlights">
            <li>
              <span className="fb-highlight-dot" aria-hidden="true" />
              <span>
                <strong>3D Pose Comparison</strong> — Lift dance clips to 3D skeletons with
                TCPFormer
              </span>
            </li>
            <li>
              <span className="fb-highlight-dot" aria-hidden="true" />
              <span>
                <strong>Dual-Angle Sync</strong> — Review left and right camera angles in lockstep
              </span>
            </li>
            <li>
              <span className="fb-highlight-dot" aria-hidden="true" />
              <span>
                <strong>Instant DTW Feedback</strong> — Automated scores, joint mistakes, and
                offline HTML/ZIP reports
              </span>
            </li>
          </ul>
          </div>
        </section>

        {/* Right Column: Elevated White Facebook Login Card */}
        <section className="fb-auth-card-col">
          <div className="fb-login-card">
            <h2>Welcome back</h2>
            <p className="helper">Log in to your SkillSocial workspace.</p>
            <form onSubmit={handleLoginSubmit} noValidate>
              <div className="fb-field">
                <label htmlFor="login-phone">
                  Phone number
                </label>
                <input
                  id="login-phone"
                  type="tel"
                  value={loginPhone}
                  onChange={(event) => setLoginPhone(event.target.value)}
                  placeholder="Phone number (e.g., 0900000001)"
                  autoComplete="username"
                />
              </div>

              <div className="fb-field">
                <label htmlFor="login-password">
                  Password
                </label>
                <input
                  id="login-password"
                  type="password"
                  value={loginPassword}
                  onChange={(event) => setLoginPassword(event.target.value)}
                  placeholder="Password (6–10 alphanumeric characters)"
                  autoComplete="current-password"
                />
              </div>

              {loginError && (
                <div className="alert error" role="alert">
                  {loginError}
                </div>
              )}

              <button className="primary fb-login-btn" type="submit" disabled={loginLoading}>
                {loginLoading ? 'Logging in…' : 'Log In'}
              </button>
            </form>

            <div className="fb-divider" role="separator" />

            <div className="fb-create-wrap">
              <button
                type="button"
                className="secondary fb-login-btn"
                onClick={openSignupModal}
              >
                Create new account
              </button>
            </div>
          </div>

          <div className="fb-demo-card">
            <div className="fb-demo-header">
              <strong>Quick Demo Accounts</strong>
              <span className="fb-demo-pw">
                Password: <code>Dance123</code>
              </span>
            </div>
            <div className="fb-demo-actions">
              <button
                type="button"
                className={`fb-demo-btn ${loginPhone === '0900000001' ? 'active' : ''}`}
                onClick={() => fillDemoAccount('GV')}
                aria-pressed={loginPhone === '0900000001'}
              >
                <AuthRoleIcon role="GV" />
                <span className="fb-demo-role">Teacher (GV)</span>
                <span className="fb-demo-phone">0900000001</span>
              </button>
              <button
                type="button"
                className={`fb-demo-btn ${loginPhone === '0900000002' ? 'active' : ''}`}
                onClick={() => fillDemoAccount('HV')}
                aria-pressed={loginPhone === '0900000002'}
              >
                <AuthRoleIcon role="HV" />
                <span className="fb-demo-role">Student (HV)</span>
                <span className="fb-demo-phone">0900000002</span>
              </button>
              <button
                type="button"
                className={`fb-demo-btn ${loginPhone === '0900000099' ? 'active' : ''}`}
                onClick={() => fillDemoAccount('ADMIN')}
                aria-pressed={loginPhone === '0900000099'}
              >
                <AuthRoleIcon role="ADMIN" />
                <span className="fb-demo-role">Admin</span>
                <span className="fb-demo-phone">0900000099</span>
              </button>
            </div>
          </div>
          <p className="fb-card-footnote">
            <strong>SkillSocial IT4409</strong> — Connect teachers and students for AI-guided dance
            practice.
          </p>
        </section>
      </div>

      {/* Classic Facebook-Style Sign Up Modal */}
      {signupOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="signup-modal-title"
          onClick={closeSignupModal}
        >
          <div className="modal-card fb-signup-modal" onClick={(event) => event.stopPropagation()}>
            <div className="fb-signup-head">
              <div>
                <h2 id="signup-modal-title">
                  {signupStep === 'form' ? 'Create your account' : 'Verify Your Account'}
                </h2>
                <p className="fb-signup-sub">
                  {signupStep === 'form'
                    ? 'Start your learning journey with SkillSocial.'
                    : `Enter the verification code sent for ${signupPhone}`}
                </p>
              </div>
              <button
                type="button"
                className="fb-close-btn"
                onClick={closeSignupModal}
                aria-label="Close sign up dialog"
              >
                ✕
              </button>
            </div>

            <div className="fb-divider tight" role="separator" />

            {!isOnline && (
              <div className="offline-banner" role="alert">
                <strong>Offline:</strong> Check your internet connection before submitting.
              </div>
            )}

            {signupStep === 'form' ? (
              <form onSubmit={handleSignupFormSubmit} noValidate>
                <label>
                  Full name
                  <input
                    type="text"
                    value={signupName}
                    onChange={(event) => setSignupName(event.target.value)}
                    placeholder="Full name"
                    autoComplete="name"
                  />
                </label>

                <label>
                  Phone number
                  <input
                    type="tel"
                    value={signupPhone}
                    onChange={(event) => setSignupPhone(event.target.value)}
                    placeholder="Enter your phone number"
                    aria-describedby="signup-phone-requirement"
                    autoComplete="tel"
                  />
                </label>
                <small className="auth-field-requirement" id="signup-phone-requirement">10 digits starting with 0</small>

                <label>
                  Password
                  <input
                    type="password"
                    value={signupPassword}
                    onChange={(event) => setSignupPassword(event.target.value)}
                    placeholder="Create a password"
                    aria-describedby="signup-password-requirement"
                    autoComplete="new-password"
                  />
                </label>
                <small className="auth-field-requirement" id="signup-password-requirement">6–10 letters or numbers</small>

                <fieldset className="fb-role-fieldset">
                  <legend>Account role</legend>
                  <div className="fb-role-grid">
                    <label className={`fb-role-option ${signupRole === 'HV' ? 'selected' : ''}`}>
                      <AuthRoleIcon role="HV" />
                      <input
                        type="radio"
                        name="signupRole"
                        value="HV"
                        checked={signupRole === 'HV'}
                        aria-labelledby="signup-student-role"
                        aria-describedby="signup-student-description"
                        onChange={() => setSignupRole('HV')}
                      />
                      <span id="signup-student-role">Student (HV)</span>
                      <small id="signup-student-description">Practice and learn</small>
                    </label>
                    <label className={`fb-role-option ${signupRole === 'GV' ? 'selected' : ''}`}>
                      <AuthRoleIcon role="GV" />
                      <input
                        type="radio"
                        name="signupRole"
                        value="GV"
                        checked={signupRole === 'GV'}
                        aria-labelledby="signup-teacher-role"
                        aria-describedby="signup-teacher-description"
                        onChange={() => setSignupRole('GV')}
                      />
                      <span id="signup-teacher-role">Teacher (GV)</span>
                      <small id="signup-teacher-description">Teach and guide</small>
                    </label>
                  </div>
                </fieldset>

                {signupError && (
                  <div className="alert error" role="alert">
                    {signupError}
                  </div>
                )}

                <div className="fb-signup-footer">
                  <button type="submit" className="fb-create-btn wide-cta" disabled={signupLoading}>
                    {signupLoading ? 'Creating account…' : 'Sign Up'}
                  </button>
                  <button
                    type="button"
                    className="fb-link-btn"
                    onClick={closeSignupModal}
                  >
                    Already have an account? Log In
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleVerifySubmit} noValidate>
                {issuedCodeHint && (
                  <div className="alert info">
                    Demo verification code from server: <strong>{issuedCodeHint}</strong>
                  </div>
                )}

                <label>
                  Verification code
                  <input
                    type="text"
                    value={verifyCode}
                    onChange={(event) => setVerifyCode(event.target.value)}
                    placeholder="Enter 6 letters or numbers"
                    autoComplete="one-time-code"
                    autoCapitalize="none"
                    spellCheck={false}
                  />
                </label>

                {signupInfo && <div className="alert info">{signupInfo}</div>}
                {signupError && (
                  <div className="alert error" role="alert">
                    {signupError}
                  </div>
                )}

                <div className="fb-signup-footer">
                  <button type="submit" className="fb-create-btn wide-cta" disabled={signupLoading}>
                    {signupLoading ? 'Verifying…' : 'Verify & Finish'}
                  </button>
                  <div className="button-row center-row">
                    <button
                      type="button"
                      className="secondary small-btn"
                      disabled={resendingCode || signupLoading}
                      onClick={() => void handleResendCode()}
                    >
                      {resendingCode ? 'Resending…' : 'Resend code'}
                    </button>
                    <button
                      type="button"
                      className="secondary small-btn"
                      disabled={signupLoading}
                      onClick={() => {
                        setSignupStep('form');
                        setSignupError('');
                        setSignupInfo('');
                      }}
                    >
                      Back
                    </button>
                  </div>
                  <button
                    type="button"
                    className="fb-link-btn"
                    onClick={closeSignupModal}
                  >
                    Already have an account? Log In
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
