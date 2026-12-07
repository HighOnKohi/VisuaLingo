# VisuaLingo — Supabase Auth Email Templates

Configure these templates in **Supabase Dashboard → Authentication → Email Templates**, and verify **Authentication → URL Configuration** has:

- **Site URL:** `https://<your-visualingo-domain>` *(e.g. your Vercel production URL)*
- **Redirect URLs:** `https://<your-visualingo-domain>/**`, `visualingo://auth-callback`, `visualingo://reset-password`, `http://localhost:8081/**`

Standalone previewable `.html` copies of every template below also live under [`supabase/email-templates/`](../supabase/email-templates/).

---

## 1. Confirm Signup (`Confirm signup`)

- **Suggested Subject:** `Confirm your VisuaLingo account`
- **File:** [`supabase/email-templates/confirm-signup.html`](../supabase/email-templates/confirm-signup.html)

Uses `{{ .SiteURL }}/auth-callback?token_hash={{ .TokenHash }}&type=email` so confirmation emails link directly to your own domain instead of exposing `*.supabase.co` links (and prevents email security link-scanners from prematurely consuming tokens).

```html
<div style="background-color:#F7F7F7;padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#3C3C3C;">
  <div style="max-width:560px;margin:0 auto;background-color:#FFFFFF;border:1px solid #E5E5E5;border-radius:16px;overflow:hidden;">
    <div style="background-color:#131F24;padding:24px 28px;border-bottom:4px solid #58CC02;">
      <div style="font-size:20px;font-weight:800;color:#FFFFFF;letter-spacing:-0.01em;">VisuaLingo</div>
      <div style="font-size:12px;color:#B9E89C;margin-top:4px;">Interactive Filipino Sign Language (FSL) Learning</div>
    </div>

    <div style="padding:28px;">
      <div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:0.06em;color:#46A302;">Account Verification</div>
      <h1 style="font-size:22px;font-weight:800;color:#3C3C3C;margin:8px 0 16px;line-height:1.3;">Confirm your email address</h1>

      <p style="font-size:15px;line-height:1.6;color:#525252;margin:0 0 16px;">
        Hello{{ if .Data.display_name }} {{ .Data.display_name }}{{ end }},
      </p>
      <p style="font-size:15px;line-height:1.6;color:#525252;margin:0 0 24px;">
        Welcome to VisuaLingo! Confirm your email address (<strong>{{ .Email }}</strong>) below to sync your FSL lessons, streaks, and XP across mobile and web.
      </p>

      <div style="margin:0 0 24px;">
        <a href="{{ .SiteURL }}/auth-callback?token_hash={{ .TokenHash }}&type=email" style="display:inline-block;background-color:#58CC02;border-bottom:3px solid #46A302;color:#FFFFFF;font-size:15px;font-weight:800;text-decoration:none;padding:13px 26px;border-radius:999px;">
          Confirm Email Address
        </a>
      </div>

      <div style="background-color:#F7F7F7;border:1px solid #E5E5E5;border-radius:10px;padding:16px 18px;">
        <div style="font-size:12px;color:#777777;margin-bottom:4px;">Account</div>
        <div style="font-size:14px;font-weight:700;color:#3C3C3C;margin-bottom:12px;">{{ .Email }}</div>
        <div style="font-size:12px;color:#777777;margin-bottom:4px;">Or copy this link into your browser</div>
        <div style="font-size:12px;color:#1899D6;word-break:break-all;">{{ .SiteURL }}/auth-callback?token_hash={{ .TokenHash }}&amp;type=email</div>
      </div>

      <p style="font-size:13px;line-height:1.5;color:#777777;margin:24px 0 0;">
        If you did not create a VisuaLingo account, you can safely ignore this email.
      </p>
    </div>
  </div>
</div>
```

---

## 2. Change Email Address (`Change email address`)

- **Suggested Subject:** `Confirm your new VisuaLingo email address`
- **File:** [`supabase/email-templates/change-email.html`](../supabase/email-templates/change-email.html)

