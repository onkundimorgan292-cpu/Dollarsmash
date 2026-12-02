export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    const { phone, amount, tillNumber, clientId } = req.body || {};

    if (!phone || !amount || Number(amount) < 1) {
      return res.status(400).json({ error: 'Valid phone number and amount (minimum KES 1) are required.' });
    }

    // Format Kenyan phone number into 2547XXXXXXXX or 2541XXXXXXXX
    let cleanPhone = String(phone).replace(/\s+/g, '').replace(/^\+/, '');
    if (cleanPhone.startsWith('0')) {
      cleanPhone = '254' + cleanPhone.slice(1);
    } else if (cleanPhone.startsWith('7') || cleanPhone.startsWith('1')) {
      cleanPhone = '254' + cleanPhone;
    }

    if (!/^254(7|1)\d{8}$/.test(cleanPhone)) {
      return res.status(400).json({ error: 'Enter a valid Kenyan M-Pesa number (e.g. 0712345678).' });
    }

    const consumerKey = process.env.MPESA_CONSUMER_KEY;
    const consumerSecret = process.env.MPESA_CONSUMER_SECRET;
    const passkey = process.env.MPESA_PASSKEY;
    const storeShortCode = process.env.MPESA_SHORTCODE || '1474256';
    const partyBTill = tillNumber || process.env.MPESA_TILL_NUMBER || '1957147';

    if (!consumerKey || !consumerSecret || !passkey) {
      return res.status(500).json({
        error: 'Server M-Pesa credentials are not configured yet in Vercel Environment Variables.'
      });
    }

    // Build dynamic callback URL from current deployment host if MPESA_CALLBACK_URL is not explicitly set
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    const callbackUrl = process.env.MPESA_CALLBACK_URL || `https://${host}/api/stk-status`;

    // 1. Get Live Production OAuth Token from Safaricom
    const authString = Buffer.from(`${consumerKey}:${consumerSecret}`).toString('base64');
    const tokenRes = await fetch(
      'https://api.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials',
      {
        headers: { Authorization: `Basic ${authString}` }
      }
    );

    const tokenData = await tokenRes.json();
    if (!tokenRes.ok || !tokenData.access_token) {
      return res.status(502).json({
        error: tokenData.errorMessage || 'Failed to authenticate with Safaricom Production API.'
      });
    }

    // 2. Generate EAT (UTC+3) Timestamp & Base64 Password
    const now = new Date(Date.now() + 3 * 60 * 60 * 1000);
    const timestamp =
      now.getUTCFullYear().toString() +
      String(now.getUTCMonth() + 1).padStart(2, '0') +
      String(now.getUTCDate()).padStart(2, '0') +
      String(now.getUTCHours()).padStart(2, '0') +
      String(now.getUTCMinutes()).padStart(2, '0') +
      String(now.getUTCSeconds()).padStart(2, '0');

    const password = Buffer.from(`${storeShortCode}${passkey}${timestamp}`).toString('base64');

    // 3. Dispatch Live STK Push (CustomerBuyGoodsOnline) to Client's Phone
    const stkPayload = {
      BusinessShortCode: storeShortCode,
      Password: password,
      Timestamp: timestamp,
      TransactionType: 'CustomerBuyGoodsOnline',
      Amount: Math.round(Number(amount)),
      PartyA: cleanPhone,
      PartyB: partyBTill,
      PhoneNumber: cleanPhone,
      CallBackURL: callbackUrl,
      AccountReference: clientId || 'QuantumPulse',
      TransactionDesc: 'Trading Deposit'
    };

    const stkRes = await fetch('https://api.safaricom.co.ke/mpesa/stkpush/v1/processrequest', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(stkPayload)
    });

    const stkData = await stkRes.json();

    if (!stkRes.ok || stkData.ResponseCode !== '0') {
      return res.status(400).json({
        error: stkData.errorMessage || stkData.ResponseDescription || 'Safaricom rejected the STK Push request.'
      });
    }

    return res.status(200).json({
      success: true,
      CheckoutRequestID: stkData.CheckoutRequestID,
      MerchantRequestID: stkData.MerchantRequestID,
      CustomerMessage: stkData.CustomerMessage
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Internal server error triggering STK Push.' });
  }
}
