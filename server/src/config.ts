import 'dotenv/config';

function str(name: string, fallback: string): string {
  const v = process.env[name];
  return v === undefined || v.trim() === '' ? fallback : v.trim();
}

export const config = {
  port: Number(str('PORT', '5050')),
  mongoUri: str('MONGO_URI', 'mongodb://127.0.0.1:27017/prepdeck'),
  clientUrl: str('CLIENT_URL', 'http://localhost:5173'),
  defaultTimezone: str('TIMEZONE', 'Asia/Kolkata'),
  nebius: {
    apiKey: (process.env.NEBIUS_API_KEY ?? '').trim(),
    baseURL: str('NEBIUS_BASE_URL', 'https://api.studio.nebius.ai/v1'),
    model: str('NEBIUS_MODEL', 'Qwen/Qwen3-30B-A3B-Instruct-2507'),
  },
  smtp: {
    host: str('SMTP_HOST', 'smtp.gmail.com'),
    port: Number(str('SMTP_PORT', '465')),
    secure: str('SMTP_SECURE', 'true').toLowerCase() !== 'false',
    user: (process.env.SMTP_USER ?? '').trim(),
    pass: (process.env.SMTP_PASS ?? '').trim(),
    from: str('SMTP_FROM', ''),
  },
};

export const aiEnabled = (): boolean => config.nebius.apiKey.length > 0;
export const smtpEnabled = (): boolean => config.smtp.user.length > 0 && config.smtp.pass.length > 0;