Uses `{{ .SiteURL }}/auth-callback?token_hash={{ .TokenHash }}&type=email_change`.

```html
<div style="background-color:#F7F7F7;padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#3C3C3C;">
  <div style="max-width:560px;margin:0 auto;background-color:#FFFFFF;border:1px solid #E5E5E5;border-radius:16px;overflow:hidden;">
    <div style="background-color:#131F24;padding:24px 28px;border-bottom:4px solid #58CC02;">
      <div style="font-size:20px;font-weight:800;color:#FFFFFF;letter-spacing:-0.01em;">VisuaLingo</div>
      <div style="font-size:12px;color:#B9E89C;margin-top:4px;">Interactive Filipino Sign Language (FSL) Learning</div>
    </div>

    <div style="padding:28px;">
      <div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:0.06em;color:#46A302;">Email Update</div>
      <h1 style="font-size:22px;font-weight:800;color:#3C3C3C;margin:8px 0 16px;line-height:1.3;">Confirm your new email address</h1>

      <p style="font-size:15px;line-height:1.6;color:#525252;margin:0 0 24px;">
        Follow the link below to confirm updating your VisuaLingo account email from <strong>{{ .Email }}</strong> to <strong>{{ .NewEmail }}</strong>.
      </p>

      <div style="margin:0 0 24px;">
        <a href="{{ .SiteURL }}/auth-callback?token_hash={{ .TokenHash }}&type=email_change" style="display:inline-block;background-color:#58CC02;border-bottom:3px solid #46A302;color:#FFFFFF;font-size:15px;font-weight:800;text-decoration:none;padding:13px 26px;border-radius:999px;">
          Confirm New Email
        </a>
      </div>

      <div style="background-color:#F7F7F7;border:1px solid #E5E5E5;border-radius:10px;padding:16px 18px;">
        <div style="font-size:12px;color:#777777;margin-bottom:4px;">Or copy this link into your browser</div>
        <div style="font-size:12px;color:#1899D6;word-break:break-all;">{{ .SiteURL }}/auth-callback?token_hash={{ .TokenHash }}&amp;type=email_change</div>
      </div>

      <p style="font-size:13px;line-height:1.5;color:#777777;margin:24px 0 0;">
        If you did not request this email change, please secure your account immediately.
      </p>
    </div>
  </div>
</div>
```

---

## 3. Reset Password (`Reset Password`)

- **Suggested Subject:** `Reset your VisuaLingo password`
- **File:** [`supabase/email-templates/reset-password.html`](../supabase/email-templates/reset-password.html)

Uses `{{ .SiteURL }}/reset-password?token_hash={{ .TokenHash }}&type=recovery` so password reset links work cleanly across devices (including mobile APK requests opened in a browser) without PKCE verifier errors.

