import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthScreen } from '../components/AuthScreen';
import {
  MAX_VIDEO_BYTES,
  VALIDATION_MESSAGES,
  countWords,
  validateAuthCredentials,
  validatePassword,
  validatePhone,
  validateUsername,
  validateVerifyCode,
  validateVideoFileSize,
  validateVideoFormat,
  validateVideoMetadata,
  validateWordLimit,
} from '../utils/validation';

function jsonFetchResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function submitLoginAndReadError(phone: string, password: string): Promise<string | null> {
  const onAuth = vi.fn();
  const { unmount } = render(<AuthScreen onAuthenticated={onAuth} />);

  const phoneInput = screen.getByLabelText(/phone number/i);
  const passwordInput = screen.getByLabelText(/password/i);

  fireEvent.change(phoneInput, { target: { value: phone } });
  fireEvent.change(passwordInput, { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: /^log in$/i }));

  const alert = screen.queryByRole('alert');
  const message = alert?.textContent?.trim() ?? null;
  unmount();
  return message;
}

async function submitSignupAndReadError(
  phone: string,
  password: string,
  fullName = 'Valid Student',
): Promise<string | null> {
  const onAuth = vi.fn();
  const { unmount } = render(<AuthScreen onAuthenticated={onAuth} />);

  fireEvent.click(screen.getByRole('button', { name: /create new account/i }));
  const dialog = screen.getByRole('dialog');

  fireEvent.change(within(dialog).getByLabelText(/full name/i), { target: { value: fullName } });
  fireEvent.change(within(dialog).getByLabelText(/phone number/i), { target: { value: phone } });
  fireEvent.change(within(dialog).getByLabelText(/password/i), { target: { value: password } });
  fireEvent.click(within(dialog).getByRole('button', { name: /^sign up$/i }));

  const alert = within(dialog).queryByRole('alert');
  const message = alert?.textContent?.trim() ?? null;
  unmount();
  return message;
}

