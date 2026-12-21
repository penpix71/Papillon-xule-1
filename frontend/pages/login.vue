<script setup lang="ts">
import { theme } from '~/theme/tokens';

definePageMeta({ layout: 'blank' });

const auth = useAuthStore();
const mode = ref<'signin' | 'signup' | 'forgot'>('signin');
const error = ref('');
const notice = ref('');
const busy = ref(false);

// Sign in
const email = ref('');
const password = ref('');
const showPassword = ref(false);

// Sign up. The school gives the sign-up code, and the account waits for approval.
const signup = reactive({
  fullName: '',
  email: '',
  phone: '',
  requestedRole: 'teacher',
  schoolCode: '',
  password: '',
  confirm: '',
  note: '',
});
const showSignupPassword = ref(false);

const roleItems = [
  { title: 'Subject teacher', value: 'teacher' },
  { title: 'Class teacher', value: 'class_teacher' },
  { title: 'Head of department', value: 'hod' },
  { title: 'Director of studies', value: 'dos' },
  { title: 'Bursar', value: 'bursar' },
  { title: 'Registrar', value: 'registrar' },
  { title: 'Nurse', value: 'nurse' },
];

// The first problem found, or '' when the form can be sent.
const signupProblem = computed(() => {
  if (signup.fullName.trim().length < 3) return 'Enter your full name.';
  if (!/^\S+@\S+\.\S+$/.test(signup.email.trim())) return 'Enter a valid email address.';
  if (signup.schoolCode.trim().length < 4) return 'Enter the school sign-up code.';
  if (signup.password.length < 8) return 'Choose a password of at least 8 characters.';
  if (signup.password !== signup.confirm) return 'The two passwords do not match.';
  return '';
});

function changeMode(next: 'signin' | 'signup' | 'forgot') {
  mode.value = next;
  error.value = '';
  notice.value = '';
}