```html
<div style="background-color:#F7F7F7;padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#3C3C3C;">
  <div style="max-width:560px;margin:0 auto;background-color:#FFFFFF;border:1px solid #E5E5E5;border-radius:16px;overflow:hidden;">
    <div style="background-color:#131F24;padding:24px 28px;border-bottom:4px solid #58CC02;">
      <div style="font-size:20px;font-weight:800;color:#FFFFFF;letter-spacing:-0.01em;">VisuaLingo</div>
      <div style="font-size:12px;color:#B9E89C;margin-top:4px;">Interactive Filipino Sign Language (FSL) Learning</div>
    </div>

    <div style="padding:28px;">
      <div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:0.06em;color:#46A302;">Account Recovery</div>
      <h1 style="font-size:22px;font-weight:800;color:#3C3C3C;margin:8px 0 16px;line-height:1.3;">Reset your password</h1>

      <p style="font-size:15px;line-height:1.6;color:#525252;margin:0 0 16px;">
        Hello{{ if .Data.display_name }} {{ .Data.display_name }}{{ end }},
      </p>
      <p style="font-size:15px;line-height:1.6;color:#525252;margin:0 0 24px;">
        We received a request to reset the password for your VisuaLingo account (<strong>{{ .Email }}</strong>). Click the button below to choose a new password.
      </p>

      <div style="margin:0 0 24px;">
        <a href="{{ .SiteURL }}/reset-password?token_hash={{ .TokenHash }}&type=recovery" style="display:inline-block;background-color:#58CC02;border-bottom:3px solid #46A302;color:#FFFFFF;font-size:15px;font-weight:800;text-decoration:none;padding:13px 26px;border-radius:999px;">
          Reset Password
        </a>
      </div>

      <div style="background-color:#F7F7F7;border:1px solid #E5E5E5;border-radius:10px;padding:16px 18px;">
        <div style="font-size:12px;color:#777777;margin-bottom:4px;">Account</div>
        <div style="font-size:14px;font-weight:700;color:#3C3C3C;margin-bottom:12px;">{{ .Email }}</div>
        <div style="font-size:12px;color:#777777;margin-bottom:4px;">Or copy this link into your browser</div>
        <div style="font-size:12px;color:#1899D6;word-break:break-all;">{{ .SiteURL }}/reset-password?token_hash={{ .TokenHash }}&amp;type=recovery</div>
      </div>

      <p style="font-size:13px;line-height:1.5;color:#777777;margin:24px 0 0;">
        If you did not request a password reset, you can safely ignore this email — your password will remain unchanged.
      </p>
    </div>
  </div>
</div>
```

---

## 4. Password Changed Notification (`Password Changed`)

- **Suggested Subject:** `Your VisuaLingo password was changed`
- **File:** [`supabase/email-templates/password-changed.html`](../supabase/email-templates/password-changed.html)

```html
<div style="background-color:#F7F7F7;padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#3C3C3C;">
  <div style="max-width:560px;margin:0 auto;background-color:#FFFFFF;border:1px solid #E5E5E5;border-radius:16px;overflow:hidden;">
    <div style="background-color:#131F24;padding:24px 28px;border-bottom:4px solid #58CC02;">
      <div style="font-size:20px;font-weight:800;color:#FFFFFF;letter-spacing:-0.01em;">VisuaLingo</div>
      <div style="font-size:12px;color:#B9E89C;margin-top:4px;">Interactive Filipino Sign Language (FSL) Learning</div>
    </div>

    <div style="padding:28px;">
      <div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:0.06em;color:#EA2B2B;">Security Alert</div>
      <h1 style="font-size:22px;font-weight:800;color:#3C3C3C;margin:8px 0 16px;line-height:1.3;">Your password was changed</h1>

      <p style="font-size:15px;line-height:1.6;color:#525252;margin:0 0 16px;">
        Hello{{ if .Data.display_name }} {{ .Data.display_name }}{{ end }},
      </p>
      <p style="font-size:15px;line-height:1.6;color:#525252;margin:0 0 24px;">
        This is a confirmation that the password for your VisuaLingo account (<strong>{{ .Email }}</strong>) was recently changed.
      </p>

      <div style="background-color:#F7F7F7;border:1px solid #E5E5E5;border-radius:10px;padding:16px 18px;">
        <div style="font-size:12px;color:#777777;margin-bottom:4px;">Account</div>
        <div style="font-size:14px;font-weight:700;color:#3C3C3C;margin-bottom:12px;">{{ .Email }}</div>
        <div style="font-size:12px;color:#777777;margin-bottom:4px;">App Portal</div>
        <div style="font-size:13px;color:#1899D6;word-break:break-all;">{{ .SiteURL }}</div>
      </div>

      <p style="font-size:13px;line-height:1.5;color:#EA2B2B;margin:24px 0 0;">
        If you did not make this change, please reset your password immediately to protect your VisuaLingo account.
      </p>
    </div>
  </div>
</div>
```

---

## 5. Magic Link (`Magic Link`)