describe('Suite A — Auth, Server Errors & Offline-First Validation (Slides 24 & 34)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  // ── Direct validation.ts unit tests (100% branch/line coverage + null/undefined safety) ──
  describe('validation.ts direct unit & boundary checks', () => {
    it('handles null and undefined inputs safely without throwing', () => {
      expect(() => validatePhone(null as unknown as string)).not.toThrow();
      expect(() => validatePhone(undefined as unknown as string)).not.toThrow();
      expect(validatePhone(null as unknown as string)).toBe(VALIDATION_MESSAGES.PHONE_REQUIRED);
      expect(validatePhone(undefined as unknown as string)).toBe(
        VALIDATION_MESSAGES.PHONE_REQUIRED,
      );

      expect(() => validatePassword(null as unknown as string)).not.toThrow();
      expect(() => validatePassword(undefined as unknown as string)).not.toThrow();
      expect(validatePassword(null as unknown as string)).toBe(
        VALIDATION_MESSAGES.PASSWORD_REQUIRED,
      );
      expect(validatePassword(undefined as unknown as string)).toBe(
        VALIDATION_MESSAGES.PASSWORD_REQUIRED,
      );

      expect(() => validateUsername(null as unknown as string)).not.toThrow();
      expect(() => validateUsername(undefined as unknown as string)).not.toThrow();
      expect(validateUsername(null as unknown as string)).toBe(VALIDATION_MESSAGES.NAME_REQUIRED);

      expect(() => validateVerifyCode(null as unknown as string)).not.toThrow();
      expect(() => validateVerifyCode(undefined as unknown as string)).not.toThrow();
      expect(validateVerifyCode(null as unknown as string)).toBe(
        VALIDATION_MESSAGES.VERIFY_CODE_REQUIRED,
      );
    });

    it('validates username, verify code, word count, and video size boundaries', () => {
      expect(validateUsername('')).toBe(VALIDATION_MESSAGES.NAME_REQUIRED);
      expect(validateUsername('Bad@Name!')).toBe(VALIDATION_MESSAGES.NAME_INVALID);
      expect(validateUsername('a'.repeat(51))).toBe(VALIDATION_MESSAGES.NAME_INVALID);
      expect(validateUsername('0900000001', '0900000001')).toBe(VALIDATION_MESSAGES.NAME_INVALID);
      expect(validateUsername('Nguyễn Minh Anh', '0900000001')).toBeNull();

      expect(validateVerifyCode('')).toBe(VALIDATION_MESSAGES.VERIFY_CODE_REQUIRED);
      expect(validateVerifyCode('123')).toBe(VALIDATION_MESSAGES.VERIFY_CODE_INVALID);
      expect(validateVerifyCode('12345')).toBe(VALIDATION_MESSAGES.VERIFY_CODE_INVALID);
      expect(validateVerifyCode('aB12-3')).toBe(VALIDATION_MESSAGES.VERIFY_CODE_INVALID);
      expect(validateVerifyCode('1234567')).toBe(VALIDATION_MESSAGES.VERIFY_CODE_INVALID);
      expect(validateVerifyCode('123456')).toBeNull();
      expect(validateVerifyCode('ceawDW')).toBeNull();
      expect(validateVerifyCode('aB123Z')).toBeNull();

      expect(countWords('')).toBe(0);
      expect(countWords('   \n\t  ')).toBe(0);
      expect(countWords('one  two\n\nthree')).toBe(3);
      expect(validateWordLimit('word '.repeat(500).trim())).toBeNull();
      expect(validateWordLimit('word '.repeat(501).trim())).toBe(
        VALIDATION_MESSAGES.WORD_LIMIT_EXCEEDED,
      );

      expect(validateVideoFileSize(null)).toBeNull();
      const exactFile = new File(['x'], 'ok.mp4', { type: 'video/mp4' });
      Object.defineProperty(exactFile, 'size', { value: MAX_VIDEO_BYTES });
      expect(validateVideoFileSize(exactFile)).toBeNull();

      const overFile = new File(['x'], 'big.mp4', { type: 'video/mp4' });
      Object.defineProperty(overFile, 'size', { value: MAX_VIDEO_BYTES + 1 });
      expect(validateVideoFileSize(overFile)).toBe(VALIDATION_MESSAGES.VIDEO_TOO_LARGE);
    });

    it('validates credentials helper for both valid and invalid combinations', () => {
      expect(validateAuthCredentials('0900000001', 'Dance123')).toBeNull();
      expect(validateAuthCredentials('090000001', 'Dance123')).toBe(
        VALIDATION_MESSAGES.PHONE_INVALID,
      );
      expect(validateAuthCredentials('0900000001', 'abc12')).toBe(
        VALIDATION_MESSAGES.PASSWORD_INVALID,
      );
    });
  });

  // ── Phone Number Boundary Matrix (Login === Signup Parity) ──
  describe('Phone Number Boundary Matrix (Login & Signup parity)', () => {
    it('rejects empty "" and whitespace-only "   " identically on Login and Signup', async () => {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(jsonFetchResponse({ code: '1000', message: 'OK', data: {} }));

      for (const phone of ['', '   ']) {
        const loginErr = await submitLoginAndReadError(phone, 'Dance123');
        const signupErr = await submitSignupAndReadError(phone, 'Dance123');
        expect(loginErr).toBe(VALIDATION_MESSAGES.PHONE_REQUIRED);
        expect(signupErr).toBe(loginErr);
      }
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('rejects internal whitespace ("090000 0001") and leading/trailing whitespace (" 0900000001") identically on Login and Signup', async () => {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(jsonFetchResponse({ code: '1000', message: 'OK', data: {} }));

      for (const phone of ['090000 0001', ' 0900000001', '0900000001 ']) {
        const loginErr = await submitLoginAndReadError(phone, 'Dance123');
        const signupErr = await submitSignupAndReadError(phone, 'Dance123');
        expect(loginErr).toBe(VALIDATION_MESSAGES.PHONE_INVALID);
        expect(signupErr).toBe(loginErr);
      }
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('enforces 3-point phone length boundary: 9 digits rejected, 10 digits accepted, 11 digits rejected', async () => {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(
          jsonFetchResponse({
            code: '1000',
            message: 'OK',
            data: { id: 'u1', username: 'Demo', token: 'tok', role: 'HV' },
          }),
        );

      // 9 digits (N-1)
      const err9Login = await submitLoginAndReadError('090000001', 'Dance123');
      const err9Signup = await submitSignupAndReadError('090000001', 'Dance123');
      expect(err9Login).toBe(VALIDATION_MESSAGES.PHONE_INVALID);
      expect(err9Signup).toBe(err9Login);

      // 11 digits (N+1)
      const err11Login = await submitLoginAndReadError('09000000012', 'Dance123');
      const err11Signup = await submitSignupAndReadError('09000000012', 'Dance123');
      expect(err11Login).toBe(VALIDATION_MESSAGES.PHONE_INVALID);
      expect(err11Signup).toBe(err11Login);
      expect(fetchSpy).not.toHaveBeenCalled();

      // 10 digits starting with 0 (exact valid boundary N)
      expect(validatePhone('0900000001')).toBeNull();
      const onAuth = vi.fn();
      render(<AuthScreen onAuthenticated={onAuth} />);
      fireEvent.change(screen.getByLabelText(/phone number/i), {
        target: { value: '0900000001' },
      });
      fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'Dance123' } });
      fireEvent.click(screen.getByRole('button', { name: /^log in$/i }));
      await waitFor(() => expect(onAuth).toHaveBeenCalledTimes(1));
    });

    it('rejects missing leading zero ("1900000001") and non-numeric chars ("09000000ab") identically on Login and Signup', async () => {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(jsonFetchResponse({ code: '1000', message: 'OK', data: {} }));

      for (const phone of ['1900000001', '09000000ab']) {
        const loginErr = await submitLoginAndReadError(phone, 'Dance123');
        const signupErr = await submitSignupAndReadError(phone, 'Dance123');
        expect(loginErr).toBe(VALIDATION_MESSAGES.PHONE_INVALID);
        expect(signupErr).toBe(loginErr);
      }
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });

  // ── Password Boundary Matrix (Login === Signup Parity) ──
  describe('Password Boundary Matrix (Login & Signup parity)', () => {
    it('rejects empty "" and whitespace passwords (" Dance123", "Dance 123") identically on Login and Signup', async () => {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(jsonFetchResponse({ code: '1000', message: 'OK', data: {} }));

      const emptyLogin = await submitLoginAndReadError('0900000001', '');
      const emptySignup = await submitSignupAndReadError('0900000001', '');
      expect(emptyLogin).toBe(VALIDATION_MESSAGES.PASSWORD_REQUIRED);
      expect(emptySignup).toBe(emptyLogin);

      for (const pw of [' Dance123', 'Dance 123']) {
        const loginErr = await submitLoginAndReadError('0900000001', pw);
        const signupErr = await submitSignupAndReadError('0900000001', pw);
        expect(loginErr).toBe(VALIDATION_MESSAGES.PASSWORD_INVALID);
        expect(signupErr).toBe(loginErr);
      }
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('enforces 3-point lower/upper password boundaries: 5 rejected, 6 accepted, 10 accepted, 11 rejected', async () => {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(jsonFetchResponse({ code: '1000', message: 'OK', data: {} }));

      // 5 chars (min-1)
      const err5Login = await submitLoginAndReadError('0900000001', 'abc12');
      const err5Signup = await submitSignupAndReadError('0900000001', 'abc12');
      expect(err5Login).toBe(VALIDATION_MESSAGES.PASSWORD_INVALID);
      expect(err5Signup).toBe(err5Login);

      // 6 chars (exact min) & 10 chars (exact max)
      expect(validatePassword('abc123', '0900000001')).toBeNull();
      expect(validatePassword('abcdef1234', '0900000001')).toBeNull();

      // 11 chars (max+1)
      const err11Login = await submitLoginAndReadError('0900000001', 'abcdef12345');
      const err11Signup = await submitSignupAndReadError('0900000001', 'abcdef12345');
      expect(err11Login).toBe(VALIDATION_MESSAGES.PASSWORD_INVALID);
      expect(err11Signup).toBe(err11Login);
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('rejects special characters ("Dance@123") and Vietnamese diacritics ("MậtKhẩu1") identically on Login and Signup', async () => {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(jsonFetchResponse({ code: '1000', message: 'OK', data: {} }));

      for (const pw of ['Dance@123', 'MậtKhẩu1']) {
        const loginErr = await submitLoginAndReadError('0900000001', pw);
        const signupErr = await submitSignupAndReadError('0900000001', pw);
        expect(loginErr).toBe(VALIDATION_MESSAGES.PASSWORD_INVALID);
        expect(signupErr).toBe(loginErr);
      }
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('rejects password identical to phone ("0900000001") while allowing valid near-match ("0900000002") and rejecting 11-char near-match ("09000000011")', async () => {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(jsonFetchResponse({ code: '1000', message: 'OK', data: {} }));

      const sameLogin = await submitLoginAndReadError('0900000001', '0900000001');
      const sameSignup = await submitSignupAndReadError('0900000001', '0900000001');
      expect(sameLogin).toBe(VALIDATION_MESSAGES.PASSWORD_INVALID);
      expect(sameSignup).toBe(sameLogin);

      // Valid near-match within 6-10 alphanumeric rule
      expect(validatePassword('0900000002', '0900000001')).toBeNull();
      // 11-char near-match exceeds max length 10
      expect(validatePassword('09000000011', '0900000001')).toBe(
        VALIDATION_MESSAGES.PASSWORD_INVALID,
      );
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });

  // ── Server Error Handling Across Login & Signup ──
  describe('Backend API error handling across Login and Signup', () => {
    it('renders clean error on 401 invalid credentials during Login', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        jsonFetchResponse({ code: '1004', message: 'Invalid credentials' }, 401),
      );

      render(<AuthScreen onAuthenticated={vi.fn()} />);
      fireEvent.change(screen.getByLabelText(/phone number/i), {
        target: { value: '0900000001' },
      });
      fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'Wrong123' } });
      fireEvent.click(screen.getByRole('button', { name: /^log in$/i }));

      expect(await screen.findByRole('alert')).toHaveTextContent(/invalid/i);
    });

    it('renders clean error on 9996 phone already exists during Signup', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        jsonFetchResponse({ code: '9996', message: 'User existed' }, 200),
      );

      render(<AuthScreen onAuthenticated={vi.fn()} />);
      fireEvent.click(screen.getByRole('button', { name: /create new account/i }));
      const dialog = screen.getByRole('dialog');

      fireEvent.change(within(dialog).getByLabelText(/full name/i), {
        target: { value: 'Existing User' },
      });
      fireEvent.change(within(dialog).getByLabelText(/phone number/i), {
        target: { value: '0900000001' },
      });
      fireEvent.change(within(dialog).getByLabelText(/password/i), {
        target: { value: 'Dance123' },
      });
      fireEvent.click(within(dialog).getByRole('button', { name: /^sign up$/i }));

      expect(await within(dialog).findByRole('alert')).toHaveTextContent(
        /already registered/i,
      );
    });

    it('renders clean error on invalid/expired verification code (9993) during Signup verify step', async () => {
      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          jsonFetchResponse({ code: '1000', message: 'OK', data: { verifyCode: '123456' } }),
        )
        .mockResolvedValueOnce(
          jsonFetchResponse({ code: '9993', message: 'Code verify is incorrect' }, 200),
        );

      render(<AuthScreen onAuthenticated={vi.fn()} />);
      fireEvent.click(screen.getByRole('button', { name: /create new account/i }));
      const dialog = screen.getByRole('dialog');

      fireEvent.change(within(dialog).getByLabelText(/full name/i), {
        target: { value: 'New Student' },
      });
      fireEvent.change(within(dialog).getByLabelText(/phone number/i), {
        target: { value: '0911111111' },
      });
      fireEvent.change(within(dialog).getByLabelText(/password/i), {
        target: { value: 'Dance123' },
      });
      fireEvent.click(within(dialog).getByRole('button', { name: /^sign up$/i }));

      const codeInput = await within(dialog).findByLabelText(/verification code/i);
      fireEvent.change(codeInput, { target: { value: '999999' } });
      fireEvent.click(within(dialog).getByRole('button', { name: /verify & finish/i }));

      expect(await within(dialog).findByRole('alert')).toHaveTextContent(
        /verification code is incorrect/i,
      );
    });

    it('renders clean non-crashing error on 500 server error for both Login and Signup', async () => {
      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          jsonFetchResponse({ code: '1005', message: 'Internal server error' }, 500),
        )
        .mockResolvedValueOnce(
          jsonFetchResponse({ code: '1005', message: 'Internal server error' }, 500),
        );

      const { unmount } = render(<AuthScreen onAuthenticated={vi.fn()} />);
      fireEvent.click(screen.getByRole('button', { name: /^log in$/i }));
      expect(await screen.findByRole('alert')).toHaveTextContent(/internal server error/i);
      unmount();

      render(<AuthScreen onAuthenticated={vi.fn()} />);
      fireEvent.click(screen.getByRole('button', { name: /create new account/i }));
      const dialog = screen.getByRole('dialog');
      fireEvent.change(within(dialog).getByLabelText(/full name/i), {
        target: { value: 'Test User' },
      });
      fireEvent.change(within(dialog).getByLabelText(/phone number/i), {
        target: { value: '0922222222' },
      });
      fireEvent.change(within(dialog).getByLabelText(/password/i), {
        target: { value: 'Dance123' },
      });
      fireEvent.click(within(dialog).getByRole('button', { name: /^sign up$/i }));
      expect(await within(dialog).findByRole('alert')).toHaveTextContent(/internal server error/i);
    });
  });

  // ── Offline-First Validation Order (Slide 34) ──
  describe('Offline-First Validation Order (Slide 34)', () => {
    it('shows persistent offline banner, validates format BEFORE offline check (0 fetch calls), and shows offline error for valid inputs', async () => {
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(jsonFetchResponse({ code: '1000', message: 'OK', data: {} }));

      render(<AuthScreen onAuthenticated={vi.fn()} />);
      window.dispatchEvent(new Event('offline'));

      // Persistent offline banner renders
      expect(screen.getByText(/you are offline/i)).toBeInTheDocument();

      // 1) Invalid input while offline -> format validation error (NOT offline error) + 0 fetch calls
      fireEvent.change(screen.getByLabelText(/phone number/i), { target: { value: '123' } });
      fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'Dance123' } });
      fireEvent.click(screen.getByRole('button', { name: /^log in$/i }));

      expect(screen.getByText(VALIDATION_MESSAGES.PHONE_INVALID)).toBeInTheDocument();
      expect(fetchSpy).toHaveBeenCalledTimes(0);

      // 2) Valid input while offline -> offline error without hanging + 0 fetch calls
      fireEvent.change(screen.getByLabelText(/phone number/i), {
        target: { value: '0900000001' },
      });
      fireEvent.click(screen.getByRole('button', { name: /^log in$/i }));

      expect(screen.getByText(VALIDATION_MESSAGES.OFFLINE)).toBeInTheDocument();
      expect(fetchSpy).toHaveBeenCalledTimes(0);
    });
  });

  // ── Signup Multi-Step, Resend Code, Roles & Demo Autofill (Slide 24) ──
  describe('Signup multi-step role registration & demo autofill (Slide 24)', () => {
    it('completes Student (HV) signup with resend verification code -> check_verify_code -> profile setup', async () => {
      const user = userEvent.setup();
      const onAuth = vi.fn();

      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          jsonFetchResponse({ code: '1000', message: 'OK', data: { verifyCode: '112233' } }),
        )
        .mockResolvedValueOnce(
          jsonFetchResponse({ code: '1000', message: 'OK', data: { verifyCode: 'ceawDW' } }),
        )
        .mockResolvedValueOnce(
          jsonFetchResponse({
            code: '1000',
            message: 'OK',
            data: { id: 'student-new', token: 'tok-hv' },
          }),
        )
        .mockResolvedValueOnce(
          jsonFetchResponse({
            code: '1000',
            message: 'OK',
            data: {
              id: 'student-new',
              username: 'Minh Student',
              phonenumber: '0933333333',
              created: new Date().toISOString(),
              avatar: '',
            },
          }),
        );

      render(<AuthScreen onAuthenticated={onAuth} />);
      await user.click(screen.getByRole('button', { name: /create new account/i }));
      const dialog = screen.getByRole('dialog');

      await user.type(within(dialog).getByLabelText(/full name/i), 'Minh Student');
      await user.type(within(dialog).getByLabelText(/phone number/i), '0933333333');
      await user.type(within(dialog).getByLabelText(/password/i), 'Pass1234');
      await user.click(within(dialog).getByRole('radio', { name: /student \(hv\)/i }));
      await user.click(within(dialog).getByRole('button', { name: /^sign up$/i }));

      await within(dialog).findByLabelText(/verification code/i);

      // Resend code calls /get_verify_code
      await user.click(within(dialog).getByRole('button', { name: /resend code/i }));
      await waitFor(() =>
        expect(within(dialog).getByLabelText(/verification code/i)).toHaveValue('ceawDW'),
      );

      await user.click(within(dialog).getByRole('button', { name: /verify & finish/i }));
      const verificationRequest = fetchSpy.mock.calls.find(([url]) => String(url).endsWith('/check_verify_code'));
      expect(JSON.parse(String(verificationRequest?.[1]?.body))).toMatchObject({ codeVerify: 'ceawDW' });
      await waitFor(() =>
        expect(onAuth).toHaveBeenCalledWith(
          expect.objectContaining({
            id: 'student-new',
            username: 'Minh Student',
            token: 'tok-hv',
            role: 'HV',
          }),
        ),
      );
      expect(fetchSpy).toHaveBeenCalledTimes(4);
    });

    it('completes Teacher (GV) signup and supports quick Demo Account autofill buttons', async () => {
      const user = userEvent.setup();
      const onAuth = vi.fn();

      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          jsonFetchResponse({ code: '1000', message: 'OK', data: { verifyCode: '654321' } }),
        )
        .mockResolvedValueOnce(
          jsonFetchResponse({
            code: '1000',
            message: 'OK',
            data: { id: 'teacher-new', token: 'tok-gv' },
          }),
        )
        .mockResolvedValueOnce(
          jsonFetchResponse({
            code: '1000',
            message: 'OK',
            data: {
              id: 'teacher-new',
              username: 'Coach Linh',
              phonenumber: '0944444444',
              created: new Date().toISOString(),
              avatar: '',
            },
          }),
        );

      render(<AuthScreen onAuthenticated={onAuth} />);

      // Verify quick demo autofill buttons
      await user.click(screen.getByRole('button', { name: /student \(hv\)/i }));
      expect(screen.getByLabelText(/phone number/i)).toHaveValue('0900000002');
      await user.click(screen.getByRole('button', { name: /teacher \(gv\)/i }));
      expect(screen.getByLabelText(/phone number/i)).toHaveValue('0900000001');
      await user.click(screen.getByRole('button', { name: /^admin/i }));
      expect(screen.getByLabelText(/phone number/i)).toHaveValue('0900000099');
      expect(screen.getByLabelText(/password/i)).toHaveValue('Dance123');
      expect(screen.getByRole('button', { name: /create new account/i })).not.toHaveClass('primary');

      // Teacher (GV) signup
      await user.click(screen.getByRole('button', { name: /create new account/i }));
      const dialog = screen.getByRole('dialog');
      await user.type(within(dialog).getByLabelText(/full name/i), 'Coach Linh');
      await user.type(within(dialog).getByLabelText(/phone number/i), '0944444444');
      await user.type(within(dialog).getByLabelText(/password/i), 'Coach123');
      await user.click(within(dialog).getByRole('radio', { name: /teacher \(gv\)/i }));
      await user.click(within(dialog).getByRole('button', { name: /^sign up$/i }));

      await within(dialog).findByLabelText(/verification code/i);
      await user.click(within(dialog).getByRole('button', { name: /verify & finish/i }));

      await waitFor(() =>
        expect(onAuth).toHaveBeenCalledWith(
          expect.objectContaining({
            id: 'teacher-new',
            username: 'Coach Linh',
            token: 'tok-gv',
            role: 'GV',
          }),
        ),
      );
    });
  });

  describe('Module 13B — Video format, size, and duration metadata validation', () => {
    it('enforces supported formats (MP4, MOV, WebM) and 100 MB size limit', () => {
      const validMp4 = new File(['x'], 'clip.mp4', { type: 'video/mp4' });
      const validMov = new File(['x'], 'clip.mov', { type: 'video/quicktime' });
      const validWebm = new File(['x'], 'clip.webm', { type: 'video/webm' });
      expect(validateVideoFormat(validMp4)).toBeNull();
      expect(validateVideoFormat(validMov)).toBeNull();
      expect(validateVideoFormat(validWebm)).toBeNull();

      const badMime = new File(['x'], 'notes.txt', { type: 'text/plain' });
      const badExt = new File(['x'], 'clip.avi', { type: '' });
      expect(validateVideoFormat(badMime)).toBe(VALIDATION_MESSAGES.VIDEO_UNSUPPORTED_FORMAT);
      expect(validateVideoFormat(badExt)).toBe(VALIDATION_MESSAGES.VIDEO_UNSUPPORTED_FORMAT);

      const exactLimit = new File(['x'], 'exact.mp4', { type: 'video/mp4' });
      Object.defineProperty(exactLimit, 'size', { value: MAX_VIDEO_BYTES });
      expect(validateVideoFileSize(exactLimit)).toBeNull();

      const overLimit = new File(['x'], 'over.mp4', { type: 'video/mp4' });
      Object.defineProperty(overLimit, 'size', { value: MAX_VIDEO_BYTES + 1 });
      expect(validateVideoFileSize(overLimit)).toBe(VALIDATION_MESSAGES.VIDEO_TOO_LARGE);
    });

    it('enforces 10-second minimum duration and rejects invalid video metadata', async () => {
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-video');
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

      const makeMockVideo = (duration: number, trigger: 'loadedmetadata' | 'error') => {
        const videoEl: {
          preload: string;
          duration: number;
          onloadedmetadata: (() => void) | null;
          onerror: (() => void) | null;
          _src: string;
        } = {
          preload: '',
          duration,
          onloadedmetadata: null,
          onerror: null,
          _src: '',
        };
        Object.defineProperty(videoEl, 'src', {
          set(val: string) {
            videoEl._src = val;
            queueMicrotask(() => {
              if (trigger === 'loadedmetadata') videoEl.onloadedmetadata?.();
              else videoEl.onerror?.();
            });
          },
          get() {
            return videoEl._src;
          },
        });
        return videoEl as unknown as HTMLVideoElement;
      };

      const file = new File(['video-bytes'], 'practice.mp4', { type: 'video/mp4' });

      vi.spyOn(document, 'createElement').mockReturnValueOnce(makeMockVideo(9.99, 'loadedmetadata'));
      await expect(validateVideoMetadata(file)).resolves.toBe(VALIDATION_MESSAGES.VIDEO_TOO_SHORT);

      vi.spyOn(document, 'createElement').mockReturnValueOnce(makeMockVideo(10.0, 'loadedmetadata'));
      await expect(validateVideoMetadata(file)).resolves.toBeNull();

      vi.spyOn(document, 'createElement').mockReturnValueOnce(makeMockVideo(120.0, 'loadedmetadata'));
      await expect(validateVideoMetadata(file)).resolves.toBeNull();

      vi.spyOn(document, 'createElement').mockReturnValueOnce(makeMockVideo(120.01, 'loadedmetadata'));
      await expect(validateVideoMetadata(file)).resolves.toBe(VALIDATION_MESSAGES.VIDEO_TOO_LONG);

      vi.spyOn(document, 'createElement').mockReturnValueOnce(makeMockVideo(NaN, 'loadedmetadata'));
      await expect(validateVideoMetadata(file)).resolves.toBe(
        VALIDATION_MESSAGES.VIDEO_INVALID_METADATA,
      );

      vi.spyOn(document, 'createElement').mockReturnValueOnce(makeMockVideo(0, 'error'));
      await expect(validateVideoMetadata(file)).resolves.toBe(
        VALIDATION_MESSAGES.VIDEO_INVALID_METADATA,
      );
    });

    it('handles null file, extensionless file, unavailable createObjectURL, throws, timeout, and duplicate settle', async () => {
      // 0) null file (line 133)
      await expect(validateVideoMetadata(null)).resolves.toBeNull();

      // 0b) extensionless file with valid MIME (line 121 false branch)
      const noExtFile = new File(['video-bytes'], 'practice', { type: 'video/mp4' });
      expect(validateVideoFormat(noExtFile)).toBeNull();

      const file = new File(['video-bytes'], 'practice.mp4', { type: 'video/mp4' });

      // 1) Unavailable URL.createObjectURL fallback (lines 142-143)
      const origCreateObjectURL = URL.createObjectURL;
      (URL as unknown as { createObjectURL?: unknown }).createObjectURL = undefined;
      try {
        await expect(validateVideoMetadata(file)).resolves.toBeNull();
      } finally {
        URL.createObjectURL = origCreateObjectURL;
      }

      // 2) Exception thrown inside try block (lines 187-188)
      vi.spyOn(URL, 'createObjectURL').mockImplementationOnce(() => {
        throw new Error('createObjectURL failed');
      });
      vi.spyOn(document, 'createElement').mockReturnValueOnce({
        preload: '',
        onloadedmetadata: null,
        onerror: null,
        src: '',
      } as unknown as HTMLVideoElement);
      await expect(validateVideoMetadata(file)).resolves.toBeNull();

      // 3) Timeout fallback at 3000ms (line 162)
      vi.useFakeTimers();
      try {
        vi.spyOn(URL, 'createObjectURL').mockReturnValueOnce('blob:timeout');
        vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
        vi.spyOn(document, 'createElement').mockReturnValueOnce({
          preload: '',
          onloadedmetadata: null,
          onerror: null,
          src: '',
        } as unknown as HTMLVideoElement);
        const pending = validateVideoMetadata(file);
        vi.advanceTimersByTime(3000);
        await expect(pending).resolves.toBeNull();
      } finally {
        vi.useRealTimers();
      }

      // 4) Duplicate settle guard (line 151): error fires after loadedmetadata already settled
      vi.spyOn(URL, 'createObjectURL').mockReturnValueOnce('blob:dup');
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
      let savedOnError: ((ev: Event) => void) | null = null;
      const dupVideo = {
        preload: '',
        duration: 15,
        onloadedmetadata: null as (() => void) | null,
        set onerror(fn: ((ev: Event) => void) | null) {
          if (fn) savedOnError = fn;
        },
        get onerror() {
          return savedOnError;
        },
        set src(_v: string) {
          queueMicrotask(() => {
            dupVideo.onloadedmetadata?.();
            savedOnError?.(new Event('error'));
          });
        },
      };
      vi.spyOn(document, 'createElement').mockReturnValueOnce(
        dupVideo as unknown as HTMLVideoElement,
      );
      await expect(validateVideoMetadata(file)).resolves.toBeNull();
    });
  });
});
