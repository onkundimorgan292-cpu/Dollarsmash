export default async function handler(req, res) {
  // Also accept Safaricom's async POST callback gracefully
  if (req.body && req.body.Body && req.body.Body.stkCallback) {
    return res.status(200).json({ ResultCode: 0, ResultDesc: 'Accepted' });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    const { checkoutRequestId } = req.body || {};
    if (!checkoutRequestId) {
      return res.status(400).json({ error: 'checkoutRequestId is required.' });
    }

    const consumerKey = process.env.MPESA_CONSUMER_KEY;
    const consumerSecret = process.env.MPESA_CONSUMER_SECRET;
    const passkey = process.env.MPESA_PASSKEY;
    const storeShortCode = process.env.MPESA_SHORTCODE || '1474256';

    const authString = Buffer.from(`${consumerKey}:${consumerSecret}`).toString('base64');
    const tokenRes = await fetch(
      'https://api.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials',
      {
        headers: { Authorization: `Basic ${authString}` }
      }
    );

    const tokenData = await tokenRes.json();
    if (!tokenRes.ok || !tokenData.access_token) {
      return res.status(502).json({ status: 'PENDING' });
    }

    const now = new Date(Date.now() + 3 * 60 * 60 * 1000);
    const timestamp =
      now.getUTCFullYear().toString() +
      String(now.getUTCMonth() + 1).padStart(2, '0') +
      String(now.getUTCDate()).padStart(2, '0') +
      String(now.getUTCHours()).padStart(2, '0') +
      String(now.getUTCMinutes()).padStart(2, '0') +
      String(now.getUTCSeconds()).padStart(2, '0');

    const password = Buffer.from(`${storeShortCode}${passkey}${timestamp}`).toString('base64');

    const queryRes = await fetch('https://api.safaricom.co.ke/mpesa/stkpushquery/v1/query', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        BusinessShortCode: storeShortCode,
        Password: password,
        Timestamp: timestamp,
        CheckoutRequestID: checkoutRequestId
      })
    });

    const queryData = await queryRes.json();

    // Safaricom returns errorCode "500.001.1001" while the prompt is still open on the user's phone
    if (queryData.errorCode === '500.001.1001') {
      return res.status(200).json({ status: 'PENDING' });
    }

    if (queryData.ResultCode !== undefined) {
      return res.status(200).json({
        status: String(queryData.ResultCode) === '0' ? 'CONFIRMED' : 'FAILED',
        ResultCode: queryData.ResultCode,
        ResultDesc: queryData.ResultDesc
      });
    }

    return res.status(200).json({ status: 'PENDING' });
  } catch (err) {
    return res.status(200).json({ status: 'PENDING' });
  }
}