- **Suggested Subject:** `Your VisuaLingo sign-in link`
- **File:** [`supabase/email-templates/magic-link.html`](../supabase/email-templates/magic-link.html)

Uses `{{ .SiteURL }}/auth-callback?token_hash={{ .TokenHash }}&type=magiclink`.

```html
<div style="background-color:#F7F7F7;padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#3C3C3C;">
  <div style="max-width:560px;margin:0 auto;background-color:#FFFFFF;border:1px solid #E5E5E5;border-radius:16px;overflow:hidden;">
    <div style="background-color:#131F24;padding:24px 28px;border-bottom:4px solid #58CC02;">
      <div style="font-size:20px;font-weight:800;color:#FFFFFF;letter-spacing:-0.01em;">VisuaLingo</div>
      <div style="font-size:12px;color:#B9E89C;margin-top:4px;">Interactive Filipino Sign Language (FSL) Learning</div>
    </div>

    <div style="padding:28px;">
      <div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:0.06em;color:#1899D6;">Sign-In Link</div>
      <h1 style="font-size:22px;font-weight:800;color:#3C3C3C;margin:8px 0 16px;line-height:1.3;">Sign in to VisuaLingo</h1>

      <p style="font-size:15px;line-height:1.6;color:#525252;margin:0 0 16px;">
        Hello{{ if .Data.display_name }} {{ .Data.display_name }}{{ end }},
      </p>
      <p style="font-size:15px;line-height:1.6;color:#525252;margin:0 0 24px;">
        Click the button below to sign in to your VisuaLingo account (<strong>{{ .Email }}</strong>) without typing your password.
      </p>

      <div style="margin:0 0 24px;">
        <a href="{{ .SiteURL }}/auth-callback?token_hash={{ .TokenHash }}&type=magiclink" style="display:inline-block;background-color:#58CC02;border-bottom:3px solid #46A302;color:#FFFFFF;font-size:15px;font-weight:800;text-decoration:none;padding:13px 26px;border-radius:999px;">
          Sign In to VisuaLingo
        </a>
      </div>

      <div style="background-color:#F7F7F7;border:1px solid #E5E5E5;border-radius:10px;padding:16px 18px;">
        <div style="font-size:12px;color:#777777;margin-bottom:4px;">Account</div>
        <div style="font-size:14px;font-weight:700;color:#3C3C3C;margin-bottom:12px;">{{ .Email }}</div>
        <div style="font-size:12px;color:#777777;margin-bottom:4px;">Or copy this link into your browser</div>
        <div style="font-size:12px;color:#1899D6;word-break:break-all;">{{ .SiteURL }}/auth-callback?token_hash={{ .TokenHash }}&amp;type=magiclink</div>
      </div>

      <p style="font-size:13px;line-height:1.5;color:#777777;margin:24px 0 0;">
        This sign-in link expires shortly and can only be used once. If you did not request it, you can safely ignore this email.
      </p>
    </div>
  </div>
</div>
```

---

## 6. Invite User (`Invite user`)

- **Suggested Subject:** `You're invited to VisuaLingo`
- **File:** [`supabase/email-templates/invite-user.html`](../supabase/email-templates/invite-user.html)

Uses `{{ .SiteURL }}/auth-callback?token_hash={{ .TokenHash }}&type=invite`.