async function submitSignin() {
  error.value = '';
  notice.value = '';
  busy.value = true;
  try {
    await auth.login(email.value.trim(), password.value);
    await navigateTo('/');
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

async function submitSignup() {
  error.value = '';
  notice.value = '';
  if (signupProblem.value) {
    error.value = signupProblem.value;
    return;
  }
  busy.value = true;
  try {
    const res = await apiRequest<{ message: string }>('/auth/signup', {
      method: 'POST',
      body: {
        schoolCode: signup.schoolCode.trim(),
        fullName: signup.fullName.trim(),
        email: signup.email.trim(),
        phone: signup.phone.trim() || undefined,
        password: signup.password,
        requestedRole: signup.requestedRole,
        note: signup.note.trim() || undefined,
      },
    });
    // Send the person to sign in, with the email filled in. The account is not active until approved.
    email.value = signup.email.trim();
    password.value = '';
    signup.password = '';
    signup.confirm = '';
    mode.value = 'signin';
    notice.value = res.message;
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
// Forgot password: ask for a reset code, then set a new password with it. The code is sent by the school's messaging.
const forgot = reactive({ email: '', code: '', password: '', confirm: '', sent: false, devCode: '' });

function openForgot() {
  changeMode('forgot');
  forgot.email = email.value.trim();
  forgot.sent = false;
  forgot.devCode = '';
}

async function requestReset() {
  error.value = '';
  notice.value = '';
  if (!/^\S+@\S+\.\S+$/.test(forgot.email.trim())) {
    error.value = 'Enter a valid email address.';
    return;
  }
  busy.value = true;
  try {
    // The reply is the same whether or not the email has an account. The development build also returns the code.
    const res = await apiRequest<{ message: string; devCode?: string }>('/auth/password-reset/request', {
      method: 'POST',
      body: { email: forgot.email.trim() },
    });
    forgot.sent = true;
    forgot.devCode = res.devCode ?? '';
    notice.value = 'If that email has an account, a reset code is on its way by email and SMS. Enter it below.';
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

const forgotProblem = computed(() => {
  if (!/^\d{6}$/.test(forgot.code.trim())) return 'Enter the six-digit code you were sent.';
  if (forgot.password.length < 8) return 'Choose a password of at least 8 characters.';
  if (forgot.password !== forgot.confirm) return 'The two passwords do not match.';
  return '';
});

async function confirmReset() {
  error.value = '';
  notice.value = '';
  if (forgotProblem.value) {
    error.value = forgotProblem.value;
    return;
  }
  busy.value = true;
  try {
    await apiRequest('/auth/password-reset/confirm', {
      method: 'POST',
      body: { email: forgot.email.trim(), code: forgot.code.trim(), newPassword: forgot.password },
    });
    email.value = forgot.email.trim();
    password.value = '';
    Object.assign(forgot, { code: '', password: '', confirm: '', sent: false, devCode: '' });
    mode.value = 'signin';
    notice.value = 'Your password is changed. Sign in with the new password.';
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="login-page">
    <div class="login-card xule-raised">
      <!-- Sign-in and sign-up form -->
      <section class="login-form">
        <div class="login-form-inner">
          <div class="login-brand">{{ theme.brand.name }}</div>
          <h1 class="login-title">{{ mode === 'signin' ? 'Log in' : mode === 'signup' ? 'Sign up' : 'Reset password' }}</h1>

          <v-btn-toggle
            v-if="mode !== 'forgot'"
            v-model="mode"
            mandatory
            class="xule-segment login-segment"
            density="comfortable"
            @update:model-value="changeMode"
          >
            <v-btn value="signin" variant="text" size="small">Sign in</v-btn>
            <v-btn value="signup" variant="text" size="small">Sign up</v-btn>
          </v-btn-toggle>

          <p class="login-intro">
            {{
              mode === 'signin'
                ? theme.brand.intro
                : mode === 'signup'
                  ? 'Ask the school office for the sign-up code. You can sign in once the school approves your request.'
                  : forgot.sent
                    ? 'Enter the six-digit code and choose a new password.'
                    : 'Enter the email on your account. We send a six-digit code by email and SMS.'
            }}
          </p>

          <v-alert v-if="notice" type="success" variant="tonal" class="mb-4 text-left">{{ notice }}</v-alert>
          <v-alert v-if="error" type="error" variant="tonal" class="mb-4 text-left">{{ error }}</v-alert>

          <form v-if="mode === 'signin'" @submit.prevent="submitSignin">
            <v-text-field class="login-field" v-model="email" label="Email" type="email" autocomplete="username" required />
            <v-text-field
              class="login-field"
              v-model="password"
              label="Password"
              :type="showPassword ? 'text' : 'password'"
              autocomplete="current-password"
              required
            >
              <template #append-inner>
                <v-btn
                  icon
                  variant="text"
                  size="small"
                  density="comfortable"
                  :aria-label="showPassword ? 'Hide password' : 'Show password'"
                  :aria-pressed="showPassword"
                  @click="showPassword = !showPassword"
                >
                  <v-icon :icon="showPassword ? 'mdi-eye-off' : 'mdi-eye'" />
                </v-btn>
              </template>
            </v-text-field>
            <v-btn type="submit" color="primary" block size="large" class="mt-4" :loading="busy">Log in</v-btn>
            <v-btn variant="text" block class="text-primary mt-2" @click="openForgot">Forgot password?</v-btn>
          </form>

          <form v-else-if="mode === 'forgot' && !forgot.sent" @submit.prevent="requestReset">
            <v-text-field class="login-field" v-model="forgot.email" label="Email" type="email" autocomplete="username" required />
            <v-btn type="submit" color="primary" block size="large" class="mt-4" :loading="busy">Send reset code</v-btn>
            <v-btn variant="text" block class="text-primary mt-2" @click="changeMode('signin')">Back to sign in</v-btn>
          </form>

          <form v-else-if="mode === 'forgot'" @submit.prevent="confirmReset">
            <v-alert v-if="forgot.devCode" type="info" variant="tonal" class="mb-4 text-left">
              Development build only. Your code is <span class="login-code">{{ forgot.devCode }}</span>.
            </v-alert>
            <v-text-field
              class="login-field"
              v-model="forgot.code"
              label="Six-digit code"
              inputmode="numeric"
              maxlength="6"
              autocomplete="one-time-code"
              required
            />
            <v-text-field
              class="login-field"
              v-model="forgot.password"
              label="New password (at least 8 characters)"
              type="password"
              autocomplete="new-password"
              required
            />
            <v-text-field class="login-field" v-model="forgot.confirm" label="Confirm new password" type="password" autocomplete="new-password" required />
            <v-btn type="submit" color="primary" block size="large" class="mt-4" :loading="busy">Set new password</v-btn>
            <v-btn variant="text" block class="text-primary mt-2" @click="changeMode('signin')">Back to sign in</v-btn>
          </form>

          <form v-else-if="mode === 'signup'" @submit.prevent="submitSignup">
            <v-text-field class="login-field" v-model="signup.fullName" label="Full name" autocomplete="name" required />
            <v-text-field class="login-field" v-model="signup.email" label="Email" type="email" autocomplete="email" required />
            <v-text-field class="login-field" v-model="signup.phone" label="Phone (optional)" autocomplete="tel" />
            <v-select class="login-field" v-model="signup.requestedRole" :items="roleItems" label="Role you are asking for" />
            <v-text-field
              class="login-field"
              v-model="signup.schoolCode"
              label="School sign-up code"
              autocapitalize="characters"
              required
            />
            <v-text-field
              class="login-field"
              v-model="signup.password"
              label="Password (at least 8 characters)"
              :type="showSignupPassword ? 'text' : 'password'"
              autocomplete="new-password"
              required
            >
              <template #append-inner>
                <v-btn
                  icon
                  variant="text"
                  size="small"
                  density="comfortable"
                  :aria-label="showSignupPassword ? 'Hide password' : 'Show password'"
                  :aria-pressed="showSignupPassword"
                  @click="showSignupPassword = !showSignupPassword"
                >
                  <v-icon :icon="showSignupPassword ? 'mdi-eye-off' : 'mdi-eye'" />
                </v-btn>
              </template>
            </v-text-field>
            <v-text-field
              class="login-field"
              v-model="signup.confirm"
              label="Confirm password"
              type="password"
              autocomplete="new-password"
              required
            />
            <v-text-field class="login-field" v-model="signup.note" label="Note for the school (optional)" />
            <v-btn type="submit" color="primary" block size="large" class="mt-4" :loading="busy">Request access</v-btn>
          </form>
        </div>
      </section>

      <!-- Decorative layered art, based on the approved login design. Stacks above the form on phones. -->
      <aside class="login-art" aria-hidden="true">
        <svg class="login-art-svg" viewBox="0 0 400 560" preserveAspectRatio="xMidYMid slice">
          <defs>
            <linearGradient id="xule-art-bg" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" :stop-color="theme.colors.secondary" />
              <stop offset="1" stop-color="#1C2C21" />
            </linearGradient>
            <filter id="xule-art-shadow" x="-20%" y="-20%" width="140%" height="140%">
              <feDropShadow dx="-6" dy="0" stdDeviation="8" flood-color="#000" flood-opacity="0.35" />
            </filter>
          </defs>
          <rect width="400" height="560" fill="url(#xule-art-bg)" />
          <g fill="#1C2C21" opacity="0.55">
            <path d="M250 110 C310 50 372 70 400 100 C350 140 300 142 250 110 Z" />
            <path d="M236 250 C296 190 358 210 392 244 C340 286 288 288 236 250 Z" />
            <path d="M248 392 C306 330 368 352 400 384 C350 424 298 426 248 392 Z" />
            <path d="M206 36 C246 14 288 34 300 66 C258 86 228 76 206 36 Z" />
          </g>
          <g fill="#314238" opacity="0.8">
            <path d="M300 190 C340 150 380 160 400 176 C372 210 336 214 300 190 Z" />
            <path d="M292 320 C332 280 372 290 400 308 C372 340 334 344 292 320 Z" />
            <path d="M286 460 C322 420 360 432 380 450 C350 480 316 482 286 460 Z" />
          </g>
          <!-- Paper-cut layers: the back layer, then the white front layer that meets the form -->
          <path
            d="M0 0 H130 C70 90 170 150 120 250 C70 350 170 400 130 500 C110 540 120 560 115 560 H0 Z"
            :fill="theme.colors.surface"
            opacity="0.9"
            filter="url(#xule-art-shadow)"
          />
          <path
            d="M0 0 H100 C40 100 140 170 90 270 C45 370 150 420 110 520 C100 545 105 555 100 560 H0 Z"
            :fill="theme.colors.surface"
            filter="url(#xule-art-shadow)"
          />
        </svg>
        <p class="login-art-text">{{ theme.brand.headline }}</p>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.login-page {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px 16px;
}
.login-card {
  width: 100%;
  max-width: 980px;
  min-height: 560px;
  display: grid;
  grid-template-columns: 1fr;
  overflow: hidden;
  position: relative;
  z-index: 1;
}
.login-card.xule-raised {
  border-radius: var(--xule-radius-xl) !important;
}
.login-art {
  position: relative;
  order: -1;
  min-height: 200px;
  overflow: hidden;
}
.login-art-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.login-art-text {
  display: none;
}
.login-form {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 40px 24px;
}
.login-form-inner {
  width: 100%;
  max-width: 360px;
  text-align: center;
}
.login-brand {
  font-size: 0.875rem;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  font-weight: 600;
  color: var(--xule-link);
}
.login-title {
  font-size: 2rem;
  font-weight: 500;
  margin: 8px 0 16px;
}
.login-segment {
  margin-bottom: 16px;
}
.login-intro {
  font-size: 0.9375rem;
  color: var(--xule-muted);
  margin-bottom: 24px;
}
.login-field :deep(.v-field) {
  border-radius: 999px;
}
.login-form form {
  text-align: left;
}
.login-code {
  font-family: monospace;
  overflow-wrap: anywhere;
  word-break: break-all;
}
.login-field :deep(.v-field__input) {
  padding-inline-start: 20px;
}
.login-field :deep(.v-label) {
  padding-inline-start: 12px;
}

@media (min-width: 960px) {
  .login-card {
    grid-template-columns: 1fr 1fr;
  }
  .login-art {
    order: 0;
    min-height: auto;
  }
  .login-art-text {
    display: block;
    position: absolute;
    left: 176px;
    right: 32px;
    top: 48px;
    margin: 0;
    color: var(--xule-panel-text);
    font-size: 1.125rem;
    line-height: 1.5;
  }
  .login-form {
    padding: 48px 56px;
  }
}
</style>
