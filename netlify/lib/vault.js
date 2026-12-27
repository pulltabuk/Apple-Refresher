// Secrets kept in the database (x_secrets, which no login can read),
// encrypted at rest. The key is worked out from the service role key,
// which only Netlify holds, so a row alone is no use to anyone. Each
// purpose has its own key: what one function sealed, another can't open.

const crypto = require('crypto');

module.exports = function vault(purpose) {
  const secretKey = () => crypto.createHash('sha256').update(purpose + ':' + (process.env.SUPABASE_SERVICE_ROLE_KEY || '')).digest();
  return {
    seal(obj) {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', secretKey(), iv);
      const body = Buffer.concat([cipher.update(JSON.stringify(obj), 'utf8'), cipher.final()]);
      return 'v1:' + Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
    },
    unseal(value) {
      try {
        if (!/^v1:/.test(String(value || ''))) return null;
        const raw = Buffer.from(String(value).slice(3), 'base64');
        const decipher = crypto.createDecipheriv('aes-256-gcm', secretKey(), raw.subarray(0, 12));
        decipher.setAuthTag(raw.subarray(12, 28));
        return JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8'));
      } catch (e) { return null; }
    },
  };
};