```html
<div style="background-color:#F7F7F7;padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#3C3C3C;">
  <div style="max-width:560px;margin:0 auto;background-color:#FFFFFF;border:1px solid #E5E5E5;border-radius:16px;overflow:hidden;">
    <div style="background-color:#131F24;padding:24px 28px;border-bottom:4px solid #58CC02;">
      <div style="font-size:20px;font-weight:800;color:#FFFFFF;letter-spacing:-0.01em;">VisuaLingo</div>
      <div style="font-size:12px;color:#B9E89C;margin-top:4px;">Interactive Filipino Sign Language (FSL) Learning</div>
    </div>

    <div style="padding:28px;">
      <div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:0.06em;color:#A568CC;">Invitation</div>
      <h1 style="font-size:22px;font-weight:800;color:#3C3C3C;margin:8px 0 16px;line-height:1.3;">You’ve been invited to VisuaLingo</h1>

      <p style="font-size:15px;line-height:1.6;color:#525252;margin:0 0 24px;">
        You have been invited to join <strong>VisuaLingo</strong> with <strong>{{ .Email }}</strong>. Accept the invitation below to activate your account and start learning Filipino Sign Language (FSL).
      </p>

      <div style="margin:0 0 24px;">
        <a href="{{ .SiteURL }}/auth-callback?token_hash={{ .TokenHash }}&type=invite" style="display:inline-block;background-color:#58CC02;border-bottom:3px solid #46A302;color:#FFFFFF;font-size:15px;font-weight:800;text-decoration:none;padding:13px 26px;border-radius:999px;">
          Accept Invitation
        </a>
      </div>

      <div style="background-color:#F7F7F7;border:1px solid #E5E5E5;border-radius:10px;padding:16px 18px;">
        <div style="font-size:12px;color:#777777;margin-bottom:4px;">Invited Email</div>
        <div style="font-size:14px;font-weight:700;color:#3C3C3C;margin-bottom:12px;">{{ .Email }}</div>
        <div style="font-size:12px;color:#777777;margin-bottom:4px;">Or copy this link into your browser</div>
        <div style="font-size:12px;color:#1899D6;word-break:break-all;">{{ .SiteURL }}/auth-callback?token_hash={{ .TokenHash }}&amp;type=invite</div>
      </div>

      <p style="font-size:13px;line-height:1.5;color:#777777;margin:24px 0 0;">
        If you were not expecting this invitation, you can safely ignore this email.
      </p>
    </div>
  </div>
</div>
```

---

## 7. Reauthentication (`Reauthentication`)

- **Suggested Subject:** `Your VisuaLingo verification code`
- **File:** [`supabase/email-templates/reauthentication.html`](../supabase/email-templates/reauthentication.html)

```html
<div style="background-color:#F7F7F7;padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#3C3C3C;">
  <div style="max-width:560px;margin:0 auto;background-color:#FFFFFF;border:1px solid #E5E5E5;border-radius:16px;overflow:hidden;">
    <div style="background-color:#131F24;padding:24px 28px;border-bottom:4px solid #58CC02;">
      <div style="font-size:20px;font-weight:800;color:#FFFFFF;letter-spacing:-0.01em;">VisuaLingo</div>
      <div style="font-size:12px;color:#B9E89C;margin-top:4px;">Interactive Filipino Sign Language (FSL) Learning</div>
    </div>

    <div style="padding:28px;">
      <div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:0.06em;color:#E08600;">Security Verification</div>
      <h1 style="font-size:22px;font-weight:800;color:#3C3C3C;margin:8px 0 16px;line-height:1.3;">Confirm your verification code</h1>

      <p style="font-size:15px;line-height:1.6;color:#525252;margin:0 0 16px;">
        Hello{{ if .Data.display_name }} {{ .Data.display_name }}{{ end }},
      </p>
      <p style="font-size:15px;line-height:1.6;color:#525252;margin:0 0 20px;">
        Enter the one-time code below in VisuaLingo to confirm this sensitive action for <strong>{{ .Email }}</strong>:
      </p>

      <div style="background-color:#F7F7F7;border:1px solid #E5E5E5;border-radius:10px;padding:18px;text-align:center;margin:0 0 24px;">
        <div style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:0.08em;color:#777777;margin-bottom:8px;">One-Time Verification Code</div>
        <div style="font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:28px;font-weight:800;letter-spacing:0.18em;color:#131F24;">{{ .Token }}</div>
      </div>

      <p style="font-size:13px;line-height:1.5;color:#777777;margin:0;">
        This code expires shortly. If you did not request this verification, you can safely ignore this email.
      </p>
    </div>
  </div>
</div>
```
