export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    const { email, phone, name, code } = req.body || {};

    if (!code || (!email && !phone)) {
      return res.status(400).json({ error: 'Email or phone and verification code are required.' });
    }

    // Optional: If you add RESEND_API_KEY in Vercel Environment Variables,
    // this sends the 6-digit verification code directly to the client's inbox.
    const resendApiKey = process.env.RESEND_API_KEY;
    const fromEmail = process.env.RESET_FROM_EMAIL || 'QuantumPulse Security <onboarding@resend.dev>';

    if (resendApiKey && email) {
      const emailRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [email],
          subject: `${code} is your QuantumPulse AI verification code`,
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; background: #0d1424; color: #e2e8f0; border-radius: 12px;">
              <h2 style="color: #10b981; margin-top: 0;">QuantumPulse AI Account Verification</h2>
              <p>Hello <strong>${name || 'Trader'}</strong>,</p>
              <p>Use the 6-digit verification code below to verify your account and reset your password:</p>
              <div style="font-size: 28px; font-weight: bold; letter-spacing: 6px; text-align: center; padding: 16px; background: #070b14; color: #34d399; border-radius: 8px; margin: 20px 0;">
                ${code}
              </div>
              <p style="font-size: 12px; color: #94a3b8;">This code expires in 10 minutes. If you did not request a password reset, you can safely ignore this message.</p>
            </div>
          `
        })
      });

      if (emailRes.ok) {
        return res.status(200).json({ delivered: true, channel: 'email' });
      }
    }

    // Fallback when no external email/SMS provider is configured
    return res.status(200).json({ delivered: false });
  } catch (err) {
    return res.status(200).json({ delivered: false });
  }
}
